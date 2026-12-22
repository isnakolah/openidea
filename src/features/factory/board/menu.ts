/** What a card offers besides opening it. */
import { formatBinding } from "@/platform/keymap";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { writeClipboardText } from "@/platform/clipboard";
import { openExternalUrl } from "@/platform/openUrl";
import type { Member, TaskCard, TaskChange, TaskPriority, TaskSize } from "@/platform/ipc";
import type { MenuItem } from "@/ui";
import { personLabel } from "../shared/ui";
import { act, setDraft, useFactory } from "../store";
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

/** Starts a message to the Lead with `words`, kept before anything already written. */
export function askLead(words: string) {
  const draft = useFactory.getState().drafts.lead ?? "";
  if (words && !draft.includes(words.trim())) setDraft("lead", draft ? `${words}${draft}` : words);
  void executeAction("factory.lead.open", { write: true });
}

/** Who can take the card as it stands: a Builder before it is built, a Tester after. */
export const takers = (card: TaskCard, members: readonly Member[]) =>
  card.state === "planned" || card.state === "building"
    ? members.filter((m) => m.role === "builder" && m.state !== "gone")
    : card.state === "testing"
      ? members.filter((m) => m.role === "tester" && m.state !== "gone")
      : [];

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
  members: readonly Member[];
  /** The order of Planned as it is now. */
  planned: readonly number[];
  /** The factory's computer is not connected: a card cannot be opened. */
  offline: boolean;
  /** Nothing can be changed. */
  fixed: boolean;
}

export function cardMenu(card: TaskCard, { members, planned, offline, fixed }: CardMenuContext): MenuItem[] {
  const open: MenuItem = {
    label: "Open",
    disabled: offline,
    run: () => void executeAction("factory.task.open", { task: card.id }),
  };
  const talk: MenuItem = {
    label: tx`Ask the Lead About #${card.id}`,
    verbatim: true,
    disabled: fixed,
    run: () => askLead(`#${card.id} `),
  };
  const copy: MenuItem = {
    label: "Copy Name",
    run: () => void writeClipboardText(`#${card.id} ${card.title}`),
  };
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
  const people = takers(card, members);
  return [
    open,
    talk,
    ...review,
    { kind: "separator" },
    ...order,
    ...(people.length
      ? [
          {
            label: "Give To",
            disabled: fixed,
            submenu: people.map((m): MenuItem => ({
              label: personLabel(m.name, m),
              verbatim: true,
              checked: card.people.includes(m.name),
              hint: m.task === null ? undefined : tx`On #${m.task} now`,
              run: () => void act({ type: "assign", task: card.id, member: m.name }),
            })),
          } satisfies MenuItem,
        ]
      : []),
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
