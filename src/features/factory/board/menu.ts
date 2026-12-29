/** What a card offers besides opening it. */
import { formatBinding, shortcutLabel } from "@/platform/keymap";
import { executeAction } from "@/platform/actions";
import { t, tx } from "@/platform/i18n";
import { writeClipboardText } from "@/platform/clipboard";
import { openExternalUrl } from "@/platform/openUrl";
import type {
  Decision,
  DecisionOption,
  FactorySnapshot,
  ReviewCard,
  TaskCard,
  TaskChange,
  TaskPriority,
  TaskSize,
} from "@/platform/ipc";
import type { MenuItem } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { isFollowable } from "../follow/rows";
import { writeToLead } from "../place/Conversation";
import { answerDecision, inOrder, wantsWords } from "../shared/decide";
import { followItem } from "../shared/FollowButton";
import { worded } from "../shared/hostWords";
import { nameOf, plainNames, taskName, taskTitle } from "../shared/names";
import { closedOnWord, reopening } from "../shared/onWord";
import { ticketOf } from "../shared/ticketSummary";
import { isQuick } from "../shared/workflow";
import { canBePlaced, isUnplaced, repositoryId } from "../shared/repository";
import { placeInNew, placeTask, repositoryItems } from "../shared/repositoryMenu";
import { act, onlyHere, useFactory } from "../store";
import { showTab } from "../task/activityState";
import { isFirstWork } from "../task/firstWork/model";
import { showFirstWork } from "../task/firstWork/open";
import { isParent, isPart, parentOf, partCards } from "../task/parts/model";
import { takingBack } from "../task/ticket";
import { sayAnswered } from "./answered";
import { columnOf, commentCount, isOutside, reorder } from "./model";
import { canBeSeen, cardOf, quickAsk, seeing } from "./quickRun";

/** Changes the card by the revision that was read; a card that changed since is refused by the factory. */
export const editCard = (card: TaskCard, change: Partial<TaskChange>) =>
  act({
    type: "editTask",
    task: card.id,
    revision: card.revision,
    change: {
      title: null,
      goal: null,
      line: null,
      size: null,
      priority: null,
      includes: null,
      excludes: null,
      mayTouch: null,
      after: null,
      checks: null,
      ...change,
    },
  });

export const orderPlanned = (tasks: number[]) => act({ type: "orderPlanned", tasks });

const SIZES: [TaskSize, string][] = [
  ["small", "Small"],
  ["medium", "Medium"],
  ["large", "Large"],
];
const PRIORITIES: [TaskPriority, string][] = [
  ["high", "High"],
  ["normal", "Normal"],
  ["low", "Low"],
];

/** A row with words of its own. */
type ItemRow = Extract<MenuItem, { kind?: "item" }>;

export interface CardMenuContext {
  /** The order of Planned as it is now. */
  planned: readonly number[];
  /** The factory's computer is not connected: a card cannot be opened. */
  offline: boolean;
  /** Nothing can be changed. */
  fixed: boolean;
  /** The question the card waits with. */
  ask?: Decision;
  /** The tasks that hold the Builders this one waits for. */
  busy?: readonly number[];
}

/** Says what was just done, in one sentence. */
const tell = (title: string, undo?: () => void) =>
  notifications().notify({
    level: "info",
    title,
    userInitiated: true,
    system: false,
    actions: undo && [{ label: tx("Undo"), undo: true, run: onlyHere(undo) }],
  });

/** What becomes of work that is handed over here. */
export const handHint = (factory: Pick<FactorySnapshot, "delegation"> | null | undefined): string =>
  factory && isQuick(factory.delegation)
    ? tx("One Builder builds it. You see it before it lands.")
    : tx("The team plans and builds it like any task, starting with its checks.");

/** A ticket or work of the person's own becomes the team's; its card stays where it stands. */
export async function handToTeam(card: TaskCard): Promise<void> {
  const name = nameOf(card);
  if (await act({ type: "handToTeam", task: card.id }))
    tell(
      tx`${name} is handed to the team.`,
      takingBack(card.id, () => focusCard(card.id)),
    );
}

/** Opens the card with its activity on the comments. */
export function openComments(task: number): void {
  showTab(task, "comments");
  void executeAction("factory.task.open", { task });
}

/** How many frames a board that was just opened has to draw the card. */
const FRAMES = 30;

/**
 * The keyboard goes on from the card once the board shows it, or from the head of Done when it is in there out of
 * sight. A card that a search hides leaves the keyboard where it is.
 */
export function focusCard(task: number) {
  useFactory.setState({ selected: task });
  const look = (left: number) =>
    requestAnimationFrame(() => {
      const at = placeOf(task);
      at?.focus({ preventScroll: true });
      // What is not on screen yet does not take the focus.
      if (at && document.activeElement === at)
        (at.closest("[data-card]") ?? at).scrollIntoView({ block: "nearest", inline: "nearest" });
      else if (left > 0) look(left - 1);
    });
  look(FRAMES);
}

function placeOf(task: number): HTMLElement | null {
  const board = document.querySelector("[data-factory-board]");
  const shown = board?.querySelector<HTMLElement>(`[data-card="${task}"] > button`);
  if (shown) return shown;
  const card = useFactory.getState().factory?.cards.find((c) => c.id === task);
  if (!board || !card || columnOf(card) !== "done") return null;
  return board.querySelector<HTMLElement>('button[data-lane="done"], [data-lane="done"] header button');
}

/** The question's answers. The ones that want words are given on the task's page, which asks for them. */
function answers(ask: Decision, card: TaskCard, open: ItemRow): MenuItem[] {
  const task = card.id;
  const header: MenuItem = { kind: "header", label: plainNames(worded(ask.question)), verbatim: true };
  // It is approved on the page, where its folder, commands and team are read.
  if (isFirstWork(ask))
    return [
      { kind: "separator" },
      header,
      { label: "Open", disabled: open.disabled, run: () => void showFirstWork(task) },
      { kind: "separator" },
    ];
  const see = canBeSeen(quickAsk(ask, card)) ? seeing() : null;
  return [
    { kind: "separator" },
    header,
    ...(see
      ? [{ ...see, disabled: open.disabled, run: () => void executeAction("factory.task.seeRunning", { task }) }]
      : []),
    ...inOrder(ask.options)
      .filter((option) => !wantsWords(option))
      .map((option): MenuItem => ({
        label: plainNames(option.label),
        verbatim: true,
        hint: option.detail ? plainNames(option.detail) : undefined,
        run: () => void answer(ask, option),
      })),
    { label: "Answer on Its Page", disabled: open.disabled, run: open.run },
    { kind: "separator" },
  ];
}

async function answer(ask: Decision, option: DecisionOption): Promise<void> {
  // No Lead is told of a quick task, and its card shows what becomes of it.
  const quick = quickAsk(ask, cardOf(ask.task)) !== null;
  const outcome = await answerDecision(ask, option.id);
  if (outcome === "done" && !quick) sayAnswered(ask, option);
  else if (outcome === "stale") tell(tx("The question changed in the meantime. Read it again."));
}

export function cardMenu(card: TaskCard, { planned, offline, fixed, ask, busy = [] }: CardMenuContext): MenuItem[] {
  const open: ItemRow = {
    label: "Open",
    shortcut: formatBinding("Enter"),
    disabled: offline,
    run: () => void executeAction("factory.task.open", { task: card.id }),
  };
  const talk: MenuItem = {
    label: tx`Ask the Lead About ${nameOf(card)}`,
    verbatim: true,
    shortcut: shortcutLabel("factory.message"),
    disabled: fixed,
    run: () => writeToLead(card.id),
  };
  const copy: MenuItem = {
    label: "Copy Name",
    run: () => void writeClipboardText(taskTitle(card)),
  };
  const openOther = (task: number) => () => void executeAction("factory.task.open", { task });
  const known = useFactory.getState().factory;
  // The marks on a card are for the pointer; the keyboard has them here.
  const above = known && parentOf(card, known);
  // As the host says it on the card.
  const refused = isPart(card) && !card.ticket && card.line.startsWith("No sub-task in Jira");
  const below = known && isParent(card) ? partCards(card, known) : [];
  const family: MenuItem[] = [
    ...(above
      ? [{ label: tx`Open Parent ${nameOf(above)}`, verbatim: true, disabled: offline, run: openOther(above.id) }]
      : []),
    ...(below.length
      ? [
          {
            label: "Sub-tasks",
            disabled: offline,
            submenu: below.map((c): MenuItem => ({ label: taskTitle(c), verbatim: true, run: openOther(c.id) })),
          },
        ]
      : []),
    ...(refused && !(fixed && !offline)
      ? [
          {
            label: "Try Again",
            hint: tx("Jira is asked for its sub-task once more."),
            disabled: fixed,
            run: () => void act({ type: "makeSubTaskAgain", task: card.id }),
          },
        ]
      : []),
  ];
  const comments: MenuItem[] = commentCount(card)
    ? [{ label: "Show Comments", disabled: offline, run: () => openComments(card.id) }]
    : [];
  if (isOutside(card)) return outsideMenu(card, open, copy, [...family, ...comments], fixed);
  const follow = known && isFollowable(known, card) ? [followItem({ task: card.id })] : [];
  if (card.review) return reviewMenu(card.review, open, follow, copy);
  const pr = card.pullRequest?.url;
  const { external } = card;
  const ticket = ticketOf(card);
  const jira = ticket && external?.label === ticket ? external.url : null;
  const issue = !ticket && external?.url ? { label: external.label, url: external.url } : null;
  const elsewhere: MenuItem[] = [
    ...family,
    ...(pr ? [{ label: "Open Pull Request", run: () => void openExternalUrl(pr) }] : []),
    ...(ticket
      ? [
          {
            label: tx`Open ${ticket} in Jira`,
            verbatim: true,
            // Where the site is not known, the ticket's page has the way there.
            run: () => void (jira ? openExternalUrl(jira) : executeAction("factory.ticket.open", ticket)),
          },
        ]
      : []),
    ...(issue ? [{ label: tx`Open ${issue.label}`, verbatim: true, run: () => void openExternalUrl(issue.url) }] : []),
    ...comments,
  ];
  // Another tool runs the project: what it alone may change is not offered at all.
  if (fixed && !offline) return [open, ...follow, ...elsewhere, { kind: "separator" }, copy];
  const closed = closedOnWord(card);
  const reopen: MenuItem[] = closed
    ? [{ label: "Reopen", disabled: fixed, run: () => void act(reopening(card.id, closed)) }]
    : [];
  if (card.state === "done") return [open, talk, ...elsewhere, { kind: "separator" }, copy, ...reopen];
  const at = planned.indexOf(card.id);
  const move = (index: number) => () => void orderPlanned(reorder(planned, card.id, index));
  const order: MenuItem[] =
    at < 0 || planned.length < 2
      ? []
      : [
          { label: "Do First", disabled: fixed || at === 0, run: move(0) },
          { label: "Move Up", shortcut: formatBinding("Alt+Up"), disabled: fixed || at === 0, run: move(at - 1) },
          {
            label: "Move Down",
            shortcut: formatBinding("Alt+Down"),
            disabled: fixed || at === planned.length - 1,
            run: move(at + 2),
          },
          { kind: "separator" },
        ];
  const holders = busy.map((task): MenuItem => ({
    label: tx`Open ${taskName(task)}, which holds a Builder`,
    verbatim: true,
    disabled: offline,
    run: () => void executeAction("factory.task.open", { task }),
  }));
  const sizeItem: MenuItem = {
    label: "Size",
    disabled: fixed,
    submenu: SIZES.map(([size, label]): MenuItem => ({
      label,
      checked: card.size === size,
      run: () => void editCard(card, { size }),
    })),
  };
  return [
    open,
    ...holders,
    ...(ask && !fixed ? answers(ask, card, open) : []),
    ...follow,
    talk,
    ...elsewhere,
    { kind: "separator" },
    ...order,
    {
      label: "Priority",
      disabled: fixed,
      submenu: PRIORITIES.map(([priority, label]): MenuItem => ({
        label,
        checked: card.priority === priority,
        run: () => void editCard(card, { priority }),
      })),
    },
    // One with sub-tasks is neither built nor placed itself, and nobody thinks about how big a quick one is.
    ...(isParent(card) ? [] : [...(card.quick ? [] : [sizeItem]), ...repositoryItem(card, fixed)]),
    {
      label: "Links to Other Tasks…",
      disabled: offline,
      run: () => void executeAction("factory.task.links", { task: card.id }),
    },
    { kind: "separator" },
    copy,
    asideItem(card, fixed),
  ];
}

/** Where the task is worked on, for as long as nobody has begun it. */
function repositoryItem(card: TaskCard, fixed: boolean): MenuItem[] {
  const { factory } = useFactory.getState();
  if (!factory || card.id <= 0 || !canBePlaced(card)) return [];
  return [
    {
      label: "Repository",
      disabled: fixed,
      submenu: repositoryItems({
        factory,
        current: isUnplaced(card) ? null : repositoryId(card),
        onPick: (id) => void placeTask(card, id),
        onAdd: (source, found) => void placeInNew(card, source, found),
      }),
    },
  ];
}

const asideItem = (card: TaskCard, fixed: boolean): MenuItem => ({
  label: "Set Aside",
  hint: tx("It leaves the board and keeps everything. You can take it back."),
  disabled: fixed,
  run: () => void putAside(card.id, tx`${nameOf(card)} is set aside.`),
});

/** Off the board, with the way back at hand. */
async function putAside(task: number, title: string): Promise<void> {
  if (!(await act({ type: "setAside", task, reason: "" }))) return;
  tell(title, () => void act({ type: "takeBack", task }));
}

/** A colleague's pull request the person reviews: nothing of it is planned, sized or ordered. */
function reviewMenu({ url }: ReviewCard, open: ItemRow, follow: MenuItem[], copy: MenuItem): MenuItem[] {
  return [
    open,
    ...follow,
    ...(url ? [{ label: "Open on the Pull Request", run: () => void openExternalUrl(url) }] : []),
    { kind: "separator" },
    copy,
  ];
}

/** What the board only shows, a Jira ticket or work of the person's own: opened, handed over, or watched no longer. */
function outsideMenu(
  card: TaskCard,
  open: ItemRow,
  copy: MenuItem,
  comments: readonly MenuItem[],
  fixed: boolean,
): MenuItem[] {
  const { mirror, own } = card;
  const url = card.external?.url;
  const pr = mirror ? mirror.pullRequests[0]?.url : own?.url;
  const away: MenuItem[] = [
    ...(mirror && url
      ? [{ label: tx`Open ${mirror.key} in Jira`, verbatim: true, run: () => void openExternalUrl(url) }]
      : []),
    ...(pr ? [{ label: "Open Pull Request", run: () => void openExternalUrl(pr) }] : []),
    ...comments,
  ];
  return [
    open,
    {
      label: "Hand to Team",
      hint: handHint(useFactory.getState().factory),
      disabled: fixed,
      run: () => void handToTeam(card),
    },
    ...repositoryItem(card, fixed),
    { kind: "separator" },
    ...away,
    ...(away.length ? [{ kind: "separator" } as MenuItem] : []),
    copy,
    ...(own ? [asideItem(card, fixed)] : []),
    ...(mirror?.kind === "following"
      ? [
          {
            label: t("factory.follow.stopWatching"),
            verbatim: true,
            hint: tx("It leaves the board. You find it again under what was set aside."),
            disabled: fixed,
            run: () => void putAside(card.id, tx`You no longer watch ${mirror.key}.`),
          },
        ]
      : []),
  ];
}
