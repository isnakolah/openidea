/**
 * The project's incidents, as `.openidea/incidents/` keeps them: read when the project opens and
 * again when a file there changes. A change is shown at once and written through the host; if the
 * write fails, what is shown goes back to the file. While an incident is open, each of its holds is
 * a wait on the board.
 */
import { create } from "zustand";
import { tx as txNow, useI18n } from "@/platform/i18n";
import { isTauri, onIdeEvent, type Incident } from "@/platform/ipc";
import { isolateListeners } from "@/platform/isolateListeners";
import { useProject } from "@/platform/project";
import { provideWaits, type Wait } from "../../board/waits";
import { readError } from "../api";
import { openAzure } from "../open";
import { envLabel, useAzure } from "../store";
import { incidents as api } from "./api";
import { activeHolds } from "./model";

interface IncidentsState {
  /** The project they were read for. */
  root: string | null;
  /** The newest first. */
  list: readonly Incident[];
  /** How many there are on disk. */
  total: number;
  read: boolean;
  error: string | null;
}

export const useIncidents = isolateListeners(
  "Incidents",
  create<IncidentsState>(() => ({ root: null, list: [], total: 0, read: false, error: null })),
);

const get = useIncidents.getState;
const set = useIncidents.setState;
const rootNow = () => useProject.getState().project?.root ?? null;

/** The open incident shown first: the newest one not resolved. */
export const openIncident = (s: Pick<IncidentsState, "list">): Incident | null =>
  s.list.find((i) => !i.resolvedAt) ?? null;

export const incidentById = (s: Pick<IncidentsState, "list">, id: string): Incident | undefined =>
  s.list.find((i) => i.id === id);

const byStart = (a: Incident, b: Incident) => b.startedAt.localeCompare(a.startedAt) || b.id.localeCompare(a.id);

/** Puts `incident` into the list in place of its older copy. */
function put(incident: Incident) {
  set((s) => {
    const others = s.list.filter((i) => i.id !== incident.id);
    const added = others.length === s.list.length ? 1 : 0;
    return { list: [...others, incident].sort(byStart), total: s.total + added };
  });
}

let reading: Promise<void> | null = null;

/** Reads the project's incidents again. */
export function readIncidents(): Promise<void> {
  if (!isTauri()) return Promise.resolve();
  if (reading) return reading;
  const root = rootNow();
  const run = (async () => {
    if (!root) {
      set({ root: null, list: [], total: 0, read: false, error: null });
      return;
    }
    try {
      const found = await api.list();
      if (rootNow() === root) set({ root, list: found.incidents, total: found.total, read: true, error: null });
    } catch (e) {
      if (rootNow() === root) set({ root, read: true, error: readError(e) });
    }
  })();
  reading = run;
  void run.finally(() => {
    if (reading === run) reading = null;
  });
  return run;
}

/** Writes queued one after another, so that a later change never lands before an earlier one. */
let writing: Promise<unknown> = Promise.resolve();

/**
 * Changes an incident: shown at once, then written. Rejects when it could not be written; the
 * incident is then shown as its file has it.
 */
export function changeIncident(id: string, change: (incident: Incident) => Incident): Promise<Incident> {
  const before = incidentById(get(), id);
  if (!before) return Promise.reject(new Error(txNow`No incident ${id}`));
  const next = change(before);
  put(next);
  const write = writing.then(async () => {
    try {
      const saved = await api.update(incidentById(get(), id) ?? next);
      put(saved);
      return saved;
    } catch (e) {
      set({ error: readError(e) });
      void readIncidents();
      throw e;
    }
  });
  writing = write.catch(() => undefined);
  return write;
}

/** Starts an incident from `seed`, puts it into the list and returns it. */
export async function createIncident(seed: Parameters<typeof api.start>[0]): Promise<Incident> {
  const incident = await api.start(seed);
  if (rootNow() === get().root || get().root === null) put(incident);
  return incident;
}

// Holds on the board

type Tx = typeof txNow;

/** Each hold of an open incident, as a wait over the Lead's message box. */
export function holdWaits(list: readonly Incident[], label: (env: string) => string, tx: Tx = txNow): Wait[] {
  return activeHolds(list).map(({ incident, hold }): Wait => {
    const key = `incident:hold:${incident.id}:${hold.id}`;
    const what = hold.what;
    const where = label(incident.env);
    const question = tx`Held while the incident in ${where} is open: ${what}`;
    const tip = tx("Opens the incident in the Azure view");
    return {
      key,
      task: null,
      ref: null,
      title: incident.title,
      question,
      why: tx("Release it on the incident's page when it may go on."),
      blocking: false,
      decision: null,
      need: {
        key,
        kind: "question",
        text: question,
        sub: tx("Not blocking"),
        blocking: false,
        tip,
        popup: false,
        run: () => void openAzure({ page: "incident", id: incident.id }),
      },
    };
  });
}

const envLabelNow = (env: string): string => {
  const found = useAzure.getState().config?.environments.find((e) => e.name === env);
  return found ? envLabel(found) : env;
};

let stop: (() => void) | null = null;

/** Keeps the incidents read for the window's project, and their holds on the board. */
export function startIncidents(): () => void {
  if (stop) return stop;
  if (!isTauri()) return () => {};
  void readIncidents();
  let said = "";
  const offer = () => {
    const waits = holdWaits(get().list, envLabelNow);
    const now = waits.map((w) => `${w.key}\u0000${w.question}`).join("\u0001");
    if (now === said) return;
    said = now;
    provideWaits("incident", waits);
  };
  offer();
  const offList = useIncidents.subscribe(offer);
  const offLocale = useI18n.subscribe(offer);
  const offProject = useProject.subscribe((s, before) => {
    if (s.project?.root === before.project?.root) return;
    set({ root: null, list: [], total: 0, read: false, error: null });
    void readIncidents();
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const offFiles = onIdeEvent("fsChanged", (e) => {
    const touched = [...e.created, ...e.modified, ...e.removed].some((p) =>
      /\/\.openidea\/incidents\/[^/]+\.json$/.test(p.replace(/\\/g, "/")),
    );
    if (!touched) return;
    clearTimeout(timer);
    timer = setTimeout(() => void readIncidents(), 300);
  });
  const dispose = () => {
    offList();
    offLocale();
    offProject();
    offFiles();
    clearTimeout(timer);
    provideWaits("incident", []);
    stop = null;
  };
  stop = dispose;
  return dispose;
}

/** Starts keeping the incidents if nothing did yet: the Azure view calls it as it shows. */
export const ensureIncidents = (): void => void startIncidents();
