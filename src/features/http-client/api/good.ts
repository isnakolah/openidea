/**
 * What makes a flow good. Claude fills in steps and the IDE decides: some are refused before
 * anything is written, the rest are proven on the running API. Pure.
 */
import { tx } from "@/platform/i18n";
import type { HttpRunResult, HttpStepResult } from "@/platform/ipc";
import { endpointOf, pathOf, routeName, setBy, type Route } from "./cover";
import {
  CHECK_OPS,
  emptyStep,
  oneName,
  opTakesValue,
  pathParts,
  printFlow,
  variablesOf,
  type Check,
  type CheckOp,
  type Flow,
  type FlowStep,
} from "./flowFile";
import { fieldsOf, operationOf, templateKey, type OpenApi } from "./openapi";

/** A step as `propose_flow` takes it. */
export interface ProposedStep {
  title: string;
  method: string;
  path: string;
  profile?: string | null;
  body?: unknown;
  headers?: Record<string, string>;
  checks: { subject: string; op: string; value?: unknown }[];
  passes?: Record<string, string>;
}

const camel = (text: string) => {
  const parts = text
    .normalize("NFKD")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const name = parts
    .map((p, i) => (i ? p.charAt(0).toUpperCase() + p.slice(1) : p.charAt(0).toLowerCase() + p.slice(1)))
    .join("");
  return /^[a-z]/.test(name) ? name : `step${name}`;
};

const asLiteral = (value: unknown): string =>
  typeof value === "string" && /^\{\{\s*[\w.$-]+\s*\}\}$/.test(value) ? value : JSON.stringify(value ?? null);

const bodyText = (body: unknown): string => {
  if (body === undefined || body === null || body === "") return "";
  if (typeof body !== "string") return JSON.stringify(body, null, 2);
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
};

/** The file's steps for what was proposed. */
export function stepsOf(proposed: readonly ProposedStep[]): FlowStep[] {
  const used = new Set<string>();
  return proposed.map((p) => {
    let id = camel(p.title);
    for (let n = 2; used.has(id); n++) id = `${camel(p.title)}${n}`;
    used.add(id);
    const body = bodyText(p.body);
    const headers = Object.entries(p.headers ?? {}).map(([k, v]): [string, string] => [k.trim(), String(v)]);
    if (body && !headers.some(([k]) => /^content-type$/i.test(k)))
      headers.unshift(["Content-Type", "application/json"]);
    return emptyStep({
      id,
      title: p.title.trim(),
      as: p.profile ?? null,
      method: p.method.toUpperCase(),
      url: `{{host}}${p.path.startsWith("/") ? p.path : `/${p.path}`}`,
      headers,
      body,
      checks: (p.checks ?? []).map((c): Check => ({
        subject: oneName(c.subject),
        op: c.op as CheckOp,
        value: c.op === "isSet" || c.op === "isNotSet" ? "" : asLiteral(c.value),
      })),
      passes: Object.entries(p.passes ?? {}).map(([name, from]) => ({ name, from: oneName(from) })),
    });
  });
}

/** The statuses a step says are right. */
const expectsFailure = (s: FlowStep) =>
  s.checks.some((c) => c.subject === "status" && c.op === "is" && Number(c.value) >= 400);

/** A token, or something as long and random as one. */
const SECRET = /\beyJ[\w-]{10,}|\b(?:sk|pk|ghp|gho|xox[abp])[-_][\w-]{12,}/;
const GUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const NO_ID = /^(?:0{8}-(?:0{4}-){3}0{12}|unknown|missing|nope|does-not-exist|not-a-\w+|-?1|0|9{4,})$/i;

export interface KnownFlow {
  path: string;
  title: string;
  flow: Flow;
}

/** Why a flow isn't written at all, one reason per line; empty when it may be tried. */
export function refusals(
  steps: readonly FlowStep[],
  known: {
    endpoints: readonly Route[];
    openapi: OpenApi | null;
    flows: readonly KnownFlow[];
    path: string;
    profiles: readonly string[];
  },
): string[] {
  const out: string[] = [];
  if (!steps.length) return [tx("A flow needs at least one step.")];
  const passed = new Set<string>();
  steps.forEach((s, i) => {
    const at = `${i + 1} (${s.title})`;
    const path = pathOf(s.url) ?? s.url;
    const endpoint = endpointOf(known.endpoints, s.method, s.url);
    if (known.endpoints.length && !endpoint) {
      const near = known.endpoints.filter(
        (e) => e.method === s.method && templateKey(e.url).split("/")[1] === templateKey(path).split("/")[1],
      );
      out.push(
        `Step ${at}: no endpoint is ${s.method} ${path}.${near.length ? ` Endpoints of that kind: ${near.slice(0, 6).map(routeName).join(", ")}.` : ""}`,
      );
    }
    if (endpoint) {
      const route = templateKey(endpoint.url).split("/").filter(Boolean);
      path
        .split("/")
        .filter(Boolean)
        .forEach((part, j) => {
          if (route[j] !== "{}" || /\{\{.*\}\}/.test(part) || NO_ID.test(part)) return;
          // A made-up ID is fine where the step is about one that isn't there.
          if (expectsFailure(s)) return;
          out.push(`Step ${at}: ${part} is a pasted ID. Pass it on from the step that makes it and write {{name}}.`);
        });
      const op = operationOf(known.openapi, endpoint.method === "*" ? s.method : endpoint.method, endpoint.url);
      if (known.openapi && op && s.body && !expectsFailure(s))
        out.push(...unknownFields(known.openapi, op, s).map((f) => `Step ${at}: ${f}`));
    }
    const text = [s.body, s.url, ...s.headers.map((h) => h.join(": "))].join("\n");
    if (SECRET.test(text) || s.headers.some(([k]) => /^authorization$/i.test(k)))
      out.push(`Step ${at}: it has a pasted token. Name a sign-in profile instead; the IDE signs in.`);
    for (const m of s.body.matchAll(/"(\w*[iI]d)"\s*:\s*"([^"]+)"/g))
      if (GUID.test(m[2]!) && !NO_ID.test(m[2]!) && !expectsFailure(s))
        out.push(`Step ${at}: ${m[1]} is a pasted ID. Pass it on from the step that makes it and write {{name}}.`);
    if (!s.checks.length) out.push(`Step ${at}: it has no check, so it would pass whatever the API answers.`);
    for (const c of s.checks)
      if (!CHECK_OPS.includes(c.op))
        out.push(`Step ${at}: ${c.op} is not a check. Use one of ${CHECK_OPS.join(", ")}.`);
    for (const name of variablesOf(s))
      if (!passed.has(name) && !/^(?:host|baseUrl)$/i.test(name))
        out.push(`Step ${at}: {{${name}}} is used before a step passes it on.`);
    for (const p of s.passes) passed.add(p.name);
    if (s.as && s.as !== "none" && !known.profiles.includes(s.as))
      out.push(
        `Step ${at}: there is no sign-in profile ${s.as}.${known.profiles.length ? ` Profiles: ${known.profiles.join(", ")}.` : ""}`,
      );
  });
  const routes = (list: readonly FlowStep[]) =>
    list
      .map((s) => {
        const e = endpointOf(known.endpoints, s.method, s.url);
        return `${e ? routeName(e) : `${s.method} ${pathOf(s.url)}`} ${s.checks.find((c) => c.subject === "status")?.value ?? ""} ${s.as ?? ""}`;
      })
      .join("\n");
  const same = known.flows.find((f) => f.path !== known.path && routes(f.flow.steps) === routes(steps));
  if (same) out.push(`It is a copy of "${same.title}" (${same.path}). Change that flow, or test something it doesn't.`);
  return out;
}

function unknownFields(doc: OpenApi, op: NonNullable<ReturnType<typeof operationOf>>, s: FlowStep): string[] {
  let body: unknown;
  try {
    body = JSON.parse(s.body);
  } catch {
    return ["its body isn't JSON."];
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return [];
  const fields = fieldsOf(doc, op).filter((f) => f.in === "body" && f.name);
  if (!fields.length) return [];
  const names = new Set(fields.map((f) => f.name));
  return Object.keys(body)
    .filter((k) => !names.has(k))
    .map((k) => `${k} isn't a field of ${op.method} ${op.path}. Its fields: ${[...names].join(", ")}.`);
}

// ---------------------------------------------------------------------------
// The rules every flow follows, and the project's own (http/rules.md, read by Claude)

export interface Rule {
  text: string;
  ok: boolean;
  /** What to change, when it isn't followed. */
  fix: string | null;
}

const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Whether a later step reads what step `i` saved. */
function readBack(steps: readonly FlowStep[], i: number): boolean {
  const made = new Set(steps[i]!.passes.map((p) => p.name));
  const used = new Set(variablesOf(steps[i]!));
  return steps
    .slice(i + 1)
    .some(
      (s) =>
        s.method === "GET" && (variablesOf(s).some((v) => made.has(v) || used.has(v)) || (!made.size && !used.size)),
    );
}

export const DEFAULT_RULES = [
  "Read back everything you save",
  "Check the error's code, not its message",
  "Check every step's status",
  "Name a flow after what a person does",
];

/** A sentence of the error, and not a code that is kept there (`detail: "todo.not_found"`). */
const checksText = (c: Check): boolean =>
  /(?:^|\.)(?:message|detail|title|error_description)$/i.test(c.subject) &&
  opTakesValue(c.op) &&
  !/^"[^\s"]*[._:-][^\s"]*"$/.test(c.value);

/** Whether a flow's name is what a person does: "DELETE /notes" names a request, "Delete a note" doesn't. */
export function saysWhatIsDone(title: string): boolean {
  const name = title.trim();
  return (
    name.length > 3 &&
    !/^(?:test|flow|untitled|new flow)\b|https?:|\/api\//i.test(name) &&
    !/^(?:GET|POST|PUT|PATCH|DELETE)\b/.test(name) &&
    !/^(?:get|post|put|patch|delete)\s+\//i.test(name)
  );
}

export function ruleResults(title: string, steps: readonly FlowStep[]): Rule[] {
  const unread = steps.findIndex((s, i) => {
    const path = pathOf(s.url) ?? "";
    // Actions without anything to read (`/auth/login`) are judged by their answer.
    const aboutThing = /\{\{/.test(path) || s.passes.length > 0;
    return (
      WRITES.has(s.method) &&
      aboutThing &&
      !expectsFailure(s) &&
      !/\/(?:login|logout|token|refresh|sign-?in|sign-?out)\b/i.test(path) &&
      !readBack(steps, i)
    );
  });
  const message = steps.findIndex((s) => expectsFailure(s) && s.checks.some(checksText));
  const noStatus = steps.findIndex((s) => !s.checks.some((c) => c.subject === "status"));
  const named = saysWhatIsDone(title);
  const name = (i: number) => `Step ${i + 1} (${steps[i]!.title})`;
  return [
    {
      text: DEFAULT_RULES[0]!,
      ok: unread < 0,
      fix: unread < 0 ? null : `${name(unread)} saves something no later GET reads back.`,
    },
    {
      text: DEFAULT_RULES[1]!,
      ok: message < 0,
      fix:
        message < 0
          ? null
          : `${name(message)} checks the error's text, which changes. Check its code; when it has none, that the text isSet.`,
    },
    {
      text: DEFAULT_RULES[2]!,
      ok: noStatus < 0,
      fix: noStatus < 0 ? null : `${name(noStatus)} doesn't check the status.`,
    },
    {
      text: DEFAULT_RULES[3]!,
      ok: named,
      fix: named ? null : `"${title}" isn't what a person does. Something like "Complete a todo".`,
    },
  ];
}

/** `- ` and numbered lines of http/rules.md. */
export const rulesOf = (text: string | null): string[] =>
  (text ?? "")
    .split("\n")
    .map((l) => /^\s*(?:[-*+]|\d+[.)])\s+(.+?)\s*$/.exec(l)?.[1])
    .filter((l): l is string => !!l);

// ---------------------------------------------------------------------------
// Proof

export interface Noticed {
  /** `The title comes back empty`. */
  what: string;
  /** 1-based step that notices it; null when none does. */
  step: number | null;
  /** 1-based step that lets it through, when one must notice it. */
  missedAt?: number;
}

const describe = (key: string): string => {
  const empty = /^empty (.+)$/.exec(key)?.[1];
  if (key === "empty body") return tx("The answer is empty");
  if (empty) return tx`${empty} comes back empty`;
  if (key === "no id") return tx("The ID is missing");
  if (key === "wrong code") return tx("Wrong error code");
  return tx("Server error");
};

const seen = (key: string, step: number, caught: boolean): Noticed =>
  caught ? { what: describe(key), step } : { what: describe(key), step: null, missedAt: step };

/** Which broken answers the flow would notice. A value that one step lets through counts once a later one checks it. */
export function noticed(steps: readonly FlowStep[], run: Pick<HttpRunResult, "run" | "results">): Noticed[] {
  const own = run.run.steps.flatMap((s, i) => (s.neededBy === null ? [i] : []));
  const out = new Map<string, Noticed>();
  const used = new Set(steps.flatMap(variablesOf));
  own.forEach((index, n) => {
    const result = run.results[index];
    if (!result) return;
    for (const key of result.tried) {
      const kind = /^status /.test(key) ? "status" : key;
      let caught = !result.unnoticed.includes(key);
      // Later steps use the ID, so they fail without it.
      if (!caught && key === "no id")
        caught = !!steps[n]?.passes.some((p) => pathParts(p.from).at(-1) === "id" && used.has(p.name));
      const before = out.get(kind);
      if (kind === "status" || kind === "empty body") {
        // Every step must notice these.
        if (!before || (before.step !== null && !caught)) out.set(kind, seen(key, n + 1, caught));
      } else if (!before || (before.step === null && caught)) out.set(kind, seen(key, n + 1, caught));
    }
  });
  return [...out.values()];
}

export interface Proof {
  ranFromNothing: boolean;
  twice: boolean;
  noticed: Noticed[];
  rules: Rule[];
  /** What to fix, for Claude. */
  problems: string[];
  /** The API answered with a server error, or not as its own document says: not the flow's fault. */
  apiBug: string | null;
  /** It couldn't be tried: the API isn't running, the database is offline. */
  blocked: string | null;
  /** The trace of each of the flow's steps, for what it changed. */
  traces?: (string | null)[];
  /** How each of the flow's steps went the first time. */
  went?: StepWent[];
}

export interface StepWent {
  state: HttpStepResult["state"];
  status: number | null;
  /** The names of the checks that failed. */
  failed: string[];
}

const failureText = (steps: readonly FlowStep[], run: HttpRunResult): string[] =>
  run.results.flatMap((r, i) => {
    if (r.state !== "failed") return [];
    const step = run.run.steps[i]!;
    const why =
      r.error ??
      r.scriptError ??
      r.checks
        .filter((c) => !c.passed)
        .map((c) => (c.message ? `${c.name}: ${c.message}` : c.name))
        .join("; ");
    return [
      `${step.title ?? step.name ?? steps[i]?.title ?? step.url} answered ${r.status ?? "nothing"}${why ? `. ${why}` : ""}`,
    ];
  });

export function judge(
  title: string,
  steps: readonly FlowStep[],
  first: HttpRunResult,
  second: HttpRunResult | null,
  trouble: string | null,
): Proof {
  const rules = ruleResults(title, steps);
  const seen = first.passed ? noticed(steps, first) : [];
  const problems: string[] = [];
  let apiBug: string | null = null;
  if (trouble)
    return { ranFromNothing: false, twice: false, noticed: [], rules, problems: [], apiBug: null, blocked: trouble };
  if (!first.passed) {
    const broke = first.results.findIndex((r) => r.state === "failed");
    const status = first.results[broke]?.status ?? 0;
    const asked = steps[first.run.steps.slice(0, broke).filter((s) => s.neededBy === null).length];
    const wanted = asked?.checks.find((c) => c.subject === "status" && c.op === "is")?.value;
    if (status >= 500 && wanted && Number(wanted) < 500) apiBug = tx`Expected ${wanted}, got ${status}`;
    problems.push(...failureText(steps, first));
  } else if (second && !second.passed)
    problems.push(
      `It only works once. The second run failed: ${failureText(steps, second).join("; ")}. Make what must be unique with {{$uuid}} or {{$random.alphabetic(8)}}.`,
    );
  const own = first.results.filter((_, i) => first.run.steps[i]?.neededBy === null);
  for (const n of seen)
    if (n.step === null)
      problems.push(
        `No check notices this${n.missedAt ? ` in step ${n.missedAt} (${steps[n.missedAt - 1]?.title ?? ""})` : ""}: ${n.what}. ` +
          (n.what === tx("The answer is empty")
            ? "Check a field of that answer by its value there: its status alone, or isSet alone, isn't enough."
            : "Add a check, or read it back in a later step."),
      );
  for (const r of rules) if (r.fix) problems.push(r.fix);
  return {
    ranFromNothing: first.passed,
    twice: !!second?.passed,
    noticed: seen,
    rules,
    problems,
    apiBug,
    blocked: null,
    traces: own.map((r) => r.traceId),
    went: own.map((r) => ({
      state: r.state,
      status: r.status,
      failed: r.checks.filter((c) => !c.passed).map((c) => c.name),
    })),
  };
}

export const isProven = (p: Proof | null) => !!p && !p.blocked && !p.apiBug && p.problems.length === 0 && p.twice;

export const flowText = (title: string, profile: string | null, steps: readonly FlowStep[]): string =>
  printFlow({ title, as: profile, head: "", steps: [...steps] });

/** Endpoints a flow goes through, in its order. */
export function covers(flow: Flow, endpoints: readonly Route[]): Route[] {
  const out: Route[] = [];
  for (const s of flow.steps) {
    const e = endpointOf(endpoints, s.method, s.url);
    if (e && !out.some((o) => routeName(o) === routeName(e))) out.push(e);
  }
  return out;
}

/** The step, 0-based, whose value step `at` uses, per name. */
export const usesOf = (steps: readonly FlowStep[], at: number): { name: string; from: number | null }[] => {
  const set = setBy(steps, at);
  return variablesOf(steps[at]!)
    .filter((n) => !/^(?:host|baseUrl)$/i.test(n))
    .map((name) => ({ name, from: set.get(name) ?? null }));
};
