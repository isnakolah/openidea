/** The window's copy of the project's factory. */
import { create } from "zustand";
import {
  onIdeEvent,
  type FactoryAction,
  type FactoryReceipt,
  type FactorySnapshot,
  type TaskDetail,
} from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import { notifications } from "@/workbench/contributions";
import { factoryClient } from "./client";

interface FactoryState {
  /** `undefined` until it was read; `null` when the project has no factory. */
  factory: FactorySnapshot | null | undefined;
  /** Opened tasks by id. */
  details: ReadonlyMap<number, TaskDetail>;
  /** The card selected on the board. */
  selected: number | null;
  /** The task whose place this window shows; `null` on the board. */
  openTask: number | null;
  /** The person followed in the open task; `null` shows everyone's conversation. */
  following: string | null;
  /** Unsent text by place: `lead`, `task:42`, `follow:42:Builder-1`, `design:<comment>`. */
  drafts: Readonly<Record<string, string>>;
  /** Files setup just added to the project, said once over the first board. */
  started: number | null;
  /** The revision last seen before the connection was lost; `null` once that was said. */
  lostAt: number | null;
}

export const useFactory = create<FactoryState>(() => ({
  factory: undefined,
  details: new Map(),
  selected: null,
  openTask: null,
  following: null,
  drafts: {},
  started: null,
  lostAt: null,
}));

export const setDraft = (place: string, text: string) =>
  useFactory.setState((s) => ({ drafts: { ...s.drafts, [place]: text } }));

let reading = 0;
/** The project of the copy shown last: a task's own worktree is the same project. */
let project: string | null = null;

const elsewhere = { details: new Map(), selected: null, openTask: null, following: null, started: null, lostAt: null };

export async function refreshFactory(): Promise<void> {
  const turn = ++reading;
  try {
    const factory = await factoryClient().snapshot();
    if (turn !== reading) return;
    const same = project === null || project === (factory?.projectId ?? null);
    project = factory?.projectId ?? null;
    useFactory.setState({ ...(same ? {} : elsewhere), factory });
  } catch {
    // The last copy stays; its `host.asOfMs` says how old it is.
    if (turn === reading) useFactory.setState((s) => ({ factory: s.factory ?? null }));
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

export async function loadTask(id: number): Promise<TaskDetail> {
  const detail = await factoryClient().task(id);
  useFactory.setState((s) => ({ details: new Map(s.details).set(id, detail) }));
  return detail;
}

/** Says that something the person asked for did not happen, and why. */
export const refused = (title: string, e: unknown) =>
  notifications().notify({ level: "error", title, body: e instanceof Error ? e.message : String(e) });

/** Asks the factory for a change; a refusal is shown and `null` returned. */
export async function act(action: FactoryAction): Promise<FactoryReceipt | null> {
  try {
    const receipt = await factoryClient().act(action);
    await refreshFactory();
    const { details } = useFactory.getState();
    if (receipt.task !== null && details.has(receipt.task)) await loadTask(receipt.task);
    return receipt;
  } catch (e) {
    refused("The factory did not take the change", e);
    return null;
  }
}

export function startFactoryStore(): () => void {
  void refreshFactory();
  const offProject = useProject.subscribe((s, before) => {
    if (s.project?.root === before.project?.root) return;
    useFactory.setState({ factory: undefined });
    void refreshFactory();
  });
  const offRemote = useRemote.subscribe((s, before) => {
    if (s.lost && !before.lost) markLost();
    else if (before.lost && !s.lost && s.session) void refreshFactory();
  });
  const offChanged = onIdeEvent("factoryChanged", ({ tasks }) => {
    void refreshFactory();
    const { details } = useFactory.getState();
    for (const id of tasks) if (details.has(id)) void loadTask(id);
  });
  return () => {
    offProject();
    offRemote();
    offChanged();
  };
}
