/** What the next message to the Lead goes with: the page the person looks at, and what they ask about. */
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import type { FactorySnapshot, TalkAbout, TalkQuote, TaskCard, TaskDetail } from "@/platform/ipc";
import { basename, relativePath } from "@/platform/project";
import {
  AGENTS_WINDOW,
  conversationRow,
  maybeEditorService,
  pickAgent,
  pickedAgent,
  toolWindowService,
  writeInTalk,
  type EditorInput,
} from "@/workbench/contributions";
import { useFactory } from "../store";
import { TASK_KIND, type TaskTab } from "../task/places";
import { LEAD_ROW } from "./rows";

/** The one conversation of the project, as the chat keeps its draft. */
export const talkId = () => `factory:${useFactory.getState().factory?.projectId ?? ""}:lead`;

/** Where the person is; a quote is added on top of it. */
export type Page = Omit<TalkAbout, "quote">;

interface BoxState {
  quote: TalkQuote | null;
  /** The task the person chose to write about, in place of the page's. */
  task: number | null;
  /** The page the person left out, by its label. */
  dropped: string | null;
}

const EMPTY: BoxState = { quote: null, task: null, dropped: null };
export const useBox = create<BoxState>(() => EMPTY);

/** The message was sent: the next one starts with the page alone. */
export const emptyBox = () => useBox.setState(EMPTY, true);
export const dropQuote = () => useBox.setState({ quote: null });
export const dropPage = (page: Page) => useBox.setState({ task: null, dropped: page.label });

type Known = Pick<FactorySnapshot, "cards" | "setAside" | "members">;

function pageOfTask(card: TaskCard): Page {
  const ticket = card.mirror?.key ?? null;
  return { label: `${ticket ?? `#${card.id}`} ${card.title}`, task: card.id, ticket, file: null };
}

const cardOf = ({ cards, setAside }: Known, id: number | null) =>
  id === null ? undefined : [...cards, ...setAside].find((c) => c.id === id);

/** The worktree `path` is in, and whose it is. */
function worktreeOf(path: string, { members }: Known, details: Iterable<TaskDetail>) {
  const all = [
    ...members.map((m) => ({ root: m.worktree, task: m.task })),
    ...[...details].map((d) => ({ root: d.workspace.path, task: d.card.id })),
  ];
  return all.find((w) => w.root && relativePath(w.root, path) !== path);
}

/** What `input` shows, for the Lead; `null` when it is about nothing in particular. */
export function pageOf(
  input: EditorInput | null,
  factory: Known,
  details: Iterable<TaskDetail> = [],
  root = "",
): Page | null {
  if (!input) return null;
  if (input.kind === TASK_KIND) {
    const card = cardOf(factory, (input.data as TaskTab).task);
    return card ? pageOfTask(card) : null;
  }
  if (input.kind !== "file" || !input.path) return null;
  const { path } = input;
  const name = basename(path);
  const tree = worktreeOf(path, factory, details);
  const worktree = tree?.root && basename(tree.root);
  return {
    label: worktree ? tx`${name}, in worktree ${worktree}` : name,
    task: tree?.task ?? null,
    ticket: null,
    file: relativePath(tree?.root ?? root, path),
  };
}

export function useActiveInput(): EditorInput | null {
  return useSyncExternalStore(
    useCallback((changed) => maybeEditorService()?.onActiveInputChange?.(changed) ?? (() => {}), []),
    () => maybeEditorService()?.activeInput?.() ?? null,
  );
}

/** The page the message box names now; the task chosen for this message comes before the one on screen. */
export function usePage(factory: FactorySnapshot, root: string): Page | null {
  const input = useActiveInput();
  const details = useFactory((s) => s.details);
  const { task, dropped } = useBox();
  return useMemo(() => {
    const chosen = cardOf(factory, task);
    if (chosen) return pageOfTask(chosen);
    const page = pageOf(input, factory, details.values(), root);
    return page && page.label !== dropped ? page : null;
  }, [input, factory, details, root, task, dropped]);
}

export const aboutOf = (page: Page | null, quote: TalkQuote | null): TalkAbout | null =>
  page || quote ? { label: "", task: null, ticket: null, file: null, ...page, quote } : null;

/** Shows the Lead's conversation with the caret in its box, after `words` when they are not there yet. */
export function openBox(words = "") {
  // Every row of the factory has this conversation: the picked one stays, and what the tab shows with it.
  const picked = pickedAgent();
  pickAgent(picked !== null && conversationRow(picked) === LEAD_ROW ? picked : LEAD_ROW, { quiet: true });
  toolWindowService().show(AGENTS_WINDOW, false);
  writeInTalk(talkId(), words);
}

/** The next message is about `task`, whatever the page shows. */
export function chooseTask(task: number): void {
  const { factory, details } = useFactory.getState();
  if (!factory) return;
  const page = pageOf(maybeEditorService()?.activeInput?.() ?? null, factory, details.values());
  useBox.setState({ task: page?.task === task ? null : task, dropped: null });
}
