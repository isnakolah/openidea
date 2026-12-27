/**
 * The window's copy of the project's Azure: the account, `.openidea/azure.toml`, what was read and
 * when, and the page of the Azure view that shows. The overview is read again every
 * `refreshSeconds` while somebody looks at it (the view, the band), unless the person paused it;
 * alerts, access and approvals are read every two minutes, for what waits.
 */
import { useEffect } from "react";
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import {
  isCancelled,
  isErrorKind,
  isTauri,
  nextRequestId,
  onIdeEvent,
  type AdoApproval,
  type AzAlerts,
  type AzEnvOverview,
  type AzFiredAlert,
  type AzOverview,
  type AzPim,
  type AzStatus,
  type AzureConfig,
  type RequestId,
} from "@/platform/ipc";
import { isolateListeners } from "@/platform/isolateListeners";
import { useProject } from "@/platform/project";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { ado, azure, cancelRead, readError } from "./api";
import { appState, healthState } from "./parts/Mark";

// Routes

export type AzureTab = "system" | "environments" | "pipelines" | "alerts" | "access" | "cost" | "settings";

/** The tabs of the row, in order; Settings is the gear beside them. */
export const AZURE_TABS: readonly Exclude<AzureTab, "settings">[] = [
  "system",
  "environments",
  "pipelines",
  "alerts",
  "access",
  "cost",
];

export type AzurePage = "app" | "config" | "bus" | "postgres" | "registry" | "redis" | "storage";

export interface TabRoute {
  tab: AzureTab;
}

/** A resource of an environment; without `name` the page shows the environment's own. */
export interface ResourceRoute {
  page: AzurePage;
  env: string;
  name?: string;
}

export interface TraceRoute {
  page: "trace";
  env: string;
  operationId: string;
}

/** An incident of the project by its id; `""` lists them. */
export interface IncidentRoute {
  page: "incident";
  id: string;
}

/** The person's machine beside an environment, with a request of it to replay here. */
export interface LocalRoute {
  page: "local";
  env: string;
  operationId?: string;
}

export type AzureRoute = TabRoute | ResourceRoute | TraceRoute | IncidentRoute | LocalRoute;

const TAB_TITLES: Readonly<Record<AzureTab, string>> = {
  system: "System",
  environments: "Environments",
  pipelines: "Pipelines",
  alerts: "Alerts",
  access: "Access",
  cost: "Cost",
  settings: "Azure Settings",
};

/** The name of a tab, translated. */
export const tabTitle = (tab: AzureTab): string => tx(TAB_TITLES[tab]);

const sameRoute = (a: AzureRoute, b: AzureRoute) => JSON.stringify(a) === JSON.stringify(b);

/** The tab that stays marked over `route`: its own, or the one the person came from. */
export function tabOfRoute(route: AzureRoute, trail: readonly AzureRoute[]): AzureTab {
  if ("tab" in route) return route.tab;
  for (let i = trail.length - 1; i >= 0; i--) {
    const at = trail[i]!;
    if ("tab" in at) return at.tab;
  }
  return "system";
}

// State

/** A value read from the host. The last good one stays while it is read again, or when that failed. */
export interface Reading<T> {
  value: T | null;
  /** Why the last reading failed; `null` after a good one. */
  error: string | null;
  /** When `value` was read, in ms. */
  at: number | null;
  busy: boolean;
}

const unread = <T>(): Reading<T> => ({ value: null, error: null, at: null, busy: false });

interface AzureState {
  /** `undefined` until it was read. */
  status: AzStatus | undefined;
  /** `undefined` until it was read; `null` when the project has no `.openidea/azure.toml`. */
  config: AzureConfig | null | undefined;
  /** Why the account or the config could not be read. */
  problem: string | null;
  overview: Reading<AzOverview>;
  alerts: Reading<AzAlerts>;
  pim: Reading<AzPim>;
  /** Of the workflow's Azure DevOps project; stays unread without one. */
  approvals: Reading<AdoApproval[]>;
  paused: boolean;
  /** When Pause was pressed: the view's clock stands there. */
  pausedAt: number | null;
  route: AzureRoute;
  /** The routes gone through to reach `route` from a tab, for Back. */
  trail: readonly AzureRoute[];
  /** The environment picked; `null` for the first of the config. */
  env: string | null;
  /** Who looks at the overview now: `view`, `band`… It is read only while somebody does. */
  wanted: readonly string[];
}

const FRESH: Omit<AzureState, "wanted" | "paused" | "pausedAt"> = {
  status: undefined,
  config: undefined,
  problem: null,
  overview: unread(),
  alerts: unread(),
  pim: unread(),
  approvals: unread(),
  route: { tab: "system" },
  trail: [],
  env: null,
};

export const useAzure = isolateListeners(
  "Azure",
  create<AzureState>(() => ({ ...FRESH, wanted: [], paused: false, pausedAt: null })),
);

const get = useAzure.getState;
const set = useAzure.setState;

// Navigation

/** Shows `route` in the Azure view; a tab starts a new trail. */
export function go(route: AzureRoute): void {
  const { route: now, trail } = get();
  if (sameRoute(route, now)) return;
  set({ route, trail: "tab" in route ? [] : [...trail, now].slice(-20) });
}

/** Back along the trail; at its start, the tab that is marked. */
export function back(): void {
  const { route, trail } = get();
  const before = trail.at(-1);
  if (before) set({ route: before, trail: trail.slice(0, -1) });
  else if (!("tab" in route)) set({ route: { tab: tabOfRoute(route, trail) } });
}

export const pickEnv = (env: string): void => set({ env });

export function setPaused(paused: boolean): void {
  if (paused === get().paused) return;
  set({ paused, pausedAt: paused ? Date.now() : null });
}

export const togglePause = (): void => setPaused(!get().paused);

// Selectors

/** What the Azure view can show: why not yet, or that it is ready. */
export type AzurePhase = "reading" | "problem" | "missing" | "signedOut" | "firstRun" | "ready";

export function phaseOf(s: Pick<AzureState, "status" | "config" | "problem">): AzurePhase {
  if (s.config === undefined || s.status === undefined) return s.problem ? "problem" : "reading";
  if (s.status.kind === "missing") return "missing";
  if (s.status.kind === "notSignedIn") return "signedOut";
  return s.config === null ? "firstRun" : "ready";
}

/** The environment shown: the one picked while the config still has it, else its first. */
export function currentEnv(s: Pick<AzureState, "env" | "config">): string | null {
  const names = s.config?.environments.map((e) => e.name) ?? [];
  return s.env !== null && names.includes(s.env) ? s.env : (names[0] ?? null);
}

export const useCurrentEnv = (): string | null => useAzure(currentEnv);

export const envOverview = (s: Pick<AzureState, "overview">, name: string): AzEnvOverview | undefined =>
  s.overview.value?.environments.find((e) => e.name === name);

/** "Nonprod": its label, or its name with a capital. */
export const envLabel = (env: { name: string; label?: string | null }): string =>
  env.label || env.name.charAt(0).toUpperCase() + env.name.slice(1);

/** Alerts that fire now and nobody closed. */
export const firing = (alerts: AzAlerts | null | undefined): AzFiredAlert[] =>
  (alerts?.fired ?? []).filter((a) => a.condition.toLowerCase() === "fired" && a.state.toLowerCase() !== "closed");

/** Approvals nobody gave or refused yet. */
export const waitingApprovals = (approvals: readonly AdoApproval[] | null | undefined): AdoApproval[] =>
  (approvals ?? []).filter((a) => a.status.toLowerCase() === "pending");

/** What fails or waits, for the dot of the view's tab; `null` when nothing does. */
export function azureNews(
  s: Pick<AzureState, "config" | "status" | "overview" | "alerts" | "approvals">,
): string | null {
  if (!s.config || s.status?.kind !== "signedIn") return null;
  const said: string[] = [];
  for (const env of s.overview.value?.environments ?? []) {
    const label = envLabel(env);
    const count = env.apps.filter((a) => appState(a) === "failing").length;
    if (count === 1) said.push(tx`${label}: one app failing`);
    else if (count > 1) said.push(tx`${label}: ${count} apps failing`);
    else if (healthState(env.health) === "failing") said.push(tx`${label}: requests failing`);
  }
  const fires = firing(s.alerts.value).length;
  if (fires === 1) said.push(tx("One alert fires"));
  else if (fires > 1) said.push(tx`${fires} alerts fire`);
  const waits = waitingApprovals(s.approvals.value).length;
  if (waits === 1) said.push(tx("One approval waits for you"));
  else if (waits > 1) said.push(tx`${waits} approvals wait for you`);
  return said.length ? said.join(" · ") : null;
}

// Reading

const WAITS_MS = 120_000;
const STATUS_MS = 30_000;
const CONFIG_FILE = "/.openidea/azure.toml";

/** Answers for an older project are dropped. */
let generation = 0;
let overviewRequest: RequestId | null = null;
let lastOverviewTry = 0;
let lastWaitsTry = 0;
let statusReading: Promise<void> | null = null;
const timers: {
  overview?: ReturnType<typeof setTimeout>;
  waits?: ReturnType<typeof setTimeout>;
  status?: ReturnType<typeof setTimeout>;
} = {};

const canRead = (s: AzureState) => isTauri() && !!s.config && s.status?.kind === "signedIn";
const hidden = () => typeof document !== "undefined" && document.hidden;
const refreshMs = (s: AzureState) => Math.max(10, s.config?.refreshSeconds ?? 30) * 1000;

/** One reading of the account at a time: `az` is slow to start. */
function readStatus(gen: number): Promise<void> {
  if (statusReading) return statusReading;
  const reading = (async () => {
    try {
      const status = await azure.status();
      if (gen === generation) set({ status, problem: null });
    } catch (e) {
      if (gen === generation) set({ problem: readError(e) });
    }
  })();
  statusReading = reading;
  void reading.finally(() => {
    if (statusReading === reading) statusReading = null;
  });
  return reading;
}

/** Reads the account again: after `az login`, or when a read was refused. */
export const refreshStatus = (): Promise<void> => readStatus(generation);

async function readConfig(gen: number): Promise<void> {
  try {
    const config = await azure.config();
    if (gen === generation) set({ config, problem: null });
  } catch (e) {
    if (gen === generation) set({ problem: readError(e) });
  }
}

/** Reads the config and, where it is needed, the account. Without a config nobody calls `az` until the view is looked at. */
export async function refreshAzure(): Promise<void> {
  if (!isTauri() || !useProject.getState().project) return;
  const gen = generation;
  await readConfig(gen);
  if (gen === generation && (get().config || get().wanted.length > 0)) await readStatus(gen);
}

export async function refreshOverview(): Promise<void> {
  if (!canRead(get()) || overviewRequest !== null) return;
  const gen = generation;
  const id = nextRequestId();
  overviewRequest = id;
  lastOverviewTry = Date.now();
  set((s) => ({ overview: { ...s.overview, busy: true } }));
  try {
    const value = await azure.overview(id);
    if (gen === generation) set({ overview: { value, error: null, at: Date.now(), busy: false } });
  } catch (e) {
    if (gen === generation) {
      set((s) => ({
        overview: { ...s.overview, error: isCancelled(e) ? s.overview.error : readError(e), busy: false },
      }));
      // Signed out meanwhile, or the token is gone: the view says so.
      if (isErrorKind(e, "permissionDenied")) void refreshStatus();
    }
  } finally {
    if (overviewRequest === id) overviewRequest = null;
    planOverview();
  }
}

/** Reads one of the slow readings into its place, keeping the last good value while it does. */
async function readInto<T>(
  slot: () => Reading<T>,
  put: (reading: Reading<T>) => void,
  read: () => Promise<T>,
  gen: number,
): Promise<void> {
  put({ ...slot(), busy: true });
  try {
    const value = await read();
    if (gen === generation) put({ value, error: null, at: Date.now(), busy: false });
  } catch (e) {
    if (gen === generation) put({ ...slot(), error: readError(e), busy: false });
  }
}

/** Alerts, eligible and active roles, and pipeline approvals: what can wait for the person. */
export async function refreshWaits(): Promise<void> {
  if (!canRead(get())) return;
  const gen = generation;
  lastWaitsTry = Date.now();
  const devops = useProjectWorkflow.getState().workflow?.azureDevops;
  await Promise.all([
    readInto(
      () => get().alerts,
      (alerts) => set({ alerts }),
      azure.alerts,
      gen,
    ),
    readInto(
      () => get().pim,
      (pim) => set({ pim }),
      azure.pim,
      gen,
    ),
    devops
      ? readInto(
          () => get().approvals,
          (approvals) => set({ approvals }),
          () => ado.approvals(devops.org, devops.project),
          gen,
        )
      : Promise.resolve(),
  ]);
  if (gen === generation) planWaits();
}

/** Reads everything that is shown again, now. */
export function refreshAll(): void {
  void refreshOverview();
  void refreshWaits();
}

export async function saveAzureConfig(config: AzureConfig): Promise<void> {
  await azure.saveConfig(config);
  set({ config });
  await readStatus(generation);
}

function planOverview() {
  clearTimeout(timers.overview);
  const s = get();
  if (!canRead(s) || !s.wanted.length || s.paused || hidden() || overviewRequest !== null) return;
  const wait = Math.max(0, refreshMs(s) - (Date.now() - lastOverviewTry));
  timers.overview = setTimeout(() => void refreshOverview(), wait);
}

function planWaits() {
  clearTimeout(timers.waits);
  if (!canRead(get()) || hidden()) return;
  const wait = Math.max(0, WAITS_MS - (Date.now() - lastWaitsTry));
  timers.waits = setTimeout(() => void refreshWaits(), wait);
}

/** While somebody looks at a view that says to sign in or to install `az`, it notices when that was done. */
function planStatus() {
  clearTimeout(timers.status);
  const s = get();
  const outside = s.status?.kind === "missing" || s.status?.kind === "notSignedIn";
  if (!isTauri() || !s.wanted.length || !outside || hidden()) return;
  timers.status = setTimeout(() => void refreshStatus(), STATUS_MS);
}

function plan() {
  planOverview();
  planWaits();
  planStatus();
}

/** Somebody looks at the overview until the returned function is called. */
export function wantOverview(who: string): () => void {
  set((s) => ({ wanted: [...s.wanted, who] }));
  const s = get();
  if (isTauri() && s.status === undefined && s.config !== undefined) void readStatus(generation);
  return () =>
    set((s) => {
      const at = s.wanted.indexOf(who);
      return at < 0 ? s : { wanted: [...s.wanted.slice(0, at), ...s.wanted.slice(at + 1)] };
    });
}

/** `wantOverview` for as long as the component is mounted and `on`. */
export function useWantOverview(who: string, on = true): void {
  useEffect(() => (on ? wantOverview(who) : undefined), [who, on]);
}

function reset() {
  generation++;
  if (overviewRequest !== null) cancelRead(overviewRequest);
  overviewRequest = null;
  statusReading = null;
  lastOverviewTry = 0;
  lastWaitsTry = 0;
  clearTimeout(timers.overview);
  clearTimeout(timers.waits);
  clearTimeout(timers.status);
  set(FRESH);
}

export function startAzureStore(): () => void {
  if (!isTauri()) return () => {};
  void refreshAzure();
  const offProject = useProject.subscribe((s, before) => {
    if (s.project?.root === before.project?.root) return;
    reset();
    void refreshAzure();
  });
  const offSelf = useAzure.subscribe((s, before) => {
    // Another config has other environments: they are read at once.
    if (s.config !== before.config) lastOverviewTry = lastWaitsTry = 0;
    if (
      s.status !== before.status ||
      s.config !== before.config ||
      s.paused !== before.paused ||
      s.wanted !== before.wanted
    )
      plan();
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const offFiles = onIdeEvent("fsChanged", (e) => {
    if (![...e.created, ...e.modified, ...e.removed].some((p) => p.replace(/\\/g, "/").endsWith(CONFIG_FILE))) return;
    clearTimeout(timer);
    timer = setTimeout(() => void refreshAzure(), 100);
  });
  const onVisibility = () => plan();
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    offProject();
    offSelf();
    offFiles();
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisibility);
    reset();
  };
}
