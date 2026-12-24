/** Sending: an endpoint with everything it needs, a flow, and starting the API first when it isn't running. */
import { create } from "zustand";
import { executeActionOrThrow } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands, type HttpRunResult, type HttpStepResult } from "@/platform/ipc";
import { notifications, type EndpointEntry } from "@/workbench/contributions";
import { confirm } from "@/workbench/messages";
import { effectiveEnvironment, effectiveEnvironmentSource } from "../store";
import { endpointOf, routeName } from "./cover";
import { writeText } from "./files";
import { parseFlow, replaceStep, slug, type FlowStep } from "./flowFile";
import {
  bundle,
  define,
  giveFrom,
  groupOf,
  listOf,
  neededBy,
  paramOf,
  singular,
  takenIn,
  variableOf,
  type Ask,
  type Taken,
} from "./needs";
import { apiRuns, debugSession, entries, reloadFile, saveSetup, useApi, webConfig, type ApiFile } from "./project";
import {
  apiSource,
  diffRows,
  newValues,
  snapshot,
  unreadable,
  useRowChanges,
  watch,
  watchedTables,
  type RowsOf,
} from "./rows";
import { loadExchange, startRun, stepName, troubleOf } from "./runs";
import { isLocal, SIGNED_OUT } from "./setup";
import { traceOf } from "./trace";

/** An endpoint's request as the form shows it, in the file it is or will be in. */
export interface Draft {
  route: string;
  entry: EndpointEntry;
  path: string;
  text: string;
  index: number;
  asks: Ask[];
}

export const useDrafts = create<{
  byRoute: Readonly<Record<string, Draft>>;
  /** Requests waiting for "this will create data on a shared API". */
  confirming: Readonly<Record<string, string>>;
  /** The run configuration being started before a send, by route. */
  starting: Readonly<Record<string, boolean>>;
}>(() => ({ byRoute: {}, confirming: {}, starting: {} }));

export const stepOf = (d: Draft): FlowStep => parseFlow(d.text).steps[d.index]!;

/** The values it gets from what is sent first, by the file or by an edit. */
export const takenOf = (d: Draft): Taken[] => takenIn(d.text, d.index, entries());

const isFor = (endpoints: readonly EndpointEntry[], route: string) => (s: FlowStep) => {
  const found = endpointOf(endpoints, s.method, s.url);
  return !!found && routeName(found) === route;
};

/** The draft of `entry`: its request from the project's files, else one made from what is known. */
export function makeDraft(entry: EndpointEntry): Draft {
  const { files, flows, dir, openapi } = useApi.getState();
  const endpoints = entries();
  const route = routeName(entry);
  const own = files.find((f) => f.flow.steps.some(isFor(endpoints, route)));
  const path = own?.path ?? `${dir}/${slug(groupOf(entry))}.http`;
  const text = own?.text ?? files.find((f) => f.path === path)?.text ?? "";
  // Routes the code scan doesn't know (one typed by hand) still send.
  const known = endpoints.some((e) => routeName(e) === route) ? endpoints : [...endpoints, entry];
  const { taken: _, ...made } = bundle(
    text,
    entry,
    known,
    openapi,
    flows.map((f) => f.flow),
  );
  return { route, entry, path, ...made };
}

export function draftOf(entry: EndpointEntry): Draft {
  const route = routeName(entry);
  const known = useDrafts.getState().byRoute[route];
  if (known) return known;
  const draft = makeDraft(entry);
  useDrafts.setState((s) => ({ byRoute: { ...s.byRoute, [route]: draft } }));
  return draft;
}

export function changeDraft(route: string, change: Partial<Pick<Draft, "text" | "asks" | "index">>): void {
  useDrafts.setState((s) => {
    const draft = s.byRoute[route];
    return draft ? { byRoute: { ...s.byRoute, [route]: { ...draft, ...change } } } : s;
  });
}

export function changeStep(route: string, change: (step: FlowStep) => FlowStep): void {
  const draft = useDrafts.getState().byRoute[route];
  if (draft) changeDraft(route, { text: replaceStep(draft.text, draft.index, change(stepOf(draft))) });
}

/** The answer to "what should this be?", kept in the file. */
export function answerAsk(route: string, name: string, value: string): void {
  const draft = useDrafts.getState().byRoute[route];
  if (!draft) return;
  changeDraft(route, { text: define(draft.text, name, value), asks: draft.asks.filter((a) => a.name !== name) });
}

/** The value comes from `entry`'s answer from now on. */
export function answerFrom(route: string, name: string, entry: EndpointEntry): void {
  const draft = useDrafts.getState().byRoute[route];
  const given = draft && giveFrom(draft.text, draft.index, name, entry, entries(), useApi.getState().openapi);
  if (draft && given) changeDraft(route, { ...given, asks: draft.asks.filter((a) => a.name !== name) });
}

/** The path values of a request another one makes or lists: `todoId`, with the noun it names. */
export function takenValues(draft: Draft): { name: string; noun: string; at: number }[] {
  const parts = draft.entry.url.split("/").filter(Boolean);
  return parts.flatMap((part, at) => {
    if (paramOf(part) === null) return [];
    const before = parts.slice(0, at).findLast((p) => paramOf(p) === null);
    return [{ name: variableOf(draft.entry.url, at), noun: singular(before ?? "value").toLowerCase(), at }];
  });
}

export interface Existing {
  value: string;
  label: string;
}

/** What the API has now for `name`, from the endpoint that lists them. Null when none does. */
export async function existing(route: string, name: string): Promise<Existing[] | null> {
  const draft = useDrafts.getState().byRoute[route];
  const taken = draft && takenValues(draft).find((t) => t.name === name);
  if (!draft || !taken) return null;
  const { openapi, address } = useApi.getState();
  const lister = listOf(draft.entry.url, taken.at, entries(), openapi)?.endpoint;
  if (!lister) return null;
  const made = bundle("", lister, entries(), openapi);
  if (made.asks.length) return null;
  const run = await startRun(`existing:${route}`, {
    path: draft.path,
    text: made.text,
    only: made.index,
    address,
    profile: profileFor(route),
    title: tx("Choose a value"),
  }).catch(() => null);
  const last = run?.results.at(-1);
  const exchange = last?.exchange ? await loadExchange(last.exchange) : null;
  return listed(exchange?.response?.body ?? null, /\{([^}:?]+)/.exec(segmentAt(draft.entry.url, taken.at))?.[1]);
}
const segmentAt = (url: string, at: number) => url.split("/").filter(Boolean)[at] ?? "";

/** The items of a list answer, by ID (the field `param`, when they have it) and the text a person knows them by. */
export function listed(body: string | null, param = "id"): Existing[] {
  let value: unknown;
  try {
    value = JSON.parse(body ?? "");
  } catch {
    return [];
  }
  const values = typeof value === "object" && value !== null ? Object.values(value) : [];
  const list = Array.isArray(value)
    ? value
    : values.every(Array.isArray)
      ? values.flat()
      : (values.find(Array.isArray) ?? []);
  return (list as unknown[]).flatMap((item) => {
    if (typeof item === "string" || typeof item === "number") return [{ value: String(item), label: String(item) }];
    if (typeof item !== "object" || item === null) return [];
    const fields = Object.entries(item as Record<string, unknown>);
    const id =
      fields.find(([k]) => k.toLowerCase() === param.toLowerCase()) ??
      fields.find(([k]) => /^(?:id|uuid)$/i.test(k)) ??
      fields.find(([k]) => /id$/i.test(k));
    if (!id || (typeof id[1] !== "string" && typeof id[1] !== "number")) return [];
    const name =
      fields.find(([k, v]) => /^(?:title|name|label|email|key|code|slug)$/i.test(k) && typeof v === "string") ??
      fields.find(([k, v]) => k !== id[0] && typeof v === "string");
    return [{ value: String(id[1]), label: name ? String(name[1]) : String(id[1]) }];
  });
}

/** Sends with `value` instead of what another request would make. */
export function takeValue(route: string, name: string, value: string): void {
  const draft = useDrafts.getState().byRoute[route];
  if (!draft) return;
  const { steps } = parseFlow(draft.text);
  const step = steps[draft.index]!;
  const written = new RegExp(String.raw`\{\{\s*${name}\s*\}\}`, "g");
  const makers = new Set(steps.filter((s) => s.passes.some((p) => p.name === name)).map((s) => s.id));
  changeDraft(route, {
    text: replaceStep(draft.text, draft.index, {
      ...step,
      url: step.url.replace(written, () => encodeURIComponent(value)),
      body: step.body.replace(written, () => value),
      needs: step.needs.filter((id) => !makers.has(id)),
    }),
    asks: draft.asks.filter((a) => a.name !== name),
  });
}

// ---------------------------------------------------------------------------
// Who a request is sent as

const SEND_AS = "openidea.api.sendAs.v1";
const readSendAs = (): Record<string, string> => {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(SEND_AS) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
};
/** The profile picked per request or flow; the file and the setup decide for the rest. */
export const useSendAs = create<{ by: Readonly<Record<string, string>> }>(() => ({ by: readSendAs() }));

export function sendAs(key: string, profile: string | null): void {
  useSendAs.setState((s) => {
    const { [key]: _, ...by } = s.by;
    return { by: profile === null ? by : { ...by, [key]: profile } };
  });
  try {
    globalThis.localStorage?.setItem(SEND_AS, JSON.stringify(useSendAs.getState().by));
  } catch {
    /* storage unavailable */
  }
}
export const profileFor = (key: string): string | null => useSendAs.getState().by[key] ?? null;

/** Drafts nobody edited follow the files, the document and the endpoints. */
export function refreshDrafts(before: { files: readonly ApiFile[] }): void {
  useDrafts.setState((s) => {
    const byRoute: Record<string, Draft> = {};
    for (const [route, d] of Object.entries(s.byRoute)) {
      const old = before.files.find((f) => f.path === d.path)?.text;
      const now = useApi.getState().files.find((f) => f.path === d.path)?.text;
      if (old !== undefined && d.text !== old && old === now) byRoute[route] = d;
      else if (old === undefined && now === undefined) byRoute[route] = d;
      else if (now === d.text) byRoute[route] = d;
    }
    return { byRoute };
  });
}

/** Whether the request would create data on an API that isn't on this machine. */
export const createsElsewhere = (draft: Draft, address: string | null) =>
  !isLocal(address) &&
  [stepOf(draft), ...neededBy(parseFlow(draft.text).steps, draft.index)].some((s) => !/^(?:GET|HEAD)$/.test(s.method));

/** Whether it would delete something nobody chose: the first one of a list. */
export const deletesListed = (draft: Draft) => draft.entry.method === "DELETE" && takenOf(draft).some((t) => t.listed);

export interface SendOptions {
  profile?: string | null;
  /** The shared-API question was answered. */
  confirmed?: boolean;
  agent?: string | null;
  /** The values an earlier send of it used: they are sent again instead of making new ones. */
  reuse?: readonly { name: string; value: string; from: number | null }[];
  /** Right before the request itself, after what it needs. */
  before?: () => Promise<unknown>;
}

/** Writes the request to its file, the first time and after an edit. */
async function keep(draft: Draft): Promise<void> {
  const file = useApi.getState().files.find((f) => f.path === draft.path);
  if (file?.text === draft.text) return;
  await writeText(draft.path, draft.text);
  await reloadFile(draft.path);
}

export async function sendDraft(route: string, options: SendOptions = {}): Promise<HttpRunResult | null> {
  const draft = useDrafts.getState().byRoute[route];
  if (!draft || draft.asks.length) return null;
  const { address, setup } = useApi.getState();
  if (!options.confirmed && (createsElsewhere(draft, address) || deletesListed(draft))) {
    useDrafts.setState((s) => ({ confirming: { ...s.confirming, [route]: address ?? "" } }));
    return null;
  }
  useDrafts.setState((s) => {
    const { [route]: _, ...confirming } = s.confirming;
    return { confirming };
  });
  await keep(draft);
  const source = (await apiSource(setup?.database))?.id ?? null;
  const tables = watchedTables(route);
  // After what it needs was created, so an update shows what it changed.
  // Given by a request sent first, then or in an earlier send.
  const given = new Set(takenOf(draft).map((t) => t.name));
  const reused = (options.reuse ?? [])
    .filter((u) => u.from !== null || given.has(u.name))
    .map((u): [string, string] => [u.name, u.value]);
  const needy = stepOf(draft).needs.length > 0 && !reused.length;
  let before: RowsOf[] = [];
  const look = async () => {
    if (source && tables.length) before = await snapshot(source, tables);
  };
  if (!needy) await look();
  const { before: first } = options;
  const beforeLast = async () => {
    if (needy) await look();
    await first?.();
  };
  const result = await startRun(
    route,
    {
      path: draft.path,
      text: reused.length ? replaceStep(draft.text, draft.index, { ...stepOf(draft), needs: [] }) : draft.text,
      overrides: reused,
      only: draft.index,
      address,
      profile: options.profile ?? profileFor(route),
      title: stepOf(draft).title,
      holdAt: first ? draft.index : null,
    },
    options.agent,
    first || (needy && source && tables.length) ? beforeLast : undefined,
  );
  void learn(route, result.results.at(-1) ?? null, source, before);
  return result;
}

/** After an answer: which tables it wrote, and what changed in them. */
async function learn(
  route: string,
  result: HttpStepResult | null,
  source: string | null,
  before: Awaited<ReturnType<typeof snapshot>>,
) {
  const trace = await traceOf(result?.traceId ?? null);
  if (!trace || !result?.traceId) return;
  watch(route, trace.changes);
  if (!source || !trace.changes.length) return;
  const after = await snapshot(source, [...new Set(trace.changes.map((c) => c.table))]);
  const was = (a: RowsOf) => before.find((b) => b.table === a.table && b.schema === a.schema);
  const changes = after.flatMap((a) => {
    const old = was(a);
    if (old) return diffRows(old, a);
    const named = (c: { table: string }) => c.table.replace(/^.*\./, "").toLowerCase() === a.table.toLowerCase();
    return trace.changes.filter(named).flatMap((c) => newValues(a, c, trace.queries));
  });
  const problem = after.length ? undefined : ((await unreadable(source)) ?? undefined);
  useRowChanges.setState((s) => ({
    byTrace: { ...s.byTrace, [result.traceId!]: { compared: after.every(was), changes, problem } },
  }));
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Nothing started: the question whether to stop the running one was declined, or the run said why itself. */
export class NotStarted extends Error {
  constructor() {
    super(tx("The API wasn't started."));
  }
}

/** An API started outside the IDE holds its port: it goes first, when the user agrees. */
async function makeRoom(address: string): Promise<void> {
  if (apiRuns() || !(await answers(address))) return;
  // One the IDE stopped a moment ago is still closing its port.
  await wait(800);
  const holder = await call(commands.httpPortHolder(address)).catch(() => null);
  if (!holder) return;
  const at = new URL(address).host;
  if (holder.forwarder)
    throw new Error(tx`${holder.name} serves ${at}. Stop the container or tunnel first, then start the API from here.`);
  const agreed = await confirm({
    title: "Stop the Running API?",
    message: tx`“${holder.name}” (process ${holder.pid}) serves ${at} and was started outside the IDE. It has to stop before the API can start from here.`,
    ok: "Stop and Start Here",
  });
  if (!agreed) throw new NotStarted();
  await call(commands.httpPortRelease(address, holder.pid));
}

/**
 * Starts or restarts the API's run configuration, without waiting until it answers. `watch`: so
 * that it takes code changes by itself, where its framework can, and without asking to stop it.
 */
export async function launchApi(debug = false, watch = false): Promise<void> {
  const config = webConfig();
  if (!config) throw new Error(tx("No run configuration starts this API. Choose one in API Setup."));
  await makeRoom(useApi.getState().address ?? config.url);
  await executeActionOrThrow("run.startInBackground", { id: config.id, debug, watch });
  const until = Date.now() + 3_000;
  while (debug ? !debugSession() : !apiRuns()) {
    if (Date.now() > until) throw new NotStarted();
    // oxlint-disable-next-line no-await-in-loop -- waits for the session
    await wait(100);
  }
}

/** Starts the API and resolves once it accepts connections; rejects when it stops or takes too long. */
export async function startApi(debug = false): Promise<void> {
  const config = webConfig();
  if (!config) throw new Error(tx("No run configuration starts this API. Choose one in API Setup."));
  // A plain run of it is replaced: the IDE asks, unless it was told not to.
  if (debug ? !debugSession() : !apiRuns()) await launchApi(debug);
  const { address } = useApi.getState();
  const until = Date.now() + 120_000;
  let seen = false;
  while (Date.now() < until) {
    // oxlint-disable-next-line no-await-in-loop -- asks again until the server answers
    if (await answers(address ?? config.url)) return;
    const running = apiRuns();
    seen ||= running;
    if (seen && !running) throw new Error(tx("The API stopped while starting. Its output is in the Run tool window."));
    // oxlint-disable-next-line no-await-in-loop
    await wait(400);
  }
  throw new Error(tx("The API didn't answer within two minutes."));
}

/** Whether something accepts connections at `address`. */
export const answers = (address: string): Promise<boolean> => call(commands.httpAnswers(address)).catch(() => false);

export async function startAndSend(route: string): Promise<void> {
  useDrafts.setState((s) => ({ starting: { ...s.starting, [route]: true } }));
  try {
    await startApi();
    await sendDraft(route);
  } catch (e) {
    if (e instanceof NotStarted) return;
    notifications().notify({
      level: "error",
      title: tx("Cannot start the API"),
      body: e instanceof Error ? e.message : String(e),
      key: "api-start",
    });
  } finally {
    useDrafts.setState((s) => {
      const { [route]: _, ...starting } = s.starting;
      return { starting };
    });
  }
}

/** Sends to localhost whatever its certificate says; kept in the setup. */
export async function allowLocalCertificate(): Promise<void> {
  await saveSetup({ allowUntrustedLocalhost: true });
}

export interface FlowRun {
  from?: number;
  only?: number;
  prove?: boolean;
  text?: string;
  title?: string;
  env?: string;
  /** Where another copy of the API answers, over what the project's files say. */
  address?: string;
  agent?: string | null;
  /** Called right before step `at` is sent. */
  before?: { at: number; call: () => Promise<unknown> };
}

export function runFlow(path: string, options: FlowRun = {}): Promise<HttpRunResult> {
  const { flows, files, address } = useApi.getState();
  const file = [...flows, ...files].find((f) => f.path === path);
  const text = options.text ?? file?.text ?? "";
  return startRun(
    path,
    {
      path,
      text,
      from: options.from ?? null,
      only: options.only ?? null,
      prove: options.prove ?? false,
      profile: profileFor(path),
      title: options.title ?? file?.title ?? null,
      // The one chosen for the file, as its editor sends it.
      env: options.env ?? effectiveEnvironment(path),
      envDir: options.env ? null : effectiveEnvironmentSource(path),
      address: options.address ?? address,
      overrides: options.address ? [["host", options.address]] : [],
      holdAt: options.before?.at ?? null,
    },
    options.agent ?? null,
    options.before?.call,
  );
}

let stopAll = false;

/** Every flow, one after the other: they share the API's data. */
export async function runAllFlows(): Promise<void> {
  stopAll = false;
  for (const f of useApi.getState().flows) {
    if (stopAll) return;
    // oxlint-disable-next-line no-await-in-loop -- in order, so one flow's data can't disturb another's
    const result = await runFlow(f.path).catch(() => null);
    if (!result || (result.results[0] && troubleOf(result.results[0]))) return;
  }
}
export const stopAllFlows = () => void (stopAll = true);

// ---------------------------------------------------------------------------
// Run as everyone

export interface Cell {
  status: number | null;
  error: string | null;
  exchange: string | null;
}

export interface EveryoneGrid {
  title: string;
  routes: string[];
  profiles: string[];
  cells: Record<string, Cell>;
  running: boolean;
  totalMs: number;
}

export const cellKey = (route: string, profile: string) => `${route}\n${profile}`;
export const useEveryone = create<{ grids: Readonly<Record<string, EveryoneGrid>> }>(() => ({ grids: {} }));

const everyoneStops = new Set<string>();
export const stopEveryone = (title: string) => void everyoneStops.add(title);

/** Each endpoint as each profile and signed out. What a request needs is made by the default profile each time. */
export async function runAsEveryone(title: string, list: readonly EndpointEntry[]): Promise<void> {
  everyoneStops.delete(title);
  const { setup, address } = useApi.getState();
  const profiles = [...Object.keys(setup?.profiles ?? {}), SIGNED_OUT];
  const started = performance.now();
  const set = (change: (g: EveryoneGrid) => EveryoneGrid) =>
    useEveryone.setState((s) => ({ grids: { ...s.grids, [title]: change(s.grids[title]!) } }));
  useEveryone.setState((s) => ({
    grids: {
      ...s.grids,
      [title]: { title, routes: list.map(routeName), profiles, cells: {}, running: true, totalMs: 0 },
    },
  }));
  try {
    for (const entry of list) {
      const draft = draftOf(entry);
      const step = draft.asks.length || deletesListed(draft) ? null : stepOf(draft);
      for (const profile of profiles) {
        if (everyoneStops.has(title)) return;
        let cell: Cell = { status: null, error: step ? null : tx("A value it needs isn't known"), exchange: null };
        if (step) {
          // Its own checks expect one person's answer.
          const text = replaceStep(draft.text, draft.index, { ...step, as: null, checks: [], script: "" });
          // oxlint-disable-next-line no-await-in-loop -- one at a time: each starts from its own data
          const run = await startRun(`everyone:${title}`, {
            path: draft.path,
            text,
            only: draft.index,
            address,
            profile,
            title: step.title,
          }).catch(() => null);
          const last = run?.results.at(-1);
          const failed = run?.results.slice(0, -1).findIndex((r) => r.state === "failed") ?? -1;
          cell = {
            status: last?.status ?? null,
            error: failed >= 0 ? tx`${stepName(run!.run.steps[failed]!)} failed first` : (last?.error ?? null),
            exchange: last?.exchange ?? null,
          };
        }
        set((g) => ({
          ...g,
          cells: { ...g.cells, [cellKey(routeName(entry), profile)]: cell },
          totalMs: performance.now() - started,
        }));
      }
    }
  } finally {
    set((g) => ({ ...g, running: false, totalMs: performance.now() - started }));
  }
}

/** Where an answer isn't the accepted one. */
export function unexpected(
  grid: EveryoneGrid,
  expected: Record<string, Record<string, number>> | undefined,
): { route: string; profile: string; was: number; now: number }[] {
  return grid.routes.flatMap((route) =>
    grid.profiles.flatMap((profile) => {
      const was = expected?.[route]?.[profile];
      const now = grid.cells[cellKey(route, profile)]?.status;
      return was !== undefined && now != null && was !== now ? [{ route, profile, was, now }] : [];
    }),
  );
}

export async function acceptGrid(grid: EveryoneGrid): Promise<void> {
  const everyone = { ...useApi.getState().setup?.everyone };
  for (const route of grid.routes) {
    const own = { ...everyone[route] };
    for (const profile of grid.profiles) {
      const status = grid.cells[cellKey(route, profile)]?.status;
      if (status != null) own[profile] = status;
    }
    everyone[route] = own;
  }
  await saveSetup({ everyone });
}

/**
 * The flow that runs after every change to keep the accepted answers: one step per endpoint and
 * profile. What a request needs is made again before each one that changes it, so a profile that
 * may delete a record doesn't take it from the next.
 */
export function everyoneFlow(grid: EveryoneGrid): string {
  const endpoints = entries();
  const { openapi } = useApi.getState();
  const steps: FlowStep[] = [];
  const freeId = (id: string) => {
    let free = id;
    for (let n = 2; steps.some((s) => s.id === free); n++) free = `${id}${n}`;
    return free;
  };
  for (const route of grid.routes) {
    const entry = endpoints.find((e) => routeName(e) === route);
    if (!entry) continue;
    const { text, index } = bundle(
      "",
      entry,
      endpoints,
      openapi,
      useApi.getState().flows.map((f) => f.flow),
    );
    const made = parseFlow(text).steps;
    const step = made[index]!;
    const first = made.filter((s) => s !== step);
    /** The IDs of `first` as they were written last. */
    let ids = new Map<string, string>();
    const renamed = (s: FlowStep) => s.needs.map((n) => ids.get(n) ?? n);
    const writeFirst = () => {
      ids = new Map();
      for (const s of first) {
        const id = freeId(s.id ?? "first");
        steps.push({ ...s, id, needs: renamed(s), checks: [] });
        if (s.id) ids.set(s.id, id);
      }
    };
    let written = false;
    for (const profile of grid.profiles) {
      const status = grid.cells[cellKey(route, profile)]?.status;
      if (status == null) continue;
      if (!written || entry.method !== "GET") writeFirst();
      written = true;
      const title = `${step.title} as ${profile === SIGNED_OUT ? "signed out" : profile}`;
      steps.push({
        ...step,
        title,
        id: freeId(`${step.id}As${profile.replace(/[^\w]+/g, "")}`),
        needs: renamed(step),
        as: profile,
        passes: [],
        checks: [{ subject: "status", op: "is", value: String(status) }],
      });
    }
  }
  return `# @flow ${grid.title}\n\n${steps.map((s) => stepText(s)).join("\n\n")}\n`;
}
const stepText = (s: FlowStep) => replaceStep("### x\nGET /\n", 0, s).trim();
