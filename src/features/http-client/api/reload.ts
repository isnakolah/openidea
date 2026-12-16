/**
 * Send again when code changes: after a save, the request goes out again once the API has the
 * change, and what differs from the last answer is listed. An API that doesn't reload by itself is
 * restarted. Only requests that read repeat by themselves.
 */
import { create } from "zustand";
import { onIdeEvent } from "@/platform/ipc";
import { ipcPath } from "@/platform/paths";
import { runOutput } from "@/workbench/contributions";
import { tx } from "@/platform/i18n";
import { prettyBody } from "../format";
import { endpointOf, routeName } from "./cover";
import { apiRuns, debugSession, entries, useApi, webConfig } from "./project";
import { latestFor, loadExchange, troubleOf, useRuns, type Run } from "./runs";
import { answers, launchApi, NotStarted, sendDraft, useDrafts } from "./send";

export interface Resent {
  at: number;
  file: string;
  what: string;
  status: number | null;
  /** Fields that are new, gone or different in the answer. */
  fields: { added: string[]; removed: string[]; changed: string[] };
  /** How the API got the change; null when it was never sent. */
  how: "reloaded" | "restarted" | null;
  ms: number;
  /** What was sent, and the answer before it as text. */
  sent: { run: Run; step: number; before: string | null } | null;
}

export const useReload = create<{
  on: Readonly<Record<string, boolean>>;
  log: Readonly<Record<string, readonly Resent[]>>;
  /** A request that writes, waiting for someone to say yes. */
  waiting: Readonly<Record<string, { file: string; how: "reloaded" | "restarted"; ms: number }>>;
  /** The changed file the API is taking in. */
  taking: string | null;
}>(() => ({ on: {}, log: {}, waiting: {}, taking: null }));

export const repeatsByItself = (method: string) => method === "GET" || method === "HEAD";

export function toggleReload(route: string): void {
  const on = !useReload.getState().on[route];
  useReload.setState((s) => {
    const { [route]: _, ...waiting } = s.waiting;
    return { on: { ...s.on, [route]: on }, log: { ...s.log, [route]: [] }, waiting };
  });
  if (on) {
    settle();
    generates = down = false;
  }
  // Something for the first change to differ from.
  const draft = useDrafts.getState().byRoute[route];
  if (on && draft && repeatsByItself(draft.entry.method) && !lastAnswer(route)) void first(route);
}

async function first(route: string): Promise<void> {
  if (await answers(address())) await sendDraft(route).catch(() => null);
}

/** The newest answer of `route`: its run, and the place in it. */
function lastAnswer(route: string): { run: Run; step: number } | null {
  const all = entries();
  const is = (s: { method: string; url: string }) => {
    const found = endpointOf(all, s.method, s.url);
    return !!found && routeName(found) === route;
  };
  return latestFor(
    useRuns.getState().runs.filter((r) => r.info.steps.some((s, i) => is(s) && r.results[i]?.exchange)),
    is,
  );
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The fields that differ between two JSON answers, as paths; arrays compare by their first item. */
export function diffFields(before: unknown, after: unknown, at = ""): Resent["fields"] {
  const out: Resent["fields"] = { added: [], removed: [], changed: [] };
  if (Array.isArray(before) && Array.isArray(after)) {
    if (!before.length || !after.length)
      return before.length === after.length ? out : { ...out, changed: [at || "body"] };
    return diffFields(before[0], after[0], `${at}[0]`);
  }
  if (!isObject(before) || !isObject(after)) {
    if (JSON.stringify(before) !== JSON.stringify(after)) out.changed.push(at || "body");
    return out;
  }
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const path = at ? `${at}.${key}` : key;
    if (!(key in before)) out.added.push(path);
    else if (!(key in after)) out.removed.push(path);
    else {
      const inner = diffFields(before[key], after[key], path);
      for (const k of ["added", "removed", "changed"] as const) out[k].push(...inner[k]);
    }
  }
  return out;
}

export function describeDiff(f: Resent["fields"]): string {
  const parts = [
    f.added.length && tx`${f.added.join(", ")} added`,
    f.removed.length && tx`${f.removed.join(", ")} removed`,
    f.changed.length && tx`${f.changed.join(", ")} changed`,
  ].filter(Boolean);
  return parts.join("; ") || tx("no difference");
}

/** The same in a few words, beside the answer's time. */
export function countDiff(f: Resent["fields"]): string {
  const [added, removed, changed] = [f.added.length, f.removed.length, f.changed.length];
  return [
    added && (added === 1 ? tx("1 field added") : tx`${added} fields added`),
    removed && (removed === 1 ? tx("1 field removed") : tx`${removed} fields removed`),
    changed && (changed === 1 ? tx("1 field changed") : tx`${changed} fields changed`),
  ]
    .filter(Boolean)
    .join(", ");
}

const jsonOrText = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const BROKEN =
  /\berror (?:CS|TS|FS|BC)\d+|Unable to apply changes|COMPILATION ERROR|Compilation failed|(?:Syntax|Indentation)Error:/;
/** What the usual reloaders print when the app has the change. */
const READY =
  /changes applied|No managed code changes|hot reload (?:of changes )?succeeded|Now listening on|startup complete|Started \S+ in [\d.]+ s|Running on http|listening (?:on|at)|ready in|successfully started/i;
/** Changes put into the running app, without a build. */
const HOT = /^dotnet watch .*(?:Hot reload enabled|changes applied)/;
/** Frameworks that read the code again for each request. */
const READS_EACH_TIME = /^(?:Laravel|Symfony)$/;

const address = () => useApi.getState().address ?? webConfig()?.url ?? "";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const apiOutput = (matches: RegExp) => {
  const id = webConfig()?.id;
  return runOutput()
    ?.sessionLinesMatching?.((l) => matches.test(l), 5_000)
    .find((s) => s.configId === id && s.running);
};
const printed = (matches: RegExp) => apiOutput(matches)?.lines.filter((l) => matches.test(l)).length ?? 0;

/** Whether the running API notices a change by itself: set to, or started that way from here. */
const watches = () => !!webConfig()?.reloads || printed(/^dotnet watch /) > 0;

type Reloaded = { how: "reloaded" | "restarted"; ms: number } | { failed: string };

/** What the output said when the last change was done with: what it says since is about the next one. */
let seen = { broken: 0, ready: 0 };
const settle = () => void (seen = { broken: printed(BROKEN), ready: printed(READY) });
/** When a source file changed last. */
let lastChange = 0;
/** Files saved together, and those a build writes, belong to one change. */
const QUIET = 500;

let building = false;
/** Stopped from here for a build that then failed: the next change starts it. */
let down = false;
/** Its build writes source files: hot reload leaves those as they were. */
let generates = false;

/**
 * Resolves once the API runs the saved code, or can't. `fully`: started again, because hot reload
 * never runs the code of the start again.
 */
async function reloaded(fully = false): Promise<Reloaded> {
  const started = lastChange;
  const ms = () => performance.now() - started;
  if (debugSession()) return { failed: tx("being debugged: restart it to send the new code") };
  // One this IDE didn't start, or that reads its code for each request, says nothing.
  const says = (apiRuns() || down) && !READS_EACH_TIME.test(entries()[0]?.framework ?? "");
  const restarts = says && (down || fully || !watches() || (generates && printed(HOT) > 0));
  // A console that was cleared since starts counting again.
  seen = { broken: Math.min(seen.broken, printed(BROKEN)), ready: Math.min(seen.ready, printed(READY)) };
  building = restarts;
  if (restarts) {
    down = true;
    try {
      await launchApi(false, true);
      down = false;
    } catch (e) {
      // What runs before the launch failed, and said why in its own window.
      if (e instanceof NotStarted) return { failed: tx("didn't build, not sent") };
      return { failed: e instanceof Error ? e.message : String(e) };
    }
    seen = { broken: 0, ready: 0 };
  }
  while (ms() < 120_000) {
    if (printed(BROKEN) > seen.broken) return { failed: tx("didn't compile, not sent") };
    if (restarts && !apiRuns()) return { failed: tx("the API stopped, not sent") };
    const done = !says || printed(READY) > seen.ready || (!restarts && ms() > 15_000);
    const quiet = performance.now() - lastChange >= QUIET;
    // oxlint-disable-next-line no-await-in-loop -- asks again until the API is back
    if (done && quiet && (await answers(address()))) return { how: restarts ? "restarted" : "reloaded", ms: ms() };
    // oxlint-disable-next-line no-await-in-loop
    await wait(100);
  }
  return { failed: tx("the API didn't come back") };
}

const NOTHING = { added: [], removed: [], changed: [] };
const note = (route: string, entry: Omit<Resent, "at">) =>
  useReload.setState((s) => ({
    log: { ...s.log, [route]: [{ ...entry, at: Date.now() }, ...(s.log[route] ?? [])].slice(0, 20) },
  }));

const bodyOf = async (exchange: string | null | undefined) => {
  const response = exchange ? (await loadExchange(exchange))?.response : null;
  return response?.body ?? null;
};
const pretty = (body: string) => prettyBody(typeof jsonOrText(body) === "string" ? "text" : "json", body);

async function again(
  route: string,
  file: string,
  reload: { how: "reloaded" | "restarted"; ms: number },
  /** Takes the change in for certain, when the answer shows none of it. */
  surely?: () => Promise<Reloaded>,
): Promise<void> {
  const last = lastAnswer(route);
  const before = await bodyOf(last?.run.results[last.step]?.exchange);
  const draft = useDrafts.getState().byRoute[route];
  // The same record as last time: a save must not create another one.
  const reuse = !!draft && repeatsByItself(draft.entry.method) ? last?.run.results[last.step]?.uses : undefined;
  const result = await sendDraft(route, { confirmed: true, reuse }).catch(() => null);
  const got = result?.results.at(-1);
  if (!result || !got || !useReload.getState().on[route]) return;
  if (troubleOf(got) === "notRunning") {
    note(route, { file, what: tx("the API didn't come back"), status: null, fields: NOTHING, ...reload, sent: null });
    return;
  }
  const after = await bodyOf(got.exchange);
  const fields = before !== null && after !== null ? diffFields(jsonOrText(before), jsonOrText(after)) : NOTHING;
  if (surely && !got.error && !countDiff(fields)) {
    const full = await surely();
    if ("failed" in full) return failed(route, file, full.failed);
    return again(route, file, full);
  }
  const run = useRuns.getState().runs.find((r) => r.info.id === result.run.id);
  note(route, {
    file,
    what: got.error ?? describeDiff(fields),
    status: got.status,
    fields,
    ...reload,
    sent: run
      ? { run, step: result.results.length - 1, before: before === null || after === null ? null : pretty(before) }
      : null,
  });
}

const failed = (route: string, file: string, what: string) =>
  note(route, { file, what, status: null, fields: NOTHING, how: null, ms: 0, sent: null });

const isOn = () => Object.entries(useReload.getState().on).flatMap(([route, on]) => (on ? [route] : []));

let reloading = false;

async function changed(file: string): Promise<void> {
  if (reloading) return;
  const take = async (fully = false) => {
    reloading = true;
    useReload.setState({ taking: file });
    return reloaded(fully).finally(() => {
      reloading = false;
      useReload.setState({ taking: null });
      settle();
    });
  };
  const applied = printed(HOT);
  const reload = await take();
  const hot = "how" in reload && reload.how === "reloaded" && printed(HOT) > applied;
  // Once for all of them.
  let full: Promise<Reloaded> | null = null;
  const surely = hot ? () => (full ??= take(true)) : undefined;
  for (const route of isOn()) {
    const draft = useDrafts.getState().byRoute[route];
    if (!draft) continue;
    if ("failed" in reload) failed(route, file, reload.failed);
    else if (!repeatsByItself(draft.entry.method))
      useReload.setState((s) => ({ waiting: { ...s.waiting, [route]: { file, ...reload } } }));
    // oxlint-disable-next-line no-await-in-loop -- one after the other, as they were turned on
    else await again(route, file, reload, surely);
  }
}

export function sendWaiting(route: string): void {
  const held = useReload.getState().waiting[route];
  useReload.setState((s) => {
    const { [route]: _, ...waiting } = s.waiting;
    return { waiting };
  });
  if (held) void again(route, held.file, held);
}

export function installReload(): () => void {
  return onIdeEvent("fsChanged", (e) => {
    if (!isOn().length) return;
    const { dir } = useApi.getState();
    const source = [...e.modified, ...e.created, ...e.removed]
      .map((p) => ipcPath(String(p)))
      .find(
        (p) =>
          !p.startsWith(`${dir}/`) &&
          !/\/(?:bin|obj|node_modules|target|dist|\.git)\//.test(p) &&
          /\.(?:cs|cshtml|java|kt|py|php|ts|js|go|rb|rs|json|ya?ml)$/i.test(p),
      );
    if (!source) return;
    // Written while the API is built, not by someone typing.
    if (reloading && building) generates = true;
    lastChange = performance.now();
    void changed(source.slice(source.lastIndexOf("/") + 1));
  });
}
