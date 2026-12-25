/** The window's copy of the project's factory. */
import { create } from "zustand";
import { txTemplate } from "@/platform/i18n";
import {
  onIdeEvent,
  type FactoryAction,
  type FactoryReceipt,
  type FactorySnapshot,
  type TaskDetail,
} from "@/platform/ipc";
import { isolateListeners } from "@/platform/isolateListeners";
import { useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import { notifications } from "@/workbench/contributions";
import { factoryClient } from "./client";
import { worded } from "./shared/hostWords";
import { plainNames } from "./shared/names";

interface FactoryState {
  /** `undefined` until it was read; `null` when the project has no factory. */
  factory: FactorySnapshot | null | undefined;
  /** Opened tasks by id. */
  details: ReadonlyMap<number, TaskDetail>;
  /** The card selected on the board. */
  selected: number | null;
  /** The task whose place this window shows; `null` on the board. */
  openTask: number | null;
  /** Unsent text by place: `design:<comment>`, a note of setup. */
  drafts: Readonly<Record<string, string>>;
  /** The revision last seen before the connection was lost; `null` once that was said. */
  lostAt: number | null;
  /** Why the last reading failed. */
  unread: string | null;
}

export const useFactory = isolateListeners(
  "the factory",
  create<FactoryState>(() => ({
    factory: undefined,
    details: new Map(),
    selected: null,
    openTask: null,
    drafts: {},
    lostAt: null,
    unread: null,
  })),
);

export const setDraft = (place: string, text: string) =>
  useFactory.setState((s) => ({ drafts: { ...s.drafts, [place]: text } }));

/** For words that start from something else than nothing: `""` is what somebody emptied. */
export const dropDraft = (place: string) =>
  useFactory.setState(({ drafts: { [place]: _, ...drafts } }) => ({ drafts }));

/** The project of the copy shown last: a task's own worktree is the same project. */
let project: string | null = null;

const elsewhere = { details: new Map(), selected: null, openTask: null, lostAt: null };

let reading: Promise<void> | null = null;
let after: Promise<void> | null = null;

/** Reads the factory again. A call during a read gets the one read that follows it. */
export function refreshFactory(): Promise<void> {
  if (reading) return (after ??= reading.then(() => ((after = null), refreshFactory())));
  reading = read().finally(() => (reading = null));
  return reading;
}

async function read(): Promise<void> {
  const root = useProject.getState().project?.root;
  const moved = () => useProject.getState().project?.root !== root;
  try {
    const factory = await factoryClient().snapshot();
    if (moved()) return;
    const same = project === null || project === (factory?.projectId ?? null);
    project = factory?.projectId ?? null;
    useFactory.setState({ ...(same ? {} : elsewhere), factory, unread: null });
  } catch (e) {
    if (moved()) return;
    // The last copy stays; its `host.asOfMs` says how old it is. Without one it is not known
    // whether the project has a factory.
    useFactory.setState({ unread: e instanceof Error ? e.message : String(e) });
    if (useRemote.getState().lost) markLost();
  }
}

/** The factory's computer is out of reach: what is shown is this window's copy, for reading. */
function markLost() {
  const { factory, lostAt } = useFactory.getState();
  if (!factory?.host.connected) return;
  useFactory.setState({
    factory: { ...factory, host: { ...factory.host, connected: false } },
    lostAt: lostAt ?? factory.revision,
  });
}

const asked = new Map<number, number>();

export async function loadTask(id: number): Promise<TaskDetail> {
  const turn = (asked.get(id) ?? 0) + 1;
  asked.set(id, turn);
  const detail = await factoryClient().task(id);
  // An answer that was overtaken shows an older task.
  if (asked.get(id) === turn) useFactory.setState((s) => ({ details: new Map(s.details).set(id, detail) }));
  return detail;
}

const reloadTasks = (ids: Iterable<number>) => {
  const { details } = useFactory.getState();
  for (const id of ids) if (details.has(id)) loadTask(id).catch(() => undefined);
};

/** How long making a workspace again may take before it is said that it didn't work. */
const RECREATED_MS = 120_000;

async function untilThere(task: number, until: number): Promise<boolean> {
  const { workspace } = await loadTask(task);
  if (workspace.state === "ready") return true;
  if (Date.now() > until) {
    refused("The workspace is not there yet", workspace.note ?? "It is still being made. Look again in a while.");
    return false;
  }
  await new Promise((done) => setTimeout(done, 500));
  return untilThere(task, until);
}

/** Makes a task's workspace again and waits until it is there. */
export const recreateWorkspace = async (task: number): Promise<boolean> =>
  (await act({ type: "recreateWorkspace", task })) !== null && untilThere(task, Date.now() + RECREATED_MS);

/** Says that something the person asked for did not happen, and why. */
export function refused(title: string, e: unknown) {
  const why = e instanceof Error ? e.message : String(e);
  const said = worded(why);
  notifications().notify({
    level: "error",
    title,
    // What the factory does not say itself, Git or Jira for one, may still be in the catalog.
    // Both know a sentence by its numbers, so the names come last.
    body: plainNames(said === why ? txTemplate(why) : said),
  });
}

/** Asks the factory for a change; a refusal is shown and `null` returned. */
export async function act(action: FactoryAction): Promise<FactoryReceipt | null> {
  let receipt: FactoryReceipt;
  try {
    receipt = await factoryClient().act(action);
  } catch (e) {
    refused("The factory did not take the change", e);
    return null;
  }
  await refreshFactory();
  const { details } = useFactory.getState();
  // The change is made: a task that can't be read now is read again at the next event.
  if (receipt.task !== null && details.has(receipt.task)) await loadTask(receipt.task).catch(() => undefined);
  return receipt;
}

export function startFactoryStore(): () => void {
  void refreshFactory();
  const offProject = useProject.subscribe((s, before) => {
    if (s.project?.root === before.project?.root) return;
    useFactory.setState({ factory: undefined, unread: null });
    void refreshFactory();
  });
  const offRemote = useRemote.subscribe((s, before) => {
    if (s.lost && !before.lost) markLost();
    else if (before.lost && !s.lost && s.session) {
      void refreshFactory();
      reloadTasks(useFactory.getState().details.keys());
    }
  });
  const offChanged = onIdeEvent("factoryChanged", ({ tasks }) => {
    void refreshFactory();
    // Without numbers nobody knows what changed: everything that is open is read again.
    reloadTasks(tasks.length ? tasks : [...useFactory.getState().details.keys()]);
  });
  return () => {
    offProject();
    offRemote();
    offChanged();
  };
}
