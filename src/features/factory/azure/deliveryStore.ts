/**
 * Where each merged change runs, by pull request, read only for what is on screen: a card's Azure
 * chip, the live band and the Delivery tab each want theirs while they show. The runs on main are
 * read once for all of them, a finished run's timeline once, a running one's again after a while.
 */
import { useEffect } from "react";
import { create } from "zustand";
import { isTauri, type AdoRun, type AdoTimelineRecord, type AzureEnvironment } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { ado, readError } from "./api";
import { deliveryOf, matchRuns, type Delivery, type MergedPr } from "./delivery";
import { useAzure } from "./store";

export interface DeliveryRead {
  /** The last good reading; it stays while it is read again. */
  delivery: Delivery | null;
  error: string | null;
  busy: boolean;
  /** When `delivery` was worked out, in ms. */
  at: number | null;
}

export const useDeliveries = create<{ byPr: Readonly<Record<number, DeliveryRead>> }>(() => ({ byPr: {} }));

/** How many runs of main are looked through for the change. */
const RUNS = 50;
/** The runs of main are read again after this. */
const RUNS_MS = 60_000;
/** A running run's timeline is read again after this. */
const LIVE_MS = 30_000;
/** What is on screen is read again this often. */
const POLL_MS = 60_000;

interface Source {
  org: string;
  project: string;
}

/** Azure DevOps of the workflow and the environments of `.openidea/azure.toml`: without both there is nothing to read. */
export function deliverySource(): (Source & { envs: AzureEnvironment[] }) | null {
  const devops = useProjectWorkflow.getState().workflow?.azureDevops;
  const envs = useAzure.getState().config?.environments;
  if (!devops || !envs?.length) return null;
  return { org: devops.org, project: devops.project, envs };
}

/** Both are set up: cards can say where their change runs. */
export const deliveryReady = (): boolean => deliverySource() !== null;

export function useDeliveryReady(): boolean {
  const envs = useAzure((s) => (s.config?.environments.length ?? 0) > 0);
  const devops = useProjectWorkflow((s) => !!s.workflow?.azureDevops);
  return envs && devops;
}

// What was read, for every pull request at once

/** Answers for an older project, or another config, are dropped. */
let generation = 0;
let runs: { value: AdoRun[]; at: number } | null = null;
let runsReading: Promise<AdoRun[]> | null = null;
const timelines = new Map<number, { records: AdoTimelineRecord[]; at: number; final: boolean }>();
const timelineReading = new Map<number, Promise<AdoTimelineRecord[] | null>>();
/** The runs each pull request started, to work it out again when the approvals change. */
const matched = new Map<number, AdoRun[]>();
/** What is on screen, by pull request, with how many want it. */
const wanted = new Map<number, { pr: MergedPr; count: number }>();
const reading = new Set<number>();
let timer: ReturnType<typeof setTimeout> | undefined;

function readRuns(src: Source, gen: number): Promise<AdoRun[]> {
  if (runs && Date.now() - runs.at < RUNS_MS) return Promise.resolve(runs.value);
  runsReading ??= ado
    .runs(src.org, src.project, RUNS, "main")
    .then((value) => {
      if (gen === generation) runs = { value, at: Date.now() };
      return value;
    })
    .finally(() => {
      runsReading = null;
    });
  return runsReading;
}

/** `null` when it could not be read: the run stays without stages. */
function readTimeline(src: Source, run: AdoRun, gen: number): Promise<AdoTimelineRecord[] | null> {
  const kept = timelines.get(run.id);
  if (kept && (kept.final || Date.now() - kept.at < LIVE_MS)) return Promise.resolve(kept.records);
  let read = timelineReading.get(run.id);
  if (!read) {
    // A run that had ended when its timeline was read does not change any more.
    const final = run.status === "completed";
    read = ado
      .runTimeline(src.org, src.project, run.id)
      .then((records) => {
        if (gen === generation) timelines.set(run.id, { records, at: Date.now(), final });
        return records;
      })
      .catch(() => kept?.records ?? null)
      .finally(() => timelineReading.delete(run.id));
    timelineReading.set(run.id, read);
  }
  return read;
}

const put = (id: number, change: Partial<DeliveryRead>) =>
  useDeliveries.setState((s) => {
    const was = s.byPr[id] ?? { delivery: null, error: null, busy: false, at: null };
    return { byPr: { ...s.byPr, [id]: { ...was, ...change } } };
  });

function workOut(id: number, found: readonly AdoRun[], gen: number) {
  const src = deliverySource();
  if (!src || gen !== generation) return;
  const known = new Map<number, AdoTimelineRecord[]>();
  for (const run of found) {
    const kept = timelines.get(run.id);
    if (kept) known.set(run.id, kept.records);
  }
  const delivery = deliveryOf({
    pr: id,
    runs: found,
    timelines: known,
    environments: src.envs,
    approvals: useAzure.getState().approvals.value,
  });
  put(id, { delivery, error: null, busy: false, at: Date.now() });
}

async function readDelivery(pr: MergedPr): Promise<void> {
  const src = deliverySource();
  if (!src || !isTauri() || reading.has(pr.id)) return;
  const gen = generation;
  reading.add(pr.id);
  put(pr.id, { busy: true });
  try {
    const found = matchRuns(await readRuns(src, gen), pr);
    await Promise.all(found.map((run) => readTimeline(src, run, gen)));
    if (gen !== generation) return;
    matched.set(pr.id, found);
    workOut(pr.id, found, gen);
  } catch (e) {
    if (gen === generation) put(pr.id, { error: readError(e), busy: false });
  } finally {
    reading.delete(pr.id);
  }
}

const hidden = () => typeof document !== "undefined" && document.hidden;

/** Reads what is on screen and was not read lately, then again in a while; nothing while the window is hidden. */
function readWanted(all: boolean) {
  clearTimeout(timer);
  timer = undefined;
  if (!deliverySource() || !wanted.size) return;
  if (!hidden()) {
    const { byPr } = useDeliveries.getState();
    for (const { pr } of wanted.values()) {
      const at = byPr[pr.id]?.at ?? null;
      if (all || at === null || Date.now() - at >= POLL_MS - 5_000) void readDelivery(pr);
    }
  }
  timer = setTimeout(() => readWanted(false), POLL_MS);
}

/** Many cards come at once: they are read together, after they are drawn. */
function soon() {
  clearTimeout(timer);
  timer = setTimeout(() => readWanted(false), 0);
}

/** Somebody shows where `pr`'s change runs until the returned function is called. */
export function wantDelivery(pr: MergedPr): () => void {
  const was = wanted.get(pr.id);
  wanted.set(pr.id, { pr, count: (was?.count ?? 0) + 1 });
  if (!was) soon();
  return () => {
    const now = wanted.get(pr.id);
    if (!now) return;
    if (now.count > 1) wanted.set(pr.id, { ...now, count: now.count - 1 });
    else wanted.delete(pr.id);
  };
}

/** Reads it once, if it was never read; for what cannot hold on to it, such as a tab's count. */
export function touchDelivery(pr: MergedPr): void {
  if (useDeliveries.getState().byPr[pr.id] || reading.has(pr.id)) return;
  setTimeout(() => void readDelivery(pr), 0);
}

/** Reads every change on screen again now. */
export const refreshDeliveries = (): void => readWanted(true);

/** Where `pr`'s change runs, read while the component shows it; `null` for no pull request. */
export function useDelivery(pr: MergedPr | null): DeliveryRead | null {
  const id = pr?.id ?? null;
  const commit = pr?.mergeCommit ?? null;
  useEffect(() => (id === null ? undefined : wantDelivery({ id, mergeCommit: commit })), [id, commit]);
  return useDeliveries((s) => (id === null ? null : (s.byPr[id] ?? null)));
}

function reset() {
  generation++;
  runs = null;
  runsReading = null;
  timelines.clear();
  timelineReading.clear();
  matched.clear();
  reading.clear();
  useDeliveries.setState({ byPr: {} });
}

/** Keeps the readings to the project, its config and its Azure DevOps; works them out again when approvals change. */
export function startDelivery(): () => void {
  const offProject = useProject.subscribe((s, before) => {
    if (s.project?.root !== before.project?.root) reset();
  });
  const offAzure = useAzure.subscribe((s, before) => {
    if (s.config !== before.config) {
      reset();
      soon();
    } else if (s.approvals.value !== before.approvals.value)
      for (const [id, found] of matched) workOut(id, found, generation);
  });
  const offWorkflow = useProjectWorkflow.subscribe((s, before) => {
    const a = s.workflow?.azureDevops;
    const b = before.workflow?.azureDevops;
    if (a?.org === b?.org && a?.project === b?.project) return;
    reset();
    soon();
  });
  const onVisibility = () => {
    if (!hidden()) readWanted(false);
  };
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    offProject();
    offAzure();
    offWorkflow();
    document.removeEventListener("visibilitychange", onVisibility);
    clearTimeout(timer);
    wanted.clear();
    reset();
  };
}
