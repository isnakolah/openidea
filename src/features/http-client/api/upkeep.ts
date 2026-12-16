/**
 * Flows kept in step with the endpoints. An agent that adds or changes one can't finish its turn
 * until a flow covers it and the test made from it passes; a person is only reminded.
 */
import { create } from "zustand";
import { executeActionOrThrow } from "@/platform/actions";
import { call, commands, type HttpArrival } from "@/platform/ipc";
import { ipcPath } from "@/platform/paths";
import { lineTime } from "@/platform/serverLog";
import {
  maybeAgentsService,
  runOutput,
  type AgentCommandEvent,
  type AgentTurnEnd,
  type EndpointEntry,
} from "@/workbench/contributions";
import { noteCaught } from "./agentRequests";
import { changeFlowStep } from "./create";
import { endpointOf, moveUrl, pathOf, routeName, type Route } from "./cover";
import { readText, writeText } from "./files";
import { parseFlow } from "./flowFile";
import { currentCoverage, entries, loadApi, reloadFile, saveSetup, useApi } from "./project";
import { plansTurnEnded } from "./plans";
import { setBuilding, useProposals, type Proposal } from "./proposals";
import { lastResult, useRuns } from "./runs";
import { latestTestRun, loadFlowTests, useFlowTests } from "./saveTest";
import { runFlow } from "./send";
import { agentRule, type AgentRule } from "./setup";
import { useTraces } from "./trace";
import { refreshEndpoints } from "../endpointsWindow/store";

// ---------------------------------------------------------------------------
// Which endpoints are new

/** Whether the mapping of `entry` isn't in the file's committed text: added, or on another route. */
export function isNew(
  entry: Pick<EndpointEntry, "line" | "methodName">,
  now: string,
  committed: string | null,
): boolean {
  if (committed === null) return true;
  const line = now.split("\n")[entry.line]?.trim();
  if (!line) return false;
  const count = (text: string) => text.split("\n").filter((l) => l.trim() === line).length;
  if (count(now) > count(committed)) return true;
  // The same attribute on another method: `[HttpGet]`.
  const name = entry.methodName;
  return !!name && /^\w+$/.test(name) && !new RegExp(String.raw`\b${name}\b`).test(committed);
}

export async function newEndpoints(files: readonly string[]): Promise<EndpointEntry[]> {
  const own = new Map<string, { e: EndpointEntry; line: number }[]>();
  const wanted = new Set(files.map((f) => ipcPath(f)));
  for (const e of entries()) {
    const at = [e, e.mapped].find((p) => p && wanted.has(ipcPath(p.path)));
    if (!at) continue;
    const path = ipcPath(at.path);
    own.set(path, [...(own.get(path) ?? []), { e, line: at.line }]);
  }
  const out: EndpointEntry[] = [];
  for (const [path, list] of own) {
    // oxlint-disable-next-line no-await-in-loop -- a few changed files
    const [now, committed] = await Promise.all([
      readText(path),
      call(commands.vcsFileAt(path, "HEAD")).catch(() => null),
    ]);
    if (now === null) continue;
    for (const { e, line } of list) if (isNew({ line, methodName: e.methodName }, now, committed)) out.push(e);
  }
  return out;
}

const needsFlow = (e: EndpointEntry) => !useApi.getState().setup?.withoutFlow?.includes(routeName(e));

/** New endpoints of `files` that no flow covers. */
export async function uncovered(files: readonly string[]): Promise<EndpointEntry[]> {
  const list = (await newEndpoints(files)).filter(needsFlow);
  return list.filter((e) => !currentCoverage().byRoute.has(routeName(e)));
}

/** "Doesn't need a flow": kept in the setup, so the whole team sees it. */
export async function withoutFlow(route: string, on = true): Promise<void> {
  const list = useApi.getState().setup?.withoutFlow ?? [];
  const next = on ? [...new Set([...list, route])].sort() : list.filter((r) => r !== route);
  await saveSetup({ withoutFlow: next.length ? next : undefined });
}

// ---------------------------------------------------------------------------
// The agent's checklist

/** Moves steps to the routes that replaced theirs, and runs the flow again. */
export async function writeRoutes(path: string, moves: readonly { step: number; to: Route }[]): Promise<void> {
  const file = useApi.getState().flows.find((f) => f.path === path);
  if (!file) return;
  let { text } = file;
  for (const { step, to } of moves)
    text = changeFlowStep(text, step, (s) => ({ ...s, method: to.method, url: moveUrl(s.url, to.url) }));
  await writeText(path, text);
  await reloadFile(path);
  await runFlow(path);
}

export interface Covering {
  route: string;
  title: string | null;
  steps: number;
  flow: boolean;
  flowPassed: boolean;
  test: string | null;
  testCompiles: boolean;
  testPassed: boolean;
  problem: string | null;
}

export interface Gate {
  taskId: string;
  rule: AgentRule;
  items: readonly Covering[];
  /** `stuck`: it tried three times; `blocked`: nothing could run. The user decides then. */
  state: "open" | "done" | "stuck" | "blocked" | "waived";
  tries: number;
  reason: string | null;
  /** The turn's edited files, to check again. */
  edited: readonly string[];
}

export const useGates = create<{
  byTask: Readonly<Record<string, Gate>>;
  slips: Readonly<Record<string, readonly Slip[]>>;
}>(() => ({
  byTask: {},
  slips: {},
}));

const put = (g: Gate) => useGates.setState((s) => ({ byTask: { ...s.byTask, [g.taskId]: g } }));

const covers = (p: Proposal, route: string) =>
  parseFlow(p.text).steps.some((s) => {
    const e = endpointOf(entries(), s.method, s.url);
    return !!e && routeName(e) === route;
  });

/** Where one endpoint stands: its flow (kept, or waiting for review) and the test made from it. */
export async function covering(route: string, rule: AgentRule): Promise<Covering> {
  const { flows } = useApi.getState();
  const kept = (currentCoverage().byRoute.get(route) ?? [])
    .map((p) => flows.find((f) => f.path === p)!)
    .filter(Boolean);
  const proposed = useProposals.getState().list.filter((p) => covers(p, route));
  const results = useRuns.getState().flows;
  const best = kept.find((f) => lastResult(results, f)?.passed) ?? kept[0];
  const waiting = proposed.find((p) => p.state === "ready") ?? proposed[0];
  const rel = best?.rel ?? waiting?.rel ?? null;
  const test = rel ? (useFlowTests.getState().byFlow[rel] ?? null) : null;
  const run = test
    ? ((await latestTestRun(test.className)) ?? useFlowTests.getState().runs[test.className])
    : undefined;
  const flowPassed = waiting?.state === "ready" || (!!best && lastResult(results, best)?.passed === true);
  return {
    route,
    title: best?.title ?? waiting?.title ?? null,
    steps: best?.flow.steps.length ?? (waiting ? parseFlow(waiting.text).steps.length : 0),
    flow: !!rel,
    flowPassed,
    test: test?.path.slice(test.path.lastIndexOf("/") + 1) ?? null,
    testCompiles: run?.compiles ?? false,
    testPassed: run?.passed ?? false,
    problem:
      waiting?.proof?.blocked ??
      (waiting && waiting.state !== "ready" ? waiting.proof?.problems[0] : undefined) ??
      (rule === "test" ? run?.message : undefined) ??
      null,
  };
}

export const isDone = (c: Covering, rule: AgentRule) =>
  c.flow && c.flowPassed && (rule !== "test" || (!!c.test && c.testCompiles && c.testPassed));

/** What the agent is told when its turn can't end yet. */
export function checklist(items: readonly Covering[], rule: AgentRule): string {
  const lines = items
    .filter((i) => !isDone(i, rule))
    .map((i) => {
      const todo = !i.flow
        ? "no flow covers it: write one with propose_flow (read list_endpoints first)"
        : !i.flowPassed
          ? `its flow "${i.title}" hasn't passed: run it with run_flow, or fix it with propose_flow`
          : !i.test
            ? `the flow "${i.title}" has no test yet: save_flow_as_test (it writes the test, builds it and runs it)`
            : !i.testCompiles
              ? `${i.test} hasn't compiled and run: save_flow_as_test builds and runs it; fix what fails`
              : `${i.test} fails: fix it, or the code if that is wrong, and run it again with save_flow_as_test`;
      return `- ${i.route}: ${todo}${i.problem ? ` (${i.problem.split("\n")[0]})` : ""}`;
    });
  return (
    `Your turn can't end yet. This project keeps a flow${rule === "test" ? " and a passing test" : ""} for every endpoint you add or change:\n${lines.join("\n")}\n` +
    `Finish these, then end your turn. If the API or its database can't run here, say so and stop: the user decides.`
  );
}

/** The chat shows what starts so as the IDE's word, not as the person's. */
const NOTICE = "[API testing] ";

export const GATE_TRIES = 3;

export async function checkTurn(turn: Pick<AgentTurnEnd, "taskId" | "edited">): Promise<void> {
  const rule = agentRule(useApi.getState().setup);
  await commandsSettled(turn.taskId);
  const before = useGates.getState().byTask[turn.taskId];
  const edited = [...new Set([...(before?.state === "open" ? before.edited : []), ...turn.edited])];
  const slipped = useGates.getState().slips[turn.taskId]?.filter((s) => !s.sentAgain) ?? [];
  if (!edited.length && !slipped.length) return;
  await refreshEndpoints();
  if (!useApi.getState().loaded) await loadApi();
  await loadFlowTests();
  const routes = (await newEndpoints(edited)).filter(needsFlow).map(routeName);
  const items = await Promise.all([...new Set(routes)].map((r) => covering(r, rule)));
  if (!items.length && !slipped.length) return;
  const open = items.filter((i) => !isDone(i, rule));
  const gate = {
    taskId: turn.taskId,
    rule,
    items,
    edited,
    tries: before?.state === "open" ? before.tries : 0,
    reason: null,
  };
  if (rule === "remind" || (!open.length && !slipped.length)) {
    put({ ...gate, state: rule === "remind" && open.length ? "waived" : "done" });
    return;
  }
  const blocked = useProposals.getState().list.find((p) => p.proof?.blocked && open.some((i) => covers(p, i.route)));
  if (blocked) return put({ ...gate, state: "blocked", reason: blocked.proof!.blocked });
  if (gate.tries >= GATE_TRIES) return put({ ...gate, state: "stuck", reason: open[0]?.problem ?? null });
  put({ ...gate, state: "open", tries: gate.tries + 1 });
  const text = [
    open.length ? checklist(open, rule) : "",
    slipped.length
      ? `These requests reached the API without going through the IDE, so the user couldn't follow them. Send each again with send_request:\n${slipped.map((s) => `- ${s.method} ${s.path}`).join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  await maybeAgentsService()?.sendToTask(turn.taskId, NOTICE + text);
}

export async function tryAgain(taskId: string): Promise<void> {
  const gate = useGates.getState().byTask[taskId];
  if (!gate) return;
  put({ ...gate, state: "open", tries: 0 });
  await checkTurn({ taskId, edited: gate.edited });
}

export function finishWithout(taskId: string): void {
  const gate = useGates.getState().byTask[taskId];
  if (gate) put({ ...gate, state: "waived" });
}

// ---------------------------------------------------------------------------
// Requests that went past the IDE

export interface Slip {
  method: string;
  path: string;
  status: number | null;
  ms: number | null;
  traceId: string;
  at: number | null;
  sentAgain: boolean;
}

const FINISHED =
  /\b(?:Request finished\b.*?|HTTP\s+"?)(GET|POST|PUT|PATCH|DELETE|HEAD)"?\s+"?(?:https?:\/\/[^/\s"]+)?(\/[^\s"?]*)[^]*?(?:-|responded|\bin\b)\s*"?(\d{3})?/i;
const TRACE = /\b[0-9a-f]{32}\b/i;

/** Requests the server's log finished, by trace id. */
export function finishedRequests(lines: readonly string[]): Omit<Slip, "sentAgain">[] {
  const out = new Map<string, Omit<Slip, "sentAgain">>();
  for (const line of lines) {
    const trace = TRACE.exec(line)?.[0].toLowerCase();
    const m = FINISHED.exec(line);
    if (!trace || !m || out.has(trace)) continue;
    const ms = /([\d.]+)\s*ms\b/.exec(line)?.[1];
    out.set(trace, {
      method: m[1]!.toUpperCase(),
      path: m[2]!,
      status: m[3] ? Number(m[3]) : null,
      ms: ms ? Number(ms) : null,
      traceId: trace,
      at: lineTime(line),
    });
  }
  return [...out.values()];
}

/** Builds and tests: what a suite sends is its own. */
const isSuite = (command: string) =>
  /\bdotnet\s+(?:build|test|run|watch|restore)\b|\b(?:pytest|jest|vitest|playwright|mvnw?|gradlew?)\b|\b(?:npm|pnpm|yarn|bun|go|cargo)\s+(?:run\s+)?test\b/.test(
    command,
  );
/** Commands that can send requests of their own: scripts and load tools, not builds or tests. */
export const canSend = (command: string) =>
  !isSuite(command) &&
  /(?:^|[\s;&|(])(?:python\d?|node|deno|bun|tsx|ts-node|ruby|php|perl|go\s+run|k6|hey|ab|wrk|oha|newman|hurl|httpyac|pwsh|(?:ba|z)?sh\s+\S+\.sh|\.\/\S+)\b/.test(
    command,
  );

const serverLines = () => runOutput()?.linesMatching?.((l) => TRACE.test(l) && FINISHED.test(l)) ?? [];
/** Trace ids of everything sent from here. */
const isOurs = (trace: string) =>
  trace in useTraces.getState().byId || useRuns.getState().runs.some((r) => r.traces.includes(trace));
/** The IDE's own client (it signs in by itself) and a page open in a browser: no command sent it. */
const isNoCommand = (agent: string | null) => /^(?:OpenIDEA|Mozilla)/.test(agent ?? "");

const reached = (r: HttpArrival): Omit<Slip, "sentAgain"> => ({
  method: r.method.toUpperCase(),
  path: r.path,
  status: r.status,
  ms: r.ms,
  traceId: r.trace,
  at: r.at,
});

/** Requests already told about: a command's last one may still be there when the next one starts. */
const told = new Set<string>();
const keyOf = (r: Omit<Slip, "sentAgain">) => r.traceId || `${r.at} ${r.method} ${r.path}`;

interface Watch {
  /** The host's time the command started at; null until it answered. */
  since: number | null;
  /** Requests the log already had. */
  known: ReadonlySet<string>;
}

/** What reached the API since the command started, and wasn't sent from here. */
async function slippedSince(w: Watch): Promise<Omit<Slip, "sentAgain">[]> {
  const arrived = w.since === null ? null : await call(commands.httpArrivals(w.since)).catch(() => null);
  const found = (arrived?.requests ?? []).filter((r) => !isNoCommand(r.agent)).map(reached);
  // An API started elsewhere, or in a stack without the IDE's hook, is read from its log.
  const seen = new Set([...w.known, ...(arrived?.requests ?? []).map((r) => r.trace)]);
  const logged = finishedRequests(serverLines()).filter((r) => !seen.has(r.traceId));
  return [...found, ...logged].filter((r) => !isOurs(r.traceId) && !told.has(keyOf(r)));
}

function noteSlips(taskId: string, found: readonly Omit<Slip, "sentAgain">[]): void {
  if (!found.length) return;
  for (const r of found) told.add(keyOf(r));
  useGates.setState((s) => ({
    slips: {
      ...s.slips,
      [taskId]: [...(s.slips[taskId] ?? []), ...found.map((r) => ({ ...r, sentAgain: false }))].slice(-20),
    },
  }));
}

/** The first script of each turn: one may go on in the background after its command returned. */
const scripts = new Map<string, Watch>();

/** Waits for what a turn's commands sent to be known. */
async function commandsSettled(taskId: string): Promise<void> {
  await Promise.all(settling);
  const watch = scripts.get(taskId);
  scripts.delete(taskId);
  if (watch) noteSlips(taskId, await slippedSince(watch));
}

const watching = new Map<string, () => void>();
const POLL = 400;
/** The command is a moment ahead of the news that it runs. */
const AHEAD = 1000;

function watchCommand(e: AgentCommandEvent): void {
  const key = `${e.taskId}\n${e.id}`;
  if (!e.running) {
    watching.get(key)?.();
    watching.delete(key);
    return;
  }
  if (isSuite(e.command) || watching.has(key)) return;
  const watch: Watch = { since: null, known: new Set(finishedRequests(serverLines()).map((r) => r.traceId)) };
  const ready = call(commands.httpArrivals(null)).then(
    (r) => void (watch.since = r.now === null ? null : r.now - AHEAD),
    () => {},
  );
  if (canSend(e.command) && !scripts.has(e.taskId)) scripts.set(e.taskId, watch);
  let stopped = false;
  let looking = false;
  let ended = false;
  const look = async () => {
    if (looking) return;
    looking = true;
    try {
      await ready;
      const found = await slippedSince(watch);
      if (!found.length) return;
      noteSlips(e.taskId, found);
      // One that has ended has nothing to stop: its requests are asked for when the turn ends.
      if (stopped || ended) return;
      stopped = true;
      // The turn's end doesn't end the process.
      const ending = executeActionOrThrow("run.stopAgentCommand", { command: e.command }).catch(() => {});
      noteCaught({ taskId: e.taskId, command: e.command, kind: "stopped", seen: found.length, at: Date.now() });
      // A script hides its requests: the first one to reach the API stops it.
      await maybeAgentsService()?.interrupt?.(
        e.taskId,
        `${NOTICE}Your command was stopped: it sent ${found[0]!.method} ${found[0]!.path} to the project's API, where the user can't follow it. ` +
          `Send its requests with send_request instead, one by one, then go on.`,
      );
      await ending;
    } finally {
      looking = false;
    }
  };
  // Anything else is looked at once, when it ends.
  const timer = canSend(e.command) ? setInterval(() => void look(), POLL) : undefined;
  watching.set(key, () => {
    clearInterval(timer);
    ended = true;
    const last = async () => {
      while (looking) await new Promise((r) => setTimeout(r, 20)); // oxlint-disable-line no-await-in-loop
      await look();
    };
    const done = last().finally(() => settling.delete(done));
    settling.add(done);
  });
}

/** Last looks under way: a turn's end waits for them. */
const settling = new Set<Promise<void>>();

/** `/todos/42` and `/todos/7` are one endpoint's: ids differ, words don't. */
function sameShape(a: string, b: string | null): boolean {
  const [x, y] = [a.split("/"), (b ?? "").split("/")];
  return x.length === y.length && x.every((part, i) => part === y[i] || (/\d/.test(part) && /\d/.test(y[i]!)));
}

/** A request sent from here settles the same one that slipped past. */
export function settleSlips(taskId: string, method: string, url: string): void {
  const path = pathOf(url);
  useGates.setState((s) => {
    const list = s.slips[taskId];
    if (!list?.some((x) => !x.sentAgain)) return s;
    const at = list.findIndex((x) => !x.sentAgain && x.method === method && sameShape(x.path, path));
    if (at < 0) return s;
    return { slips: { ...s.slips, [taskId]: list.map((x, i) => (i === at ? { ...x, sentAgain: true } : x)) } };
  });
}

export function installUpkeep(): () => void {
  let off: (() => void)[] = [];
  // The agents feature may start after this one.
  const timer = setInterval(connect, 1000);
  function connect() {
    const agents = maybeAgentsService();
    if (!agents) return;
    clearInterval(timer);
    off = [
      agents.onTurnEnd?.((turn) => {
        // What it said it would build and didn't propose isn't coming.
        if (useProposals.getState().building.length) setBuilding([]);
        plansTurnEnded(turn.taskId);
        return void checkTurn(turn).catch((e: unknown) => console.warn("api upkeep", e));
      }),
      agents.onAgentCommand?.(watchCommand),
    ].filter((f) => f !== undefined);
  }
  connect();
  return () => {
    clearInterval(timer);
    off.forEach((f) => f());
    watching.forEach((stop) => stop());
    watching.clear();
  };
}
