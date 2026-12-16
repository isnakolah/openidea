/**
 * Claude at every point of the window, with what that point is about. A question is answered
 * where it was asked, beside the chat; a change goes to the chat's queue. Passwords, tokens,
 * cookies and SQL values never leave: only their names do.
 */
import { create } from "zustand";
import { executeActionOrThrow } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { logError, readableLog, groupQueries, formatSql, type QueryGroup } from "@/platform/serverLog";
import { call, commands, type HttpExchange } from "@/platform/ipc";
import { notifications, type AgentFileEdit, type EndpointEntry, type EnqueueProgress } from "@/workbench/contributions";
import { endpointOf, pathOf, routeName, type GoneStep, type Route } from "./cover";
import { answersOf, fieldsOf, operationOf } from "./openapi";
import { currentCoverage, entries, useApi, type ApiFile } from "./project";
import { isSecretColumn, type RowChange } from "./rows";
import { ownSteps, useRuns, type Run } from "./runs";
import type { Draft } from "./send";
import { traceOf, type Trace } from "./trace";
import { asText } from "./waterfall";

export interface ApiContext {
  label: string;
  path?: string;
  /** 1-based. */
  startLine?: number;
  endLine?: number;
  body?: string;
}

// ---------------------------------------------------------------------------
// What is never sent

const HIDDEN = "•••";
const SECRET_HEADER = /^(?:authorization|cookie|set-cookie|proxy-authorization|x-api-key|api-key)$/i;

const maskValue = (value: unknown, name = ""): unknown => {
  if (Array.isArray(value)) return value.map((v) => maskValue(v, name));
  if (typeof value === "object" && value !== null)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskValue(v, k)]));
  return value !== null && typeof value !== "boolean" && isSecretColumn(name) && !/expires/i.test(name)
    ? HIDDEN
    : value;
};

/** `text` without the values of passwords and tokens: JSON by field name, anything else by shape. */
export function masked(text: string): string {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === "object" && value !== null) return JSON.stringify(maskValue(value), null, 2);
  } catch {
    // Not JSON, or a template with {{names}}.
  }
  return text
    .replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, HIDDEN)
    .replace(/\b(Bearer|Basic)\s+(?!\{\{)[\w.~+/=-]+/gi, `$1 ${HIDDEN}`)
    .replace(/("(?:[^"]*(?:password|secret|token|apikey|api_key)[^"]*)"\s*:\s*")(?!\{\{)[^"]*(")/gi, `$1${HIDDEN}$2`)
    .replace(/\b((?:password|secret|access_token|refresh_token|token)=)(?!\{\{)[^&\s]+/gi, `$1${HIDDEN}`);
}

/** A log line without the values bound to its queries. */
export const maskedLine = (line: string) => masked(line.replace(/(Parameters=\[)[^\]]*(\])/g, `$1${HIDDEN}$2`));

export const maskedHeaders = (headers: readonly (readonly [string, string])[]) =>
  headers.map(([k, v]) => `${k}: ${SECRET_HEADER.test(k) ? HIDDEN : v}`);

const MAX_BODY = 6000;
export const clip = (text: string, max = MAX_BODY) =>
  text.length > max ? `${text.slice(0, max)}\n… (${text.length} characters)` : text;
export const fenced = (text: string, language = "") => {
  const fence = text.includes("```") ? "````" : "```";
  return `${fence}${language}\n${text}\n${fence}`;
};

// ---------------------------------------------------------------------------
// Contexts, one per place

const sections = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join("\n\n");

/** An endpoint: its handler, fields, error codes and flows. */
export function endpointContext(entry: EndpointEntry): ApiContext {
  const { openapi, flows } = useApi.getState();
  const route = routeName(entry);
  const op = operationOf(openapi, entry.method, entry.url);
  const fields = openapi && op ? fieldsOf(openapi, op) : [];
  const answers = openapi && op ? answersOf(openapi, op) : [];
  const covering = currentCoverage().byRoute.get(route) ?? [];
  return {
    label: route,
    path: entry.path,
    startLine: entry.line + 1,
    endLine: entry.line + 1,
    body: sections(
      `Endpoint: ${route}${entry.handler ? `, handled by ${entry.handler}` : ""}.`,
      fields.length > 0 &&
        `Fields: ${fields.map((f) => `${f.name} (${f.in}${f.required ? ", required" : ""})`).join(", ")}.`,
      answers.length > 0 && `Documented answers: ${answers.map((a) => [a.status, ...a.codes].join(" ")).join("; ")}.`,
      covering.length
        ? `Flows that cover it: ${covering.map((p) => flows.find((f) => f.path === p)?.title ?? p).join(", ")}.`
        : "No flow covers it.",
    ),
  };
}

export function queriesText(groups: readonly QueryGroup[]): string {
  return groups
    .map(
      (g) =>
        `-- ${g.times > 1 ? `ran ${g.times} times, ` : ""}${g.ms === null ? "time not logged" : `${g.ms} ms`}\n${formatSql(g.query.sql)}`,
    )
    .join("\n\n");
}

const traceText = (trace: Trace | null) =>
  trace &&
  sections(
    trace.queries.length > 0 && `SQL (values left out):\n${fenced(queriesText(groupQueries(trace.queries)), "sql")}`,
    (trace.lines?.length ?? 0) > 0 &&
      `Server log:\n${fenced(
        clip(
          readableLog(trace.lines!)
            .map((l) => `${l.time} ${maskedLine(l.text)}`.trim())
            .join("\n"),
          4000,
        ),
      )}`,
  );

const exchangeText = (x: HttpExchange) =>
  sections(
    `Request:\n${fenced([`${x.request.method} ${masked(x.request.url)}`, ...maskedHeaders(x.request.headers), ...(x.request.body ? ["", clip(masked(x.request.body))] : [])].join("\n"), "http")}`,
    x.response
      ? `Response: ${x.response.status} ${x.response.statusText}\n${x.response.body ? fenced(clip(masked(x.response.body)), "json") : "(no body)"}`
      : `It was not answered: ${x.entry.error ?? "no response"}`,
  );

/** A request that was sent, or a flow's step: what went, what came back, its SQL, log and handler. */
export async function resultContext(run: Run, step: number): Promise<ApiContext> {
  const result = run.results[step];
  const info = run.info.steps[step]!;
  const { exchanges } = useRuns.getState();
  const exchange = result?.exchange ? exchanges[result.exchange] : undefined;
  const entry = endpointOf(entries(), info.method, info.url);
  const trace = await traceOf(result?.traceId ?? null);
  const failed = result?.checks.filter((c) => !c.passed) ?? [];
  const own = ownSteps(run);
  const before = own.indexOf(step) > 0 ? own[own.indexOf(step) - 1]! : null;
  const flow =
    run.info.only === null && own.length > 1 ? `Step ${own.indexOf(step) + 1} of the flow "${run.info.title}": ` : "";
  const beforeResult = before === null ? null : run.results[before];
  const beforeStep = before === null ? null : run.info.steps[before]!;
  const beforeEntry = beforeStep && endpointOf(entries(), beforeStep.method, beforeStep.url);
  return {
    label: info.title ?? info.name ?? `${info.method} ${pathOf(info.url) ?? info.url}`,
    ...(entry ? { path: entry.path, startLine: entry.line + 1, endLine: entry.line + 1 } : {}),
    body: sections(
      `${flow}${info.name ?? ""} ${info.method} ${info.url}${info.profile ? ` as ${info.profile}` : ""}.`,
      beforeResult &&
        `The step before it, ${run.info.steps[before!]!.name ?? run.info.steps[before!]!.url}, answered ${beforeResult.status ?? "nothing"}${beforeEntry ? `. Its handler: ${beforeEntry.path}:${beforeEntry.line + 1}` : ""}.`,
      failed.length > 0 &&
        `Failed checks:\n${failed.map((c) => `- ${c.name}${c.message ? `: ${c.message}` : ""}`).join("\n")}`,
      (result?.uses.length ?? 0) > 0 &&
        `Values it used: ${result!.uses.map((u) => `${u.name} = ${u.secret ? HIDDEN : u.value}`).join(", ")}.`,
      exchange && exchangeText(exchange),
      traceText(trace),
    ),
  };
}

/** The request as the form has it, with what it still has to be told and how it went last. */
export async function requestContext(draft: Draft, last: { run: Run; step: number } | null): Promise<ApiContext> {
  const about = endpointContext(draft.entry);
  return {
    ...about,
    body: sections(
      about.body,
      `The request as the form has it, with what it needs first:\n${fenced(clip(masked(draft.text)), "http")}`,
      draft.asks.length > 0 && `The user still has to give: ${draft.asks.map((a) => a.name).join(", ")}.`,
      last && `The last time it was sent:\n${(await resultContext(last.run, last.step)).body}`,
    ),
  };
}

/** A run's timings, beside those of the runs before it. */
export async function runContext(run: Run, step: number): Promise<ApiContext> {
  const one = await resultContext(run, step);
  const earlier = useRuns
    .getState()
    .runs.filter(
      (r) =>
        r !== run && r.done && r.info.title === run.info.title && (r.info.startedMs ?? 0) < (run.info.startedMs ?? 0),
    )
    .slice(0, 3);
  const traces = new Map<string, Trace | null>();
  for (const id of [run, ...earlier].flatMap((r) => r.results.map((x) => x?.traceId ?? null)))
    if (id) traces.set(id, await traceOf(id));
  const traced = (id: string | null) => (id && traces.get(id)) || null;
  return {
    ...one,
    label: run.info.title,
    body: sections(
      asText(run, traced),
      earlier.length > 0 && `Earlier runs, newest first:\n${earlier.map((r) => asText(r, traced)).join("\n\n")}`,
      one.body,
    ),
  };
}

export function queryContext(group: QueryGroup, entry: EndpointEntry | null): ApiContext {
  return {
    label: group.times > 1 ? tx`Query, ${group.times} times` : tx("Query"),
    ...(entry ? { path: entry.path, startLine: entry.line + 1, endLine: entry.line + 1 } : {}),
    body: sections(
      entry && `Run by ${routeName(entry)}.`,
      group.query.source && `The line that runs it: ${group.query.source.path}:${group.query.source.line + 1}.`,
      fenced(queriesText([group]), "sql"),
    ),
  };
}

export function rowContext(change: RowChange, entry: EndpointEntry | null): ApiContext {
  return {
    label: `${change.table.table}, ${change.key}`,
    ...(entry ? { path: entry.path, startLine: entry.line + 1, endLine: entry.line + 1 } : {}),
    body: sections(
      `${entry ? routeName(entry) : "A request"} ${change.kind} a row of ${change.table.table} (${change.key}).`,
      change.columns
        .map(
          (c) =>
            `- ${c.column}: ${isSecretColumn(c.column) ? `${HIDDEN} → ${HIDDEN}` : `${c.before ?? "null"} → ${c.after ?? "null"}`}`,
        )
        .join("\n"),
    ),
  };
}

export function flowContext(file: ApiFile): ApiContext {
  const body = `The flow "${file.title}":\n${fenced(masked(file.text), "http")}`;
  return { label: file.title, path: file.path, body };
}

/** One step of a flow that didn't run yet. */
export function stepContext(file: ApiFile, at: number): ApiContext {
  const step = file.flow.steps[at];
  const entry = step && endpointOf(entries(), step.method, step.url);
  return {
    ...flowContext(file),
    ...(entry ? { path: entry.path, startLine: entry.line + 1, endLine: entry.line + 1 } : {}),
    label: step?.title ?? file.title,
    body: sections(`About step ${at + 1}, ${step?.title ?? ""}, of:`, flowContext(file).body),
  };
}

/** The commit that last changed the route's line: what it was renamed in. */
async function commitOf(route: Route): Promise<string | null> {
  const entry = entries().find((e) => routeName(e) === routeName(route));
  if (!entry) return null;
  const lines = await call(commands.vcsBlame(entry.path, null, null)).catch(() => null);
  const line = lines?.[entry.line];
  if (!line) return null;
  // Not committed yet: git gives it an all-zero name.
  if (/^0*$/.test(line.commit)) return "an edit that isn't committed yet";
  return `commit ${line.commit.slice(0, 8)}, "${line.summary}"`;
}

/** A flow out of date: the old routes, the new ones and the commit that changed them. */
export async function staleContext(file: ApiFile, gone: readonly GoneStep[]): Promise<ApiContext> {
  const commits = await Promise.all(gone.map((g) => g.now && commitOf(g.now)));
  return {
    ...flowContext(file),
    body: sections(
      `The flow "${file.title}" uses routes the project no longer has:`,
      gone
        .map((g, i) => {
          const s = file.flow.steps[g.step]!;
          return `- step ${g.step + 1}, ${s.title}: ${s.method} ${s.url}${g.now ? ` is now ${routeName(g.now)}${commits[i] ? ` since ${commits[i]}` : ""}` : ", and it isn't clear what replaced it"}`;
        })
        .join("\n"),
    ),
  };
}

/** Nothing to show yet: every route, the sign-in and where the project's tests are. */
export function projectContext(group?: string, list: readonly EndpointEntry[] = entries()): ApiContext {
  const { setup, profiles, flows, rules } = useApi.getState();
  const uncovered = list.filter((e) => !currentCoverage().byRoute.has(routeName(e)));
  return {
    label: group ?? tx("The project's API"),
    body: sections(
      `${group ? `The ${group} endpoints` : list.length < entries().length ? "The chosen endpoints" : "The project's endpoints"}, ${uncovered.length} of ${list.length} without a flow:\n${list.map((e) => `- ${routeName(e)}${uncovered.includes(e) ? "" : " (covered)"}`).join("\n")}`,
      profiles.length
        ? `Sign-in profiles: ${profiles.map((p) => p.name).join(", ")}.`
        : "No sign-in profile is set up.",
      flows.length > 0 && `Flows: ${flows.map((f) => f.title).join(", ")}.`,
      setup?.tests?.example && `An existing test to follow: ${setup.tests.example}.`,
      rules && `The project's rules for flows:\n${rules.trim()}`,
    ),
  };
}

// ---------------------------------------------------------------------------
// Asking

export interface Asked {
  id: number;
  question: string;
  answer: string | null;
  /** `chat`: it went to the chat; `sent` says where it stands there. */
  state: "asking" | "answered" | "chat";
  sent?: EnqueueProgress;
  /** The changes the chat made for it were taken back. */
  undone?: boolean;
}

/** Questions and answers by the place they were asked at. */
export const useAsked = create<{ byPlace: Readonly<Record<string, readonly Asked[]>> }>(() => ({ byPlace: {} }));

let nextId = 1;
const FOR_CHAT = "[chat]";

const patch = (place: string, id: number, change: Partial<Asked>) =>
  useAsked.setState((s) => ({
    byPlace: { ...s.byPlace, [place]: (s.byPlace[place] ?? []).map((a) => (a.id === id ? { ...a, ...change } : a)) },
  }));

function addAsked(place: string, question: string, state: Asked["state"]): number {
  const id = nextId++;
  useAsked.setState((s) => ({
    byPlace: { ...s.byPlace, [place]: [...(s.byPlace[place] ?? []), { id, question, answer: null, state }].slice(-12) },
  }));
  return id;
}

export const forgetAsked = (place: string) => useAsked.setState((s) => ({ byPlace: { ...s.byPlace, [place]: [] } }));

/**
 * `by`: a `chat` answers from its conversation, a hidden task (`alone`) may read files. Both hand a
 * change on to the chat, unless the answer itself is what is wanted (`whole`).
 */
export const sideQuestion = (
  context: ApiContext,
  question: string,
  earlier: readonly Asked[],
  { by = "chat", whole = false }: { by?: "chat" | "alone"; whole?: boolean } = {},
) =>
  sections(
    `The user asks about something in the Endpoints window. Your answer is ${whole ? "used" : "shown"} right there${whole ? "" : ", under the question"}.`,
    context.body,
    earlier.length > 0 &&
      `Earlier here:\n${earlier.map((a) => `User: ${a.question}\nClaude: ${a.answer ?? ""}`).join("\n")}`,
    `The question:\n${question}`,
    whole
      ? `Answer from the text above${by === "alone" ? " and, when it isn't enough, the project's files" : " and this conversation"}. Don't change files or run commands.`
      : `${by === "alone" ? "Answer from the text above, reading the project's files when it isn't enough" : "If you can answer it from this conversation and the text above, answer"} in one to three short sentences. ` +
          `If it asks for a change, or needs ${by === "alone" ? "" : "files read, "}requests sent or commands run, don't answer it: reply with ` +
          `${FOR_CHAT} and then one short sentence saying what will be done. It then goes to the main conversation by itself.`,
  );

/** Queues a change in the chat the user is in. */
export async function tellChat(
  context: ApiContext,
  text: string,
  task?: string | null,
  onProgress?: (p: EnqueueProgress) => void,
): Promise<void> {
  try {
    await executeActionOrThrow("agents.enqueue", {
      text,
      context: [context],
      preferSessionForPath: context.path,
      ...(task && { task }),
      ...(onProgress && { onProgress }),
      origin: "askBox",
    });
  } catch (e) {
    notifications().notify({
      level: "error",
      title: tx("Couldn't send it to Claude"),
      body: e instanceof Error ? e.message : String(e),
      key: "api-claude",
    });
  }
}

/** A change asked for at `place`: the chat makes it, and its answer comes back there. */
export async function tellFrom(
  place: string,
  context: ApiContext | Promise<ApiContext>,
  text: string,
  shown = text,
): Promise<void> {
  const id = addAsked(place, shown, "chat");
  await tellChat(await context, text, null, (sent) => patch(place, id, { sent }));
}

/** Takes back what the chat changed for a question. */
export async function undoAsked(
  place: string,
  id: number,
  undo: (edits: readonly AgentFileEdit[]) => Promise<boolean>,
): Promise<void> {
  const edits = useAsked.getState().byPlace[place]?.find((a) => a.id === id)?.sent?.edits;
  if (edits?.length && (await undo(edits))) patch(place, id, { undone: true });
}

export interface AskOptions {
  /** The question as the user sees it, when it is one of the offered ones. */
  shown?: string;
  /** Uses the answer (fills the form); the line to show for it, or null when it is no use. */
  take?: (answer: string) => string | null;
}

/** Asks in place; a question that needs work moves on to the chat by itself. */
export async function askHere(
  place: string,
  context: ApiContext | Promise<ApiContext>,
  question: string,
  { shown = question, take }: AskOptions = {},
): Promise<void> {
  const earlier = useAsked.getState().byPlace[place] ?? [];
  const id = addAsked(place, shown, "asking");
  const about = await context;
  let answer: string | undefined;
  const known = earlier.filter((a) => a.state === "answered");
  const whole = !!take;
  try {
    await executeActionOrThrow("agents.askAside", {
      text: sideQuestion(about, question, known, { whole }),
      alone: sideQuestion(about, question, known, { by: "alone", whole }),
      preferSessionForPath: about.path,
      onAnswer: (a: string) => (answer = a),
    });
  } catch {
    // Nobody can answer aside: the question goes to a chat.
  }
  const text = answer?.trim();
  if (text && !text.startsWith(FOR_CHAT)) {
    return patch(place, id, { answer: take ? (take(text) ?? text) : text, state: "answered" });
  }
  patch(place, id, { answer: text?.slice(FOR_CHAT.length).trim() || null, state: "chat" });
  await tellChat(about, question, null, (sent) => {
    // What is to be used is used, whoever wrote it.
    const used = sent.state === "done" && sent.reply ? take?.(sent.reply) : null;
    patch(place, id, used ? { answer: used, state: "answered" } : { sent });
  });
}

/** The first thing to look at when a request failed in the server. */
export const serverError = (trace: Trace | null) => (trace?.lines ? logError(trace.lines) : null);
