/** What the next message to the Lead goes with: the page the person looks at, and what they ask about. */
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { create } from "zustand";
import { tx as txNow, useTx } from "@/platform/i18n";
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
import { BOARD } from "../board/tabs";
import { useWorkView, type WorkView } from "../board/workViews";
import { useFactory } from "../store";
import { TASK_KIND, type TaskTab, type TaskView } from "../task/places";
import { LEAD_ROW } from "./rows";
import { TICKET_KIND, type TicketTab } from "../task/ticket";
import { useSeen } from "./seen";

/** The one conversation of the project, as the chat keeps its draft. */
export const talkId = () => `factory:${useFactory.getState().factory?.projectId ?? ""}:lead`;

/** Where the person is; a quote is added on top of it. */
export interface Page extends Omit<TalkAbout, "quote"> {
  /** The page itself, whatever of it is shown. */
  place: string;
}

/** What a quote is, for the words in the box. */
export type Asked = "comment" | "step" | "design";

interface BoxState {
  quote: TalkQuote | null;
  asked: Asked | null;
  /** The task the person chose to write about, in place of the page's. */
  task: number | null;
  /** The page the person left out, until they go to another one. */
  dropped: string | null;
}

const EMPTY: BoxState = { quote: null, asked: null, task: null, dropped: null };
export const useBox = create<BoxState>(() => EMPTY);

/** The message was sent: the next one starts with the page alone. */
export const emptyBox = () => useBox.setState(EMPTY, true);

/** The button that was pressed goes with it, so the keyboard goes on in the box. */
function leaveOut(what: Partial<BoxState>) {
  useBox.setState(what);
  writeInTalk(talkId());
}
export const dropQuote = () => leaveOut({ quote: null, asked: null });
export const dropPage = (page: Page) => leaveOut({ task: null, dropped: page.place });

type Known = Pick<FactorySnapshot, "cards" | "setAside" | "members">;

function pageOfTask({ id, title, mirror, review }: TaskCard, tx: typeof txNow, view: TaskView = "place"): Page {
  const ticket = mirror?.key ?? null;
  const label = review ? tx`Pull request ${review.pullRequest}, ${title}` : `${ticket ?? `#${id}`} ${title}`;
  return { place: `task:${id}:${view}`, label, task: id, ticket, file: null };
}

/** What a view is called until it says what it shows. */
const viewOfTask = (id: number, tx: typeof txNow): Partial<Record<TaskView, string>> => ({
  changes: tx`Changes of #${id}`,
  checks: tx`Checks of #${id}`,
  flows: tx`Flows of #${id}`,
  usage: tx`Usage of #${id}`,
});

/** The board and Health are about nothing in particular. */
const WORK: Partial<Record<WorkView, string>> = { standup: "Standup", design: "Design", browser: "Browser" };

const cardOf = ({ cards, setAside }: Known, id: number | null) =>
  id === null ? undefined : [...cards, ...setAside].find((c) => c.id === id);

/** The worktrees of the tasks, and whose each is. */
export const worktreesOf = ({ members }: Pick<Known, "members">, details: Iterable<TaskDetail>) => [
  ...[...details].map((d) => ({ root: d.workspace.path, branch: d.workspace.branch, task: d.card.id })),
  ...members.map((m) => ({ root: m.worktree, branch: m.branch, task: m.task })),
];

/** The worktree `path` is in, and whose it is. */
export const worktreeOf = (path: string, factory: Pick<Known, "members">, details: Iterable<TaskDetail>) =>
  worktreesOf(factory, details).find((w) => w.root && relativePath(w.root, path) !== path);

interface Shown {
  /** The view of the Work tab. */
  view?: WorkView;
  /** What the pages say they show, by place. */
  words?: Readonly<Record<string, string>>;
  /** Of a component, so that the page's name follows the language. */
  tx?: typeof txNow;
}

/** What `input` shows, for the Lead; `null` when it is about nothing in particular. */
export function pageOf(
  input: EditorInput | null,
  factory: Known,
  details: Iterable<TaskDetail> = [],
  root = "",
  { view = "board", words = {}, tx = txNow }: Shown = {},
): Page | null {
  if (!input) return null;
  if (input.kind === BOARD) {
    const name = WORK[view];
    const place = `work:${view}`;
    return name ? { place, label: words[place] ?? tx(name), task: null, ticket: null, file: null } : null;
  }
  if (input.kind === TASK_KIND) {
    const tab = input.data as TaskTab;
    const card = cardOf(factory, tab.task);
    if (!card) return null;
    const page = pageOfTask(card, tx, tab.view);
    return { ...page, label: words[page.place] ?? viewOfTask(card.id, tx)[tab.view] ?? page.label };
  }
  if (input.kind === TICKET_KIND) {
    const { key } = input.data as TicketTab;
    const place = `ticket:${key}`;
    return { place, label: words[place] ?? key, task: null, ticket: key, file: null };
  }
  if (input.kind !== "file" || !input.path) return null;
  const { path } = input;
  const name = basename(path);
  const tree = worktreeOf(path, factory, details);
  const worktree = tree?.root && basename(tree.root);
  return {
    place: path,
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
  const tx = useTx();
  const input = useActiveInput();
  const details = useFactory((s) => s.details);
  const view = useWorkView();
  const words = useSeen((s) => s.words);
  const { task, dropped, quote } = useBox();
  const page = useMemo(
    () => pageOf(input, factory, details.values(), root, { view, words, tx }),
    [input, factory, details, root, view, words, tx],
  );
  const place = page?.place ?? null;
  // Left out once is not left out for good: it is named again after another page was looked at.
  useEffect(() => {
    if (dropped !== null && dropped !== place) useBox.setState({ dropped: null });
  }, [dropped, place]);
  return useMemo(() => {
    const chosen = cardOf(factory, task);
    const shown = chosen ? pageOfTask(chosen, tx) : place === dropped ? null : page;
    // What is asked about already says so.
    return shown?.label === quote?.label ? null : shown;
  }, [factory, task, page, place, dropped, quote, tx]);
}

export function aboutOf(page: Page | null, quote: TalkQuote | null): TalkAbout | null {
  if (!page && !quote) return null;
  const { label = "", task = null, ticket = null, file = null } = page ?? {};
  return { label, task, ticket, file, quote };
}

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
