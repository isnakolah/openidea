/** Everything that is done to a task from its own page: its three-dot menu, and what its branch and folder offer. */
import { executeAction } from "@/platform/actions";
import { writeClipboardText } from "@/platform/clipboard";
import { tx } from "@/platform/i18n";
import type { FactorySnapshot, TaskDetail, TaskPriority, TaskSize } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { showContextMenu, type MenuItem } from "@/ui";
import { isOpenHere } from "@/workbench/switchCheckout";
import { askLeadAbout } from "../board/leadAsk";
import { editCard, orderPlanned } from "../board/menu";
import { isFixed, reorder } from "../board/model";
import { liveOf } from "../place/views";
import { act, recreateWorkspace, useFactory } from "../store";
import { showTab, usePlace } from "./open";
import { currentCandidate, proofOf } from "./places";
import { playsCandidates } from "./surface";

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

/** Where the person tries what was built themselves: in the game, or in the running app. */
export function tryIt({ card, landing, workspace, ...detail }: TaskDetail): { label: string; run: () => void } | null {
  if (card.state === "planned") return null;
  const letter = landing?.candidate ?? card.candidate ?? detail.candidates.at(-1)?.letter;
  const plays = playsCandidates();
  if (letter && plays)
    return { label: "Play It Yourself", run: () => void executeAction(plays, { task: card.id, letter }) };
  const { running } = workspace;
  return running && /^https?:\/\//.test(running)
    ? { label: "Try It Yourself", run: () => void executeAction("browser.openUrl", { url: running, focus: true }) }
    : null;
}

/** The way into the task's own files, or out of them. */
function files({ card, workspace }: TaskDetail, connected: boolean): MenuItem[] {
  const task = card.id;
  if (workspace.state === "reclaimed")
    return [
      {
        label: "Bring Its Files Back",
        icon: "restart",
        disabled: !connected,
        run: () => void recreateWorkspace(task).catch(() => undefined),
      },
    ];
  if (workspace.state !== "ready" || !workspace.path) return [];
  if (!isOpenHere(workspace.path))
    return [{ label: "Edit There", icon: "edit", run: () => void executeAction("factory.task.worktree", { task }) }];
  return usePlace.getState().from
    ? [{ label: "Back to Your Files", icon: "undo", run: () => void executeAction("factory.task.back") }]
    : [];
}

function order(id: number, factory: FactorySnapshot): MenuItem[] {
  const planned = factory.cards
    .filter((c) => c.state === "planned")
    .sort((a, b) => a.order - b.order || a.id - b.id)
    .map((c) => c.id);
  const at = planned.indexOf(id);
  if (at < 0 || planned.length < 2) return [];
  const move = (index: number) => () => void orderPlanned(reorder(planned, id, index));
  return [
    { label: "Do First", disabled: at === 0, run: move(0) },
    { label: "Move Up", disabled: at === 0, run: move(at - 1) },
    { label: "Move Down", disabled: at === planned.length - 1, run: move(at + 2) },
  ];
}

const SEPARATOR: MenuItem = { kind: "separator" };

/** The groups that have something in them, with a line between. */
const inGroups = (groups: MenuItem[][]): MenuItem[] =>
  groups.filter((g) => g.length).flatMap((g, i) => (i ? [SEPARATOR, ...g] : g));

export function taskMenu(detail: TaskDetail, factory: FactorySnapshot): MenuItem[] {
  const { card, ticket } = detail;
  const task = card.id;
  const { connected } = factory.host;
  const fixed = isFixed(factory);
  const done = card.state === "done";
  const letter = detail.landing?.candidate ?? currentCandidate(detail)?.letter;
  const recording = letter && proofOf(detail, letter).find((p) => p.kind === "recording" && p.available);
  const it = tryIt(detail);
  const pr = card.pullRequest?.url;
  const aside = card.hold?.reason === "setAside";
  return inGroups([
    [
      {
        label: tx`Ask the Lead About #${task}`,
        verbatim: true,
        icon: "comment-add",
        disabled: fixed,
        run: () => askLeadAbout({ label: `#${task} ${card.title}`, text: `#${task} ${card.title}`, task }),
      },
      ...files(detail, connected),
      {
        label: "Links to Other Tasks…",
        icon: "code-link",
        run: () => void executeAction("factory.task.links", { task }),
      },
    ],
    [
      ...(liveOf(factory, card)
        ? [{ label: "Watch It Live", icon: "people", run: () => void showTab({ task, view: "live" }, true) }]
        : []),
      ...(recording
        ? [
            {
              label: "Play the Recording",
              icon: "run",
              run: () => void executeAction("factory.task.proof", { proof: recording }),
            },
          ]
        : []),
      ...(it ? [{ label: it.label, icon: "run", run: it.run }] : []),
    ],
    [
      ...(ticket?.url
        ? [
            {
              label: tx`Open ${ticket.key} in Jira`,
              verbatim: true,
              icon: "issue-open",
              run: () => void openExternalUrl(ticket.url!),
            },
          ]
        : []),
      ...(pr ? [{ label: "Open Pull Request", icon: "github-pr-open", run: () => void openExternalUrl(pr) }] : []),
    ],
    fixed ? [] : order(task, factory),
    done || fixed
      ? []
      : [
          {
            label: "Priority",
            submenu: PRIORITIES.map(([priority, label]) => ({
              label,
              checked: card.priority === priority,
              run: () => void editCard(card, { priority }),
            })),
          },
          {
            label: "Size",
            submenu: SIZES.map(([size, label]) => ({
              label,
              checked: card.size === size,
              run: () => void editCard(card, { size }),
            })),
          },
        ],
    [
      { label: "Copy Name", icon: "copy", run: () => void writeClipboardText(`#${task} ${card.title}`) },
      ...(done || fixed
        ? []
        : [
            aside
              ? { label: "Go On with It", icon: "undo", run: () => void act({ type: "takeBack", task }) }
              : {
                  label: "Set It Aside",
                  icon: "archive",
                  hint: tx("It leaves the board and keeps everything. You can take it back."),
                  run: () => void act({ type: "setAside", task, reason: tx("Set aside by you") }),
                },
          ]),
    ],
  ]);
}

/** On the task's branch and folder: take their names along, or go there. */
export function copyMenu(task: number, at: { clientX: number; clientY: number }): void {
  const { details, factory } = useFactory.getState();
  const detail = details.get(task);
  if (!detail) return;
  const { workspace, card } = detail;
  const branch = card.pullRequest?.source ?? workspace.branch;
  const copy = (label: string, text: string | null): MenuItem[] =>
    text ? [{ label, icon: "copy", run: () => void writeClipboardText(text) }] : [];
  showContextMenu(
    at,
    inGroups([
      [
        ...copy("Copy Branch Name", branch),
        ...copy("Copy Worktree Path", workspace.state === "ready" ? workspace.path : null),
      ],
      files(detail, factory?.host.connected ?? false),
    ]),
  );
}
