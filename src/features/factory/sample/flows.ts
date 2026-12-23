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
import { lateOrders, lateOrdersFailed, orders, SERVICE } from "./activity";
import { orderFile } from "./changes";
import { at, busy } from "./people";
import type { Scene, Scenes } from "./current";
import { inRoot, putFiles } from "./task-files";

const TASK = 52;
const FILE = "http/flows/place-an-order.http";
const TREE = ".worktrees/CRT-733";
const inTree = (path: string) => `${TREE}/${path}`;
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
  /** `from` and `to`: of the whole step, 0 to 1. */
  sql: [text: string, values: [string, string][], from: number, to: number][];
  /** `after`: ms after the step began. */
  log: [after: number, level: string, text: string][];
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
  checks: late ? REFUSAL : ["status is 201"],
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
    [12, "Information", PLACING],
    late ? [51, "Warning", `Order ${id} placed at closing time`] : [51, "Information", `Order ${id} placed`],
  ],
});

const REFUSAL = ["status is 409", 'body.reason is "Shop is closed"'];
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
    [12, "Information", PLACING],
    [19, "Information", "Refused: Shop is closed"],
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
    checks: ["status is 200"],
    answer: `{"token":"••••••••","guest":912}`,
    sql: [["select id from guests where phone = $1", [["$1", "+45 55 01 02 03"]], 0.3, 0.6]],
    log: [[4, "Information", "POST /sessions answered 200"]],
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
    checks: ["status is 200"],
    answer: `{"id":4182,"state":"placed"}`,
    sql: [
      ["select id, state from orders\nwhere guest_id = $1 order by placed_at desc limit 1", [["$1", "912"]], 0.3, 0.7],
    ],
    log: [[4, "Information", "GET /orders/latest answered 200"]],
  },
  {
    title: "Clean up",
    method: "DELETE",
    path: "/orders/{{id}}",
    status: 204,
    ms: 17,
    checks: ["status is 204"],
    answer: "",
    sql: [["delete from orders where id = $1", [["$1", "4182"]], 0.3, 0.7]],
    log: [[4, "Information", "DELETE /orders/{id} answered 204"]],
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
      const status = /^status is (\d+)$/.exec(check)?.[1];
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
  const urlOf = (s: Ask) => HOST + s.path.replace("{{id}}", "4182");
  let began = 0;
  const parts = steps.map((s, i) => {
    const sent = i <= stopped;
    const failed = i === stopped;
    const start = began;
    if (sent) began += s.ms;
    const step: HttpRunStep = {
      file: inRoot(inTree(FILE)),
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
            message: failed && name.startsWith("status") ? `expected 409, got ${s.status}` : null,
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
          file: inRoot(inTree(FILE)),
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
      path: inRoot(inTree(FILE)),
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
      file: inRoot(inTree(FILE)),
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
  const came = Math.round(s.ms * 0.14);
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
      ...s.log.map(([after, level, text]) =>
        entry({ kind: "log", at: start + after, level, category: "Orders.OrderService", text }),
      ),
      ...s.sql.map(([text, values, from, to]) =>
        entry({
          kind: "sql",
          at: start + Math.round(s.ms * to),
          ms: Math.round(s.ms * to) - Math.round(s.ms * from),
          text,
          values,
        }),
      ),
      entry({ kind: "request", at: start + s.ms, ms: s.ms - came, text: s.path, status: s.status }),
    ],
  };
}

function flowScene(fixed: boolean): Scene {
  const time = fixed ? "15:07" : "14:40";
  const { run, flow } = recorded(fixed, at(fixed ? "14:51" : "14:36"));
  const task = fixed ? lateOrders() : lateOrdersFailed();
  const detail = { ...task, workspace: { ...task.workspace, path: inRoot(TREE), running: HOST }, flows: [flow] };
  const project = orders([detail]);
  const working = fixed ? {} : busy(TASK, "Writing down what step 4 answered", "14:36");
  return {
    factory: {
      ...project,
      members: project.members.map((m) => (m.name === "Tester-1" ? { ...m, ...working } : m)),
      host: { ...project.host, asOfMs: at(time) },
    },
    tasks: { [TASK]: detail },
    flowRuns: { [flow.run!.digest]: run },
    dark: !fixed,
    open: async () => {
      setNow(at(time));
      putFiles({
        [inTree(FILE)]: run.text,
        [inTree(SERVICE)]: fixed ? orderFile : orderFile.replace("now >= shop", "now > shop"),
      });
      await executeAction("factory.board.open");
      await executeAction("factory.task.open", { task: TASK });
      await openTaskSubView(TASK, "flows", { path: FILE, step: fixed ? 2 : 3 });
    },
  };
}

export const flowScenes: Scenes = {
  // From here Debug This Step stops at OrderService.cs:58, and Open in a Console asks for the order that was let in.
  Flow: () => flowScene(false),
  FlowLight: () => flowScene(true),
};
