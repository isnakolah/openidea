/**
 * One way for agents: one list of who works, one conversation under it, one editor tab that shows
 * what is picked. A source brings its rows, their conversations and their views (the project's own
 * sessions, a software factory's Lead and tasks); the agents feature draws them.
 *
 * Picking a row is looking: it changes the conversation and what the tab shows, nothing else. The
 * window's checkout, the person's own tabs and the sizes stay.
 */
import { useMemo, useSyncExternalStore, type ComponentType, type ReactNode, type RefCallback } from "react";
import { create } from "zustand";
import type { MenuItem } from "@/ui/Menu";
import type { StatusKind } from "@/ui/StatusMark";
import type { EditorInput } from "./editor";
import { maybeEditorService, toolWindowService } from "./shellServices";

/** Key of the one tab's place (`EditorPlace.id`). */
export const AGENTS_PLACE = "agents";

/** The one tool window: the list and the conversation. */
export const AGENTS_WINDOW = "agents";

/** What a session does now, wherever it works (`SessionLive.Live`). */
export const agentLiveInput = (session: string): EditorInput => ({
  kind: "agent-live",
  key: `agent-live:${session}`,
  data: { session },
});

/** What a session changed so far. */
export const agentChangesInput = (session: string): EditorInput => ({
  kind: "agent-changes",
  key: `agent-changes:${session}`,
  data: { task: session },
});

/** `asks` waits for the person; `waiting` for something else; `unread` is done and not looked at yet. */
export type AgentMark = "asks" | "working" | "waiting" | "failed" | "unread" | "done" | "paused";

export interface AgentRow {
  /** Stable, and unique over all sources: `lead`, `task:42`, `session:<id>`. */
  key: string;
  /** What needs the person comes first; finished rows are folded away. */
  group: "needs" | "now" | "finished";
  /** The row it is listed under. */
  parent?: string;
  mark: AgentMark;
  title: string;
  /** Muted after the title: "asks you", "4 working, 1 waiting", "your chat". */
  note?: string;
  /** Before `end`: who has it. */
  badge?: ReactNode;
  /** At the right: how it stands, or since when. */
  end?: string;
  /** Where the task of the row is, drawn before `end`. `mark` is how its agent is. */
  state?: { kind: StatusKind; word: string; /** More than the word: that a check failed. */ about?: string };
}

export interface AgentView {
  id: string;
  title: string;
  /** What the tab shows for it. */
  input?: EditorInput;
  /** Shows it, for a view whose page takes more than an input. */
  open?(): void;
  /** Whether `input` is this view, or a page opened from it. */
  covers?(input: EditorInput): boolean;
}

/** Someone a new message can go to. */
export interface AgentRecipient {
  id: string;
  group: string;
  title: string;
  /** What happens with it. */
  detail: string;
  badge?: ReactNode;
  /** The message box that sends to them. */
  Compose: ComponentType;
}

export interface PickOptions {
  /** The view to show; else the one last looked at, else the row's first. */
  view?: string;
  /** Leaves the tab as it is: it already shows the row. */
  quiet?: boolean;
}

/** One conversation for a whole source: it stays while another of its rows is picked. */
export interface AgentWhole {
  /** The row whose conversation it is. */
  row: string;
  /** In the window's header, in place of the list: who it is with and how they are. */
  Title: ComponentType;
}

export interface AgentSource {
  id: string;
  /** Lower first. */
  order: number;
  /** The same array until something changes. */
  rows(): readonly AgentRow[];
  subscribe(listener: () => void): () => void;
  owns(key: string): boolean;
  /** The row that is meant when none is picked. */
  home?(): string | null;
  /** Whether the one tab shows `input`. */
  takes(input: EditorInput): boolean;
  /** The row `input` is about; null when it says nothing about one. */
  rowOf(input: EditorInput): string | null;
  views(key: string): readonly AgentView[];
  /** The page of `input` has a row of views of its own, and the tab draws none over it. */
  drawsViews?(input: EditorInput): boolean;
  /**
   * The source's one row of views over the page of `input`, in place of the picked row's. The page puts its own
   * controls into `slot`.
   */
  barOf?(input: EditorInput): ComponentType<{ input: EditorInput; slot: RefCallback<HTMLElement> }> | undefined;
  /** The view a pick shows first; null leaves the middle to the person. */
  first(key: string): string | null;
  /** The tab's title while `key` is picked. */
  tabTitle(key: string): string;
  tabIcon(key: string): string;
  onPick?(key: string): void;
  Conversation: ComponentType<{ row: string }>;
  whole?: AgentWhole;
  /** At the right of the conversation's title. */
  Tools?: ComponentType<{ row: string }>;
  /** At the right of the tab's views: where the work is, what else can be done with it. */
  ViewTools?: ComponentType<{ row: string; input: EditorInput }>;
  menu?(key: string): MenuItem[];
  recipients?(): readonly AgentRecipient[];
  /** Entries of the window's More menu. */
  more?(): MenuItem[];
}

/** A second page of the conversation while the tab shows what it belongs to: comments on a design. */
export interface AgentSide {
  id: string;
  title: string;
  covers(input: EditorInput): boolean;
  component: ComponentType;
  /** At the right of the conversation's title while it shows. */
  Tools?: ComponentType;
  /** How many are open, shown on its button. */
  useCount?: () => number;
}

/** What a session does now, without its checkout being this window's. Provided by the agents feature. */
export interface SessionLive {
  /** The whole view, with the line that turns its steps. */
  Live: ComponentType<{ session: string }>;
  /** The step it is on, for a tile. */
  Tile: ComponentType<{ session: string }>;
}

interface AgentsState {
  sources: readonly AgentSource[];
  sides: readonly AgentSide[];
  live: SessionLive | null;
  /** The picked row; null: none, which means the home row. */
  picked: string | null;
  /** The view last looked at, by row. */
  views: Readonly<Record<string, string>>;
  /** The list shows only the picked row and what needs the person. */
  folded: boolean;
  /** Finished rows are listed too. */
  finished: boolean;
  /** The recipient of the message being started, or null. */
  writing: string | null;
  /** The side page shown in place of the conversation. */
  side: string | null;
}

const FOLDED_KEY = "openidea.agents.folded";

function storedFold(): boolean {
  try {
    return localStorage.getItem(FOLDED_KEY) === "true";
  } catch {
    return false;
  }
}

export const useAgentPlace = create<AgentsState>(() => ({
  sources: [],
  sides: [],
  live: null,
  picked: null,
  views: {},
  folded: storedFold(),
  finished: false,
  writing: null,
  side: null,
}));

export function registerAgentSource(source: AgentSource): () => void {
  useAgentPlace.setState((s) => ({ sources: [...s.sources, source].sort((a, b) => a.order - b.order) }));
  return () => useAgentPlace.setState((s) => ({ sources: s.sources.filter((o) => o !== source) }));
}

export function registerAgentSide(side: AgentSide): () => void {
  useAgentPlace.setState((s) => ({ sides: [...s.sides, side] }));
  return () => useAgentPlace.setState((s) => ({ sides: s.sides.filter((o) => o !== side) }));
}

export function provideSessionLive(live: SessionLive): () => void {
  useAgentPlace.setState({ live });
  return () => useAgentPlace.setState((s) => (s.live === live ? { live: null } : s));
}

export function foldAgents(folded: boolean): void {
  useAgentPlace.setState({ folded });
  try {
    localStorage.setItem(FOLDED_KEY, String(folded));
  } catch {
    // Not kept: the choice lasts this session.
  }
}

export const agentSourceOf = (key: string | null): AgentSource | undefined =>
  key === null ? undefined : useAgentPlace.getState().sources.find((s) => s.owns(key));

/** The row whose conversation shows while `key` is picked. */
export const conversationRow = (key: string | null): string | null => agentSourceOf(key)?.whole?.row ?? key;

/** The row the tab and the conversation are about: the picked one, else the first source's home. */
export function pickedAgent(s: Pick<AgentsState, "picked" | "sources"> = useAgentPlace.getState()): string | null {
  if (s.picked !== null && s.sources.some((o) => o.owns(s.picked!))) return s.picked;
  for (const source of s.sources) {
    const home = source.home?.();
    if (home) return home;
  }
  return null;
}

export const usePickedAgent = (): string | null => useAgentPlace((s) => pickedAgent(s));

const isView = (view: AgentView, input: EditorInput) => view.input?.key === input.key || !!view.covers?.(input);

/** The view of `key` that `input` is; undefined for a page that belongs to none. */
export const agentViewOf = (key: string, input: EditorInput): AgentView | undefined =>
  agentSourceOf(key)
    ?.views(key)
    .find((v) => isView(v, input));

/** Shows view `id` of row `key` in the one tab. */
export function showAgentView(key: string, id: string): void {
  const view = agentSourceOf(key)
    ?.views(key)
    .find((v) => v.id === id);
  if (!view) return;
  useAgentPlace.setState((s) => ({ views: { ...s.views, [key]: id } }));
  if (view.open) view.open();
  else if (view.input) void maybeEditorService()?.openInput(view.input, { focus: false });
}

/** Picks row `key`: its conversation, and its view in the one tab. */
export function pickAgent(key: string, { view, quiet }: PickOptions = {}): void {
  const source = agentSourceOf(key);
  if (!source) return;
  const s = useAgentPlace.getState();
  if (s.picked !== key || s.writing !== null || s.side !== null)
    useAgentPlace.setState({ picked: key, writing: null, side: null });
  source.onPick?.(key);
  if (quiet) return;
  const views = source.views(key);
  const wanted = [view, s.views[key], source.first(key)].find((id) => id && views.some((v) => v.id === id));
  // A row that leaves the middle alone does so also when one of its views was looked at before.
  if (wanted && (view || source.first(key) !== null)) showAgentView(key, wanted);
}

/** Shows side page `id` in place of the conversation, or the conversation again with null. */
export function showAgentSide(id: string | null): void {
  useAgentPlace.setState({ side: id, writing: null });
  if (id !== null) toolWindowService().show(AGENTS_WINDOW, false);
}

/** Starts a message to `recipient`, or to whoever is first. */
export function writeToAgent(recipient?: string): void {
  const all = agentRecipients();
  const to = all.find((r) => r.id === recipient) ?? all[0];
  if (to) useAgentPlace.setState({ writing: to.id, side: null });
}

export const agentRecipients = (): readonly AgentRecipient[] =>
  useAgentPlace.getState().sources.flatMap((s) => s.recipients?.() ?? []);

/** Re-renders with every change of a source: its rows, and the views and titles made from them. */
export function useAgentRevision(): number {
  const sources = useAgentPlace((s) => s.sources);
  const store = useMemo(() => {
    let revision = 0;
    return {
      read: () => revision,
      subscribe: (listener: () => void) => {
        const heard = () => {
          revision++;
          listener();
        };
        const off = sources.map((s) => s.subscribe(heard));
        return () => off.forEach((d) => d());
      },
    };
  }, [sources]);
  return useSyncExternalStore(store.subscribe, store.read);
}

const GROUPS = ["needs", "now", "finished"] as const;

/** Every row, what needs the person first, each parent followed by its own. */
export function agentRows(sources: readonly AgentSource[] = useAgentPlace.getState().sources): AgentRow[] {
  const all = sources.flatMap((s) => s.rows());
  return GROUPS.flatMap((group) => {
    const rows = all.filter((r) => r.group === group);
    const here = new Set(rows.map((r) => r.key));
    const top = rows.filter((r) => !r.parent || !here.has(r.parent));
    return top.flatMap((r) => [r, ...rows.filter((c) => c.parent === r.key && c !== r)]);
  });
}

export function useAgentRows(): readonly AgentRow[] {
  const sources = useAgentPlace((s) => s.sources);
  const revision = useAgentRevision();
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- the rows live in the sources
  return useMemo(() => agentRows(sources), [sources, revision]);
}
