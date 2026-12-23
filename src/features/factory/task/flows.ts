/** What a task's Flows view says about its API flows: from the record, and from runs made here since. Pure. */
import { tx } from "@/platform/i18n";
import type {
  CheckState,
  HttpExchange,
  HttpRunStep,
  HttpStepResult,
  HttpTrace,
  TaskDetail,
  TaskFlow,
  TaskFlowStep,
} from "@/platform/ipc";
import { formatSql, queriesFrom, withValues, type SqlQuery } from "@/platform/serverLog";
import { statusLine } from "@/platform/statusCodes";

/** One run with everything its steps did, recorded by the factory or followed as it happens. */
export interface FlowRunData {
  /** The file as it was run; null when it isn't known. */
  text: string | null;
  steps: readonly HttpRunStep[];
  results: readonly (HttpStepResult | null)[];
  exchanges: readonly (HttpExchange | null)[];
  traces: readonly (HttpTrace | null)[];
  /** The step being sent. */
  current: number | null;
  done: boolean;
}

/** A step of the flow with the newest run that says something about it. */
export interface FlowStepView extends TaskFlowStep {
  run: FlowRunData | null;
  /** Its place in `run`; of the request it needs, when that is what failed. */
  at: number;
}

export const flowsOf = (detail: TaskDetail): readonly TaskFlow[] => detail.flows ?? [];

const all = (detail: TaskDetail) => flowsOf(detail).flatMap((f) => f.steps);

/** "6/6": the steps that passed on the current candidate, over all flows; "failed" when one did not. */
export function flowCount(detail: TaskDetail): string | null {
  const steps = all(detail);
  if (!steps.length) return null;
  return flowsFailed(detail) ? tx("failed") : `${steps.filter((s) => s.state === "passed").length}/${steps.length}`;
}

/** The same in words, beside the task: "6 of 6 steps pass", "Step 4 failed". */
export function flowsLine(detail: TaskDetail): string | null {
  const steps = all(detail);
  if (!steps.length) return null;
  const failed = flowsOf(detail).flatMap((f) => failedStep(f.steps) ?? [])[0];
  if (failed !== undefined) return tx`Step ${failed + 1} failed`;
  return tx`${steps.filter((s) => s.state === "passed").length} of ${steps.length} steps pass`;
}

export const flowsFailed = (detail: TaskDetail) => all(detail).some((s) => s.state === "failed");

export const failedStep = (steps: readonly Pick<TaskFlowStep, "state">[]): number | null => {
  const at = steps.findIndex((s) => s.state === "failed");
  return at < 0 ? null : at;
};

export interface FlowPlace {
  path?: string;
  check?: string;
  /** 0-based, in the flow's own steps. */
  step?: number;
}

/** The flow a link asks for, else the one that failed, else the first. */
export function chosenFlow(flows: readonly TaskFlow[], at: FlowPlace | null): TaskFlow | null {
  const { path, check } = at ?? {};
  const asked = flows.find((f) => (path ? f.file === path || f.path === path : !!check && f.checks.includes(check)));
  return asked || flows.find((f) => failedStep(f.steps) !== null) || flows[0] || null;
}

const STATES: Record<HttpStepResult["state"], CheckState> = { passed: "passed", failed: "failed", skipped: "notRun" };

/** Where a flow's own step is in a run, or the request it needs when that one failed. */
function placeIn(run: FlowRunData, step: TaskFlowStep): number {
  const own = run.steps.findIndex((s) => s.neededBy === null && s.request === step.request && s.method === step.method);
  if (own < 0 || run.results[own]?.state !== "skipped") return own;
  for (let i = own - 1; i >= 0 && run.steps[i]!.neededBy !== null; i--)
    if (run.results[i]?.state === "failed") return i;
  return own;
}

/** Each step as the newest of `live` (newest first) left it, else as the record has it. */
export function stepViews(
  flow: TaskFlow,
  recorded: FlowRunData | null,
  live: readonly FlowRunData[],
): readonly FlowStepView[] {
  return flow.steps.map((step): FlowStepView => {
    for (const run of live) {
      const at = placeIn(run, step);
      if (at < 0) continue;
      const result = run.results[at];
      if (!result && run.done) continue;
      const sent = !!result && result.state !== "skipped";
      return {
        ...step,
        state: result ? STATES[result.state] : run.current === at ? "running" : "notRun",
        status: result?.status ?? null,
        ms: sent ? result.totalMs : null,
        run: sent ? run : null,
        at,
      };
    }
    const at = recorded ? placeIn(recorded, step) : -1;
    return { ...step, run: at >= 0 && step.state !== "notRun" ? recorded : null, at };
  });
}

export interface FlowSummary {
  state: "running" | "failed" | "passed" | "partly" | "notRun";
  /** 1-based. */
  failedAt: number | null;
  passed: number;
  ms: number;
}

export function summaryOf(steps: readonly FlowStepView[]): FlowSummary {
  const failed = failedStep(steps);
  const passed = steps.filter((s) => s.state === "passed").length;
  return {
    state: steps.some((s) => s.state === "running")
      ? "running"
      : failed !== null
        ? "failed"
        : !passed
          ? "notRun"
          : passed === steps.length
            ? "passed"
            : "partly",
    failedAt: failed === null ? null : failed + 1,
    passed,
    ms: steps.reduce((sum, s) => sum + (s.ms ?? 0), 0),
  };
}

/** `{{host}}/orders/{{orderId}}?x=1` → `/orders/{orderId}`. */
export function routeOf(url: string): string {
  const path = url
    .replace(/^(?:\{\{\s*[\w.-]+\s*\}\}|\w+:\/\/[^/]+)/, "")
    .replace(/[?#].*$/, "")
    .replace(/\{\{\s*([\w.-]+)\s*\}\}/g, "{$1}");
  return path || "/";
}

export interface CoveredRoute {
  method: string;
  path: string;
  steps: number;
}

/** The endpoints the flow asks: the ones it asks most first, then by their path. */
export function coveredBy(steps: readonly Pick<TaskFlowStep, "method" | "url">[]): CoveredRoute[] {
  const out: CoveredRoute[] = [];
  for (const { method, url } of steps) {
    const path = routeOf(url);
    const known = out.find((r) => r.method === method && r.path === path);
    if (known) known.steps++;
    else out.push({ method, path, steps: 1 });
  }
  return out.toSorted((a, b) => b.steps - a.steps || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** The request as its file has it, without the checks and scripts after it. */
export function requestText(text: string, line: number): string {
  const lines = text.split(/\r?\n/);
  let end = line + 1;
  while (end < lines.length && !/^(?:###|> |>>|<> )/.test(lines[end]!)) end++;
  return lines.slice(line, end).join("\n").trimEnd();
}

/** The request as it was sent, for a run whose file isn't known. */
export const sentText = ({ method, url, headers, body }: HttpExchange["request"]): string =>
  [`${method} ${url}`, ...headers.map(([name, value]) => `${name}: ${value}`), ...(body ? ["", body] : [])].join("\n");

const jsonOf = (text: string | null | undefined): unknown => {
  try {
    return text ? (JSON.parse(text) as unknown) : undefined;
  } catch {
    return undefined;
  }
};

export function responseText(body: string | null): { text: string; json: boolean } {
  const value = jsonOf(body);
  return value === undefined ? { text: body ?? "", json: false } : { text: JSON.stringify(value, null, 2), json: true };
}

/** `items[0].reason` of a parsed answer. */
function fieldOf(value: unknown, path: string): unknown {
  let now = value;
  for (const key of path.split(/[.[\]]+/).filter(Boolean)) {
    if (typeof now !== "object" || now === null) return undefined;
    now = (now as Record<string, unknown>)[key];
  }
  return now;
}

export interface Mismatch {
  expected: string;
  actual: string;
}

/** What the first failed check wanted and what came instead, from its message, else from its name. */
export function mismatchOf(result: HttpStepResult, exchange: HttpExchange | null): Mismatch | null {
  const failed = result.checks.find((c) => !c.passed);
  if (!failed) return null;
  const status = statusLine(result.status, result.statusText);
  const said = /\bexpected:?\s+(.+?),?\s+(?:but\s+)?(?:got|was|received|actual):?\s+(.+)$/i.exec(failed.message ?? "");
  if (said) {
    const [, expected, actual] = said as unknown as [string, string, string];
    const isStatus = actual === String(result.status);
    return {
      expected: isStatus && /^\d{3}$/.test(expected) ? statusLine(Number(expected)) : expected,
      actual: isStatus ? status : actual,
    };
  }
  const code = /\bstatus (?:is|=+) (\d{3})\b/i.exec(failed.name);
  if (code) return { expected: statusLine(Number(code[1])), actual: status };
  const field = /^(?:response\.)?(?:body\.)?([\w$.[\]]+) is (.+)$/.exec(failed.name);
  const body = jsonOf(exchange?.response?.body);
  // A message that says something else is the check's own account.
  if (field && body !== undefined && !failed.message) {
    const value = fieldOf(body, field[1]!);
    return { expected: field[2]!, actual: value === undefined ? "undefined" : JSON.stringify(value) };
  }
  return { expected: failed.name, actual: failed.message || status };
}

/** The statements the API ran for a step, in order. */
export const queriesIn = (trace: HttpTrace | null): readonly SqlQuery[] =>
  (trace?.entries ?? []).flatMap((e) =>
    e.kind === "sql" && e.text ? queriesFrom(e.text, e.ms, e.at ?? 0, { error: e.error, values: e.values }) : [],
  );

const ended = (sql: string) => `${sql.trim().replace(/;$/, "")};`;

/** The statements as they were sent, with the places of their values. */
export const sqlText = (queries: readonly SqlQuery[]): string => queries.map((q) => ended(q.sql)).join("\n");

const NAME = String.raw`(?:"[^"]+"|\[[^\]]+\]|` + "`[^`]+`" + String.raw`|[\w$]+)`;
const TARGET = new RegExp(String.raw`\b(?:INTO|UPDATE|FROM)\s+(?:ONLY\s+)?(${NAME}(?:\s*\.\s*${NAME}){0,2})`, "i");

/** `a, 'b, c', now()` in its parts. */
function parts(list: string): string[] {
  const out: string[] = [];
  let [part, depth, quoted] = ["", 0, false];
  for (const ch of list) {
    if (ch === "'") quoted = !quoted;
    else if (!quoted && ch === "(") depth++;
    else if (!quoted && ch === ")") {
      if (!depth) break;
      depth--;
    } else if (!quoted && !depth && ch === ",") {
      out.push(part.trim());
      part = "";
      continue;
    }
    part += ch;
  }
  return [...out, part.trim()];
}

/** The keys a new row was given: what finds it, and the rows beside it, again. */
function keysOf(sql: string): string | null {
  const m = /\(([^()]*)\)\s*(?:OUTPUT\b[^()]*)?VALUES\s*\(([\s\S]*)$/i.exec(sql);
  if (!m) return null;
  const [columns, values] = [parts(m[1]!), parts(m[2]!)];
  const keys = columns.flatMap((column, i) => {
    const value = values[i];
    const isKey = /(?:^id|_id|[a-z]Id)["\]`]?$/.test(column) || /^["[`]?id["\]`]?$/i.test(column);
    // A hidden value finds nothing.
    const isKnown = !!value && !value.includes("•") && /^(?:'(?:[^']|'')*'|-?\d+(?:\.\d+)?)$/.test(value);
    return isKey && isKnown ? [`${column} = ${value}`] : [];
  });
  return keys.length ? keys.join("\n  and ") : null;
}

/**
 * What a console is opened with: the rows the step's last write touched, so that running it writes
 * nothing again; of a step that only read, its own queries with their values. Null when there is
 * nothing to read.
 */
export function consoleText(queries: readonly SqlQuery[]): string | null {
  const write = queries.findLast((q) => /^(?:INSERT|UPDATE|DELETE|MERGE)$/.test(q.verb));
  const sql = write && withValues(write).replace(/;\s*$/, "");
  const table = sql && TARGET.exec(sql)?.[1];
  if (!table) {
    const reads = queries.filter((q) => !/\b(?:INSERT|UPDATE|DELETE|MERGE)\b/i.test(q.sql));
    return reads.map((q) => ended(formatSql(withValues(q)))).join("\n") || null;
  }
  const where = /^(?:UPDATE|DELETE)$/.test(write.verb)
    ? (/\bWHERE\b\s*([\s\S]*?)\s*(?:\bRETURNING\b[\s\S]*)?$/i.exec(sql)?.[1] ?? null)
    : keysOf(sql);
  return `select *\nfrom ${table}${where ? `\nwhere ${where}` : ""};`;
}

export interface TimeBar {
  name: string;
  kind: "signIn" | "code" | "sql";
  /** Of the whole, 0 to 1. */
  from: number;
  size: number;
  ms: number;
}

/** Where a step's time went: its sign-in, the API and each statement, as far as they told. */
export function timeline(
  result: HttpStepResult,
  trace: HttpTrace | null,
  /** What the bars are called; `api` is what the API was asked. */
  words: { signIn: string; api: string },
): TimeBar[] {
  const entries = trace?.entries ?? [];
  const whole = entries.findLast((e) => e.kind === "request" && e.ms !== null);
  const total = Math.max(result.totalMs ?? 0, whole?.ms ?? 0);
  if (!total) return [];
  const bar = (name: string, kind: TimeBar["kind"], from: number, ms: number): TimeBar => {
    const start = Math.min(Math.max(from, 0), total);
    return { name, kind, from: start / total, size: Math.min(ms, total - start) / total, ms };
  };
  const signIn = result.signIn?.ms ?? 0;
  const server = whole?.ms ?? null;
  // The API's clock is another one: its time is put at the end of the step's.
  const began = server === null ? signIn : total - server;
  const out = signIn > 0 ? [bar(words.signIn, "signIn", 0, signIn)] : [];
  out.push(bar(words.api, "code", began, server ?? Math.max(total - signIn, 0)));
  for (const e of entries) {
    if (e.kind !== "sql" || !e.text || e.ms === null) continue;
    const from = whole ? began + (e.at ?? 0) - e.ms - ((whole.at ?? 0) - (whole.ms ?? 0)) : began;
    const [first] = queriesFrom(e.text, e.ms, e.at ?? 0, {});
    out.push(bar(first ? `${first.verb.toLowerCase()} ${first.tables[0] ?? ""}`.trim() : e.text, "sql", from, e.ms));
  }
  return out;
}

export interface LogRow {
  at: number;
  level: "INFO" | "WARN" | "ERROR" | "DEBUG";
  text: string;
}

/** What the framework says of every request. */
const NOISE = /^Microsoft\.AspNetCore\.(?:Hosting\.Diagnostics|Routing|Mvc\.Infrastructure|Http\.Result)/;

const LEVELS: Readonly<Record<string, LogRow["level"]>> = {
  Trace: "DEBUG",
  Debug: "DEBUG",
  Warning: "WARN",
  Error: "ERROR",
  Critical: "ERROR",
};

export const logOf = (trace: HttpTrace | null): LogRow[] =>
  (trace?.entries ?? []).flatMap((e): LogRow[] =>
    e.kind === "log" && (e.text || e.error) && !(e.level === "Information" && NOISE.test(e.category ?? ""))
      ? [{ at: e.at ?? 0, level: LEVELS[e.level ?? ""] ?? "INFO", text: [e.text, e.error].filter(Boolean).join("\n") }]
      : [],
  );

/** The time a test told the API it is, where the project has such a header. */
export const testClock = (exchange: HttpExchange | null): string | null =>
  exchange?.request.headers.find(([name]) => /(?:^|-)clock$/i.test(name))?.[1] ?? null;
