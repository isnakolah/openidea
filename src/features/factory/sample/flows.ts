/** The task's Flows view: `/?factory=Flow` stopped at a step, `/?factory=FlowLight` with everything passed. */
import { executeAction } from "@/platform/actions";
import type {
  FactoryFlowRun,
  HttpExchange,
  HttpRunStep,
  HttpStepResult,
  HttpTrace,
  HttpTraceEntry,
  TaskFlow,
} from "@/platform/ipc";
import { setNow } from "../shared/format";
import { openTaskSubView } from "../task/taskViews";
import { at, busy, member } from "./people";
import type { Scene, Scenes } from "./scene";
import { card, tableForTwo } from "./table";
import { inRoot, putFiles, ROOT } from "./task-files";
import { candidate, checksOf, detailOf } from "./task-parts";

const TASK = 52;
const FILE = "http/flows/place-an-order.http";
const SERVICE = "src/Orders/OrderService.cs";
const HOST = "http://localhost:5080";

interface Ask {
  title: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  clock?: string;
  body?: string;
  checks: string[];
  answer: string;
  sql: [text: string, values: [string, string][], from: number, to: number][];
  log: [level: string, text: string][];
}

const ORDER = `{ "shopId": 7, "items": [{ "dish": "margherita", "count": 2 }] }`;
const SHOP: Ask["sql"][number] = ["select id, closes_at, is_away from shops where id = $1", [["$1", "7"]], 0.25, 0.52];
const PLACING = "Placing an order for shop 7 (Trattoria Nove, closes 22:00)";

const placed = (title: string, clock: string, ms: number, id: number, readyAt: string, late: boolean): Ask => ({
  title,
  method: "POST",
  path: "/orders",
  status: 201,
  ms,
  clock,
  body: ORDER,
  checks: late ? REFUSAL : ["Status is 201"],
  answer: `{"id":${id},"state":"placed","readyAt":"${readyAt}"}`,
  sql: [
    SHOP,
    [
      "insert into orders (shop_id, placed_at, state) values ($1, $2, 'placed')",
      [
        ["$1", "7"],
        ["$2", `2026-12-22 ${clock}:00`],
      ],
      0.56,
      0.86,
    ],
  ],
  log: [
    ["Information", PLACING],
    late ? ["Warning", `Order ${id} placed at closing time`] : ["Information", `Order ${id} placed`],
  ],
});

const REFUSAL = ["Status is 409", 'reason is "Shop is closed"'];
const refused = (title: string, clock: string, ms: number): Ask => ({
  title,
  method: "POST",
  path: "/orders",
  status: 409,
  ms,
  clock,
  body: ORDER,
  checks: REFUSAL,
  answer: `{"reason":"Shop is closed"}`,
  sql: [SHOP],
  log: [
    ["Information", PLACING],
    ["Information", "Refused: Shop is closed"],
  ],
});

const asks = (fixed: boolean): Ask[] => [
  {
    title: "Sign in as a guest",
    method: "POST",
    path: "/sessions",
    status: 200,
    ms: 48,
    body: `{ "phone": "+45 55 01 02 03" }`,
    checks: ["Status is 200"],
    answer: `{"token":"••••••••","guest":912}`,
    sql: [["select id from guests where phone = $1", [["$1", "+45 55 01 02 03"]], 0.3, 0.6]],
    log: [["Information", "Guest 912 signed in"]],
  },
  placed("While the shop is open", "12:30", 62, 4182, "12:55", false),
  refused("After closing", "22:30", 21),
  fixed ? refused("At closing time", "22:00", 19) : placed("At closing time", "22:00", 58, 4183, "22:25", true),
  {
    title: "The guest sees it",
    method: "GET",
    path: "/orders/latest",
    status: 200,
    ms: 14,
    checks: ["Status is 200"],
    answer: `{"id":4182,"state":"placed"}`,
    sql: [
      [
        "select id, state from orders where guest_id = $1 order by placed_at desc limit 1",
        [["$1", "912"]],
        0.3,
        0.7,
      ],
    ],
    log: [],
  },
  {
    title: "Clean up",
    method: "DELETE",
    path: "/orders/{{orderId}}",
    status: 204,
    ms: 17,
    checks: ["Status is 204"],
    answer: "",
    sql: [["delete from orders where id = $1", [["$1", "4182"]], 0.3, 0.7]],
    log: [],
  },
];

const PHRASES: Record<number, string> = { 200: "OK", 201: "Created", 204: "No Content", 409: "Conflict" };

function fileOf(steps: readonly Ask[]): { text: string; lines: number[] } {
  const out = ["# @flow Place an order", ""];
  const lines = steps.map((s) => {
    out.push(`### ${s.title}`);
    const line = out.length;
    out.push(`${s.method} {{host}}${s.path}`);
    if (s.path !== "/sessions") out.push("Authorization: Bearer {{token}}");
    if (s.clock) out.push(`X-Test-Clock: ${s.clock}`);
    if (s.body) out.push("", s.body);
    out.push("", "> {%");
    for (const check of s.checks) {
      const status = /^Status is (\d+)$/.exec(check)?.[1];
      const wanted = status
        ? `response.status === ${status}, \`expected ${status}, got \${response.status}\``
        : `response.body.reason === "Shop is closed"`;
      out.push(`  client.test(${JSON.stringify(check)}, () => client.assert(${wanted}));`);
    }
    out.push("%}", "");
    return line;
  });
  return { text: out.join("\n"), lines };
}

function recorded(fixed: boolean, startedMs: number): { run: FactoryFlowRun; flow: TaskFlow } {
  const steps = asks(fixed);
  const { text, lines } = fileOf(steps);
  const stopped = fixed ? steps.length : 3;
  const urlOf = (s: Ask) => HOST + s.path.replace("{{orderId}}", "4182");
  let began = 0;
  const parts = steps.map((s, i) => {
    const sent = i <= stopped;
    const failed = i === stopped;
    const start = began;
    if (sent) began += s.ms;
    const step: HttpRunStep = {
      file: inRoot(FILE),
      request: i,
      line: lines[i]!,
      name: null,
      title: s.title,
      method: s.method,
      url: urlOf(s),
      profile: null,
      neededBy: null,
    };
    const result: HttpStepResult = {
      step: i,
      state: sent ? (failed ? "failed" : "passed") : "skipped",
      exchange: null,
      startMs: start,
      totalMs: sent ? s.ms : 0,
      ttfbMs: sent ? s.ms - 2 : null,
      status: sent ? s.status : null,
      statusText: sent ? PHRASES[s.status]! : "",
      size: sent ? s.answer.length : null,
      error: null,
      checks: sent
        ? s.checks.map((name) => ({
            name,
            passed: !failed,
            message: failed && name.startsWith("Status") ? `expected 409, got ${s.status}` : null,
          }))
        : [],
      scriptError: null,
      uses: [],
      saved: [],
      traceId: null,
      signIn: null,
      resent: false,
      tried: [],
      unnoticed: [],
    };
    return { step, result, exchange: sent ? exchangeOf(s, urlOf(s)) : null, trace: sent ? traceOf(s) : null };
  });
  const totalMs = began;
  const digest = fixed ? "flow-passed" : "flow-failed";
  return {
    run: {
      text,
      result: {
        run: {
          id: digest,
          title: "Place an order",
          file: inRoot(FILE),
          only: null,
          startedMs,
          agent: "Tester-1",
          steps: parts.map((p) => p.step),
        },
        results: parts.map((p) => p.result),
        passed: fixed,
        stopped: false,
        totalMs,
      },
      exchanges: parts.map((p) => p.exchange),
      traces: parts.map((p) => p.trace),
    },
    flow: {
      file: FILE,
      path: inRoot(FILE),
      title: "Place an order",
      checks: ["check-1", "check-2"],
      steps: steps.map((s, i) => ({
        request: i,
        line: lines[i]!,
        title: s.title,
        method: s.method,
        url: `{{host}}${s.path}`,
        state: i > stopped ? "notRun" : i === stopped ? "failed" : "passed",
        status: i > stopped ? null : s.status,
        ms: i > stopped ? null : s.ms,
      })),
      run: {
        digest,
        candidate: fixed ? "B" : "A",
        by: "Tester-1",
        atMs: startedMs,
        env: "test",
        passed: fixed,
        totalMs,
        stale: false,
        stop: fixed ? null : { path: SERVICE, line: 57 },
      },
    },
  };
}

function exchangeOf(s: Ask, url: string): HttpExchange {
  const headers: [string, string][] = [];
  if (s.path !== "/sessions") headers.push(["Authorization", "Bearer ••••••••"]);
  if (s.clock) headers.push(["X-Test-Clock", s.clock]);
  return {
    entry: {
      id: `${s.title}`,
      timeMs: at("14:36"),
      name: s.title,
      method: s.method,
      url,
      status: s.status,
      totalMs: s.ms,
      file: inRoot(FILE),
      error: null,
    },
    request: { name: s.title, method: s.method, url, headers, body: s.body ?? null },
    response: {
      status: s.status,
      statusText: PHRASES[s.status]!,
      version: "HTTP/1.1",
      headers: [["Content-Type", "application/json"]],
      contentType: "application/json",
      body: s.answer,
      size: s.answer.length,
      truncated: false,
      ttfbMs: s.ms - 2,
      totalMs: s.ms,
    },
  };
}

function traceOf(s: Ask): HttpTrace {
  const start = at(s.clock ?? "12:30");
  const entry = (over: Partial<HttpTraceEntry> & Pick<HttpTraceEntry, "kind">): HttpTraceEntry => ({
    at: start,
    ms: null,
    text: null,
    file: null,
    line: null,
    level: null,
    category: null,
    error: null,
    status: null,
    ...over,
  });
  return {
    watching: true,
    entries: [
      ...s.log.map(([level, text], i) =>
        entry({ kind: "log", at: start + (i ? s.ms - 7 : 12), level, category: "Orders.OrderService", text }),
      ),
      ...s.sql.map(([text, values, from, to]) =>
        entry({ kind: "sql", at: start + s.ms * to, ms: Math.round(s.ms * (to - from)), text, values }),
      ),
      entry({ kind: "request", at: start + s.ms, ms: s.ms, text: `${s.method} ${s.path}`, status: s.status }),
    ],
  };
}

const service = (fixed: boolean) =>
  [
    "namespace Trattoria.Orders;",
    "",
    "public sealed class OrderService(AppDb db, IClock clock, ILogger<OrderService> log)",
    "{",
    ...Array.from({ length: 46 }, (_, i) => (i % 6 ? "" : `    // Part ${i / 6 + 1} of the order.`)),
    "    public async Task<Outcome> PlaceAsync(NewOrder order, CancellationToken token)",
    "    {",
    "        var shop = await db.Shops.SingleAsync(s => s.Id == order.ShopId, token);",
    "        var now = clock.LocalNow(shop);",
    '        log.LogInformation("Placing an order for shop {Id}", shop.Id);',
    "",
    "        // Closing time itself is already closed.",
    `        if (now ${fixed ? ">=" : ">"} shop.ClosesAt)`,
    '            return Outcome.Refused("Shop is closed");',
    "",
    "        return await SaveAsync(order, now, token);",
    "    }",
    "}",
    "",
  ].join("\n");

function flowScene(fixed: boolean): Scene {
  const time = fixed ? "14:55" : "14:40";
  const { run, flow } = recorded(fixed, at(fixed ? "14:51" : "14:36"));
  const people = [
    member("builder", 2),
    member("tester", 1, busy(TASK, "Refuse orders after closing", fixed ? "14:49" : "14:30")),
  ];
  const made = [candidate("A", 1, "9b1f04de", "Builder-2", "14:28", 3, 41, 6)];
  if (fixed) made.push(candidate("B", 2, "4e77c0a1", "Builder-2", "14:47", 1, 1, 1));
  const letter = fixed ? "B" : "A";
  const detail = detailOf(
    card(TASK, {
      title: "Refuse orders after closing",
      state: "testing",
      size: "small",
      people: people.map((p) => p.name),
      checksTotal: 3,
      checksPassed: fixed ? 3 : 1,
      checksFailed: fixed ? 0 : 1,
      candidate: letter,
      returns: fixed ? 1 : 0,
      sinceMs: at("14:28"),
    }),
    {
      goal: "An order sent at or after closing time is refused, and the guest is told why.",
      checks: checksOf(
        [
          "An order after closing time is refused",
          "Closing time itself counts as closed",
          "Orders while the shop is open still go through",
        ],
        ["passed", fixed ? "passed" : "failed", fixed ? "passed" : "notRun"],
        letter,
        { 0: { test: FILE }, 1: { test: FILE, note: fixed ? null : "Step 4 got 201 instead of 409" } },
      ),
      people,
      candidates: made,
      workspace: { state: "ready", path: ROOT, branch: "crt-733-closing-time", note: null, running: HOST },
      flows: [flow],
    },
  );
  const base = tableForTwo();
  return {
    factory: {
      ...base,
      cards: [...base.cards.filter((c) => c.id !== TASK), detail.card],
      members: base.members.map((m) => people.find((p) => p.name === m.name) ?? m),
      host: { ...base.host, asOfMs: at(time) },
    },
    tasks: { [TASK]: detail },
    flowRuns: { [flow.run!.digest]: run },
    dark: !fixed,
    open: async () => {
      setNow(at(time));
      putFiles({ [FILE]: run.text, [SERVICE]: service(fixed) });
      await executeAction("factory.board.open");
      await executeAction("factory.task.open", { task: TASK });
      await openTaskSubView(TASK, "flows", { path: FILE, step: fixed ? 2 : 3 });
    },
  };
}

export const flowScenes: Scenes = {
  // From here Debug This Step stops at OrderService.cs:58, and Show Rows asks for the order that was let in.
  Flow: () => flowScene(false),
  FlowLight: () => flowScene(true),
};
