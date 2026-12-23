/** What a card offers besides opening it. */
import { formatBinding } from "@/platform/keymap";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { writeClipboardText } from "@/platform/clipboard";
import { openExternalUrl } from "@/platform/openUrl";
import type { Decision, ReviewCard, TaskCard, TaskChange, TaskPriority, TaskSize } from "@/platform/ipc";
import type { MenuItem } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { writeToLead } from "../place/Conversation";
import { answerDecision, inOrder, wantsWords } from "../shared/decide";
import { worded } from "../shared/hostWords";
import { closedOnWord, reopening } from "../shared/onWord";
import { act } from "../store";
import { reorder } from "./model";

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
}

/** The question's answers. The ones that want words are given on the task's page, which asks for them. */
function answers(ask: Decision, open: ItemRow): MenuItem[] {
  return [
    { kind: "header", label: worded(ask.question), verbatim: true },
    ...inOrder(ask.options)
      .filter((option) => !wantsWords(option))
      .map((option): MenuItem => ({
        label: option.label,
        hint: option.detail ?? undefined,
        run: () => void answer(ask, option.id),
      })),
    { label: "Answer on Its Page", disabled: open.disabled, run: open.run },
    { kind: "separator" },
  ];
}

async function answer(ask: Decision, option: string): Promise<void> {
  if ((await answerDecision(ask, option)) === "stale")
    notifications().notify({ level: "info", title: tx("The question changed in the meantime. Read it again.") });
}

export function cardMenu(card: TaskCard, { planned, offline, fixed, ask }: CardMenuContext): MenuItem[] {
  const open: ItemRow = {
    label: "Open",
    shortcut: formatBinding("Enter"),
    disabled: offline,
    run: () => void executeAction("factory.task.open", { task: card.id }),
  };
  const talk: MenuItem = {
    label: tx`Ask the Lead About #${card.id}`,
    verbatim: true,
    disabled: fixed,
    run: () => writeToLead(card.id),
  };
  const copy: MenuItem = {
    label: "Copy Name",
    run: () => void writeClipboardText(`#${card.id} ${card.title}`),
  };
  if (card.mirror) return mirrorMenu(card, open, copy, fixed);
  if (card.review) return reviewMenu(card.review, card.title, open);
  const pr = card.pullRequest?.url;
  const { id: task, ticket, external } = card;
  const jira = ticket && external?.label === ticket ? external.url : null;
  const elsewhere: MenuItem[] = [
    ...(pr ? [{ label: "Open Pull Request", run: () => void openExternalUrl(pr) }] : []),
    ...(ticket
      ? [
          {
            label: tx`Open ${ticket}`,
            verbatim: true,
            run: () => void executeAction("factory.ticket.open", ticket),
          },
        ]
      : []),
    ...(jira ? [{ label: "Open in Jira", run: () => void openExternalUrl(jira) }] : []),
  ];
  // Another tool runs the project: what it alone may change is not offered at all.
  if (fixed && !offline) return [open, { kind: "separator" }, copy];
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
  return [
    ...(ask && !fixed ? answers(ask, open) : []),
    open,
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
    {
      label: "Size",
      disabled: fixed,
      submenu: SIZES.map(([size, label]): MenuItem => ({
        label,
        checked: card.size === size,
        run: () => void editCard(card, { size }),
      })),
    },
    {
      label: "Links to Other Tasks…",
      disabled: offline,
      run: () => void executeAction("factory.task.links", { task: card.id }),
    },
    { kind: "separator" },
    copy,
    {
      label: "Set Aside",
      hint: tx("It leaves the board and keeps everything. You can take it back."),
      disabled: fixed,
      run: () => void putAside(task, tx`#${task} is set aside`),
    },
  ];
}

/** Off the board, with the way back at hand. */
async function putAside(task: number, title: string): Promise<void> {
  if (!(await act({ type: "setAside", task, reason: "" }))) return;
  notifications().notify({
    level: "info",
    title,
    actions: [{ label: "Undo", undo: true, run: () => void act({ type: "takeBack", task }) }],
  });
}

/** A colleague's pull request the person reviews: nothing of it is planned, sized or ordered. */
function reviewMenu(review: ReviewCard, title: string, open: ItemRow): MenuItem[] {
  const { url } = review;
  return [
    open,
    ...(url ? [{ label: "Open in Azure DevOps", run: () => void openExternalUrl(url) }] : []),
    { kind: "separator" },
    { label: "Copy Name", run: () => void writeClipboardText(`${tx`PR ${review.pullRequest}`} ${title}`) },
  ];
}

/** A Jira ticket the board only shows: it is opened, handed to the team or followed to Jira. */
function mirrorMenu(card: TaskCard, open: ItemRow, copy: MenuItem, fixed: boolean): MenuItem[] {
  const jira = card.external?.url;
  const pr = card.mirror?.pullRequests[0]?.url;
  return [
    open,
    {
      label: "Hand to Team",
      hint: tx("The team plans and builds it like any task, starting with its checks."),
      disabled: fixed,
      run: () => void executeAction("factory.ticket.handOver", { task: card.id }),
    },
    { kind: "separator" },
    ...(jira ? [{ label: "Open in Jira", run: () => void openExternalUrl(jira) }] : []),
    ...(pr ? [{ label: "Open Pull Request", run: () => void openExternalUrl(pr) }] : []),
    { kind: "separator" },
    copy,
    ...(card.mirror?.kind === "following"
      ? [
          {
            label: "Stop Following",
            hint: tx("It leaves the board. You find it again under what was set aside."),
            disabled: fixed,
            run: () => void putAside(card.id, tx`You no longer follow ${card.mirror!.key}`),
          },
        ]
      : []),
  ];
}
