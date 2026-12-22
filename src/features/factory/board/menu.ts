/** What a card offers besides opening it. */
import { formatBinding } from "@/platform/keymap";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { writeClipboardText } from "@/platform/clipboard";
import { openExternalUrl } from "@/platform/openUrl";
import type { TaskCard, TaskChange, TaskPriority, TaskSize } from "@/platform/ipc";
import type { MenuItem } from "@/ui";
import { writeToLead } from "../place/Conversation";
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

export interface CardMenuContext {
  /** The order of Planned as it is now. */
  planned: readonly number[];
  /** The factory's computer is not connected: a card cannot be opened. */
  offline: boolean;
  /** Nothing can be changed. */
  fixed: boolean;
}

export function cardMenu(card: TaskCard, { planned, offline, fixed }: CardMenuContext): MenuItem[] {
  const open: MenuItem = {
    label: "Open",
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
  const pr = card.pullRequest?.url;
  const review: MenuItem[] = pr ? [{ label: "Open Pull Request", run: () => void openExternalUrl(pr) }] : [];
  // Another tool runs the project: what it alone may change is not offered at all.
  if (fixed && !offline) return [open, { kind: "separator" }, copy];
  if (card.state === "done") return [open, talk, ...review, { kind: "separator" }, copy];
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
    open,
    talk,
    ...review,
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
      run: () => void act({ type: "setAside", task: card.id, reason: "" }),
    },
  ];
}

/** A Jira ticket the board only shows: it is opened, handed to the team or followed to Jira. */
function mirrorMenu(card: TaskCard, open: MenuItem, copy: MenuItem, fixed: boolean): MenuItem[] {
  const jira = card.external?.url;
  const pr = card.mirror?.pullRequests[0]?.url;
  return [
    open,
    {
      label: "Hand to Team",
      hint: tx("The team plans and builds it like any task, starting with its checks."),
      disabled: fixed,
      run: () => void act({ type: "handToTeam", task: card.id }),
    },
    { kind: "separator" },
    ...(jira ? [{ label: "Open in Jira", run: () => void openExternalUrl(jira) }] : []),
    ...(pr ? [{ label: "Open Pull Request", run: () => void openExternalUrl(pr) }] : []),
    { kind: "separator" },
    copy,
  ];
}
