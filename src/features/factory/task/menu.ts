/** Everything that is done to a task from its own page: its three-dot menu, and what its branch and folder offer. */
import { executeAction } from "@/platform/actions";
import { writeClipboardText } from "@/platform/clipboard";
import { tx } from "@/platform/i18n";
import type { FactorySnapshot, TaskDetail, TaskPriority, TaskSize } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { showContextMenu, type MenuItem } from "@/ui";
import { useWebRunConfigs, type WebRunConfig } from "@/workbench/contributions";
import { isOpenHere } from "@/workbench/switchCheckout";
import { isFollowable } from "../follow/rows";
import { writeToLead } from "../place/Conversation";
import { ofProject } from "../board/browserModel";
import { editCard, orderPlanned } from "../board/menu";
import { isFixed, reorder } from "../board/model";
import { followItem } from "../shared/FollowButton";
import { nameOf, taskTitle } from "../shared/names";
import { closedOnWord, reopening } from "../shared/onWord";
import { ticketOf } from "../shared/ticketSummary";
import { act, recreateWorkspace, useFactory } from "../store";
import { setAside } from "./doing";
import { readAgain } from "./jira";
import { usePlace } from "./open";
import { cardOf, type PageOf } from "./pageOf";
import { isParent } from "./parts/model";
import { currentCandidate, proofOf } from "./places";
import { playsCandidates } from "./surface";
import { handOver, ticketTitle } from "./ticket";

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

/**
 * Where the person tries what was built themselves: in the game, in the app that runs in the task's
 * worktree, or, once it is merged and that worktree is gone, in the app of the main checkout, which
 * the Browser view of Work shows and starts. `web`: the project's ways to run it.
 */
export function tryIt(
  { card, landing, workspace, ...detail }: TaskDetail,
  web: readonly WebRunConfig[],
): { label: string; run: () => void } | null {
  if (card.state === "planned") return null;
  const letter = landing?.candidate ?? card.candidate ?? detail.candidates.at(-1)?.letter;
  const plays = playsCandidates();
  if (letter && plays)
    return { label: "Play It Yourself", run: () => void executeAction(plays, { task: card.id, letter }) };
  const { running } = workspace;
  const label = "Try It Yourself";
  if (running && /^https?:\/\//.test(running))
    return { label, run: () => void executeAction("browser.openUrl", { url: running, focus: true }) };
  const merged = card.state === "done" && (landing !== null || card.pullRequest?.state === "merged");
  return merged && useFactory.getState().factory?.kind.surface === "browser" && ofProject(web).length > 0
    ? { label, run: () => void executeAction("factory.browser.open", { task: null }) }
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
    ? [
        {
          label: "Back to Your Files",
          icon: "undo",
          run: () => void executeAction("factory.task.back", { files: true }),
        },
      ]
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

/** `jiraUrl`: where the page's ticket is in Jira, as far as anybody told. */
export function taskMenu(detail: TaskDetail, factory: FactorySnapshot, jiraUrl: string | null): MenuItem[] {
  const { card, ticket } = detail;
  const task = card.id;
  const key = ticket?.key ?? ticketOf(card);
  const { connected } = factory.host;
  const fixed = isFixed(factory);
  const done = card.state === "done";
  const closed = closedOnWord(card);
  const letter = detail.landing?.candidate ?? currentCandidate(detail)?.letter;
  const recording = letter && proofOf(detail, letter).find((p) => p.kind === "recording" && p.available);
  const it = tryIt(detail, useWebRunConfigs.getState().configs);
  const pr = card.pullRequest?.url;
  const aside = card.hold?.reason === "setAside";
  return inGroups([
    [
      {
        label: tx`Ask the Lead About ${nameOf(card)}`,
        verbatim: true,
        icon: "comment-add",
        disabled: fixed,
        run: () => writeToLead(task),
      },
      ...files(detail, connected),
      {
        label: "Links to Other Tasks…",
        icon: "code-link",
        run: () => void executeAction("factory.task.links", { task }),
      },
    ],
    [
      ...(detail.landing || card.candidate
        ? [
            {
              label: "See What Changed",
              icon: "diff",
              run: () => void executeAction("factory.task.changes", { task }),
            },
          ]
        : []),
      ...(isFollowable(factory, card) ? [{ ...followItem({ task }, true), icon: "follow" } as MenuItem] : []),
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
      ...(key && jiraUrl
        ? [
            {
              label: tx`Open ${key} in Jira`,
              verbatim: true,
              icon: "ticket",
              run: () => void openExternalUrl(jiraUrl),
            },
          ]
        : []),
      ...(pr ? [{ label: "Open Pull Request", icon: "github-pr-open", run: () => void openExternalUrl(pr) }] : []),
      ...(key ? [{ label: "Read Again from Jira", icon: "refresh", run: () => readAgain(key) }] : []),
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
          // One with sub-tasks is not built itself.
          ...(isParent(card)
            ? []
            : [
                {
                  label: "Size",
                  submenu: SIZES.map(([size, label]) => ({
                    label,
                    checked: card.size === size,
                    run: () => void editCard(card, { size }),
                  })),
                },
              ]),
        ],
    [
      { label: "Copy Name", icon: "copy", run: () => void writeClipboardText(taskTitle(card)) },
      ...(closed && !fixed ? [{ label: "Reopen", icon: "undo", run: () => void act(reopening(task, closed)) }] : []),
      ...(done || fixed
        ? []
        : [
            aside
              ? { label: "Go On with It", icon: "undo", run: () => void act({ type: "takeBack", task }) }
              : {
                  label: "Set Aside",
                  icon: "archive",
                  hint: tx("It leaves the board and keeps everything. You can take it back."),
                  run: () => void setAside(task),
                },
          ]),
    ],
  ]);
}

/** For a ticket the team has no part in. A followed one is handed over from here; its overview offers to stop. */
export function ticketMenu(
  page: Extract<PageOf, { kind: "ticket" }>,
  { title, url, fixed }: { title: string; url: string | null; fixed: boolean },
): MenuItem[] {
  const card = cardOf(page);
  return inGroups([
    card?.mirror?.kind === "following"
      ? [{ label: "Hand to Team", disabled: fixed, run: () => void handOver(card.id) }]
      : [],
    [
      ...(url ? [{ label: "Open in Jira", icon: "ticket", run: () => void openExternalUrl(url) }] : []),
      { label: "Copy Key", icon: "copy", run: () => void writeClipboardText(page.key) },
      { label: "Copy Name", icon: "copy", run: () => void writeClipboardText(ticketTitle(page.key, title)) },
    ],
    [{ label: "Read Again from Jira", icon: "refresh", run: () => readAgain(page.key) }],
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
