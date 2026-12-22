/** A task's pages in the one tab, and the actions that go there and back. */
import { proofName } from "../shared/proof-name";
import { registerActions, executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { Proof } from "@/platform/ipc";
import { bindingsFor, normalizeBinding, registerKeyClaim } from "@/platform/keymap";
import { lazyComponent, type IconName } from "@/ui";
import {
  maybeEditorService,
  registerEditorBanner,
  registerEditorKind,
  type EditorInput,
} from "@/workbench/contributions";
import { writeToLead } from "../place/Conversation";
import { activatePlace } from "../place/source";
import { loadTask, useFactory } from "../store";
import { PlaceBanner, usePlaceBanner } from "./banner";
import { showInPlace } from "./surface";
import { arrive, canGoBack, editThere, goBack, openTask, showMessage, showTab } from "./open";
import { beforeIt, candidateOf, TASK_KIND, type TaskTab } from "./places";
import { handOver, openTicket, TICKET_KIND, type TicketTab } from "./ticket";

const numberIn = (arg: unknown, key = "task"): number | null => {
  const value = typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>)[key] : arg;
  return typeof value === "number" && Number.isInteger(value) ? value : null;
};
const textIn = (arg: unknown, key: string): string | null => {
  const value = typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>)[key] : null;
  return typeof value === "string" ? value : null;
};
/** The task named by the call, or the open one. */
const taskIn = (arg: unknown) => numberIn(arg) ?? useFactory.getState().openTask;

const mirrored = (task: number | null) =>
  !!useFactory.getState().factory?.cards.find((c) => c.id === task)?.mirror;

function titleOf(input: EditorInput): string {
  const { task, view, proof, letter, grant } = input.data as TaskTab;
  if (view === "history") return tx`History of #${task}`;
  if (view === "links") return tx`Links of #${task}`;
  const edited =
    grant &&
    useFactory
      .getState()
      .details.get(task)
      ?.grants.find((g) => g.id === grant)?.target;
  if (view === "changes" && edited) return `${edited.split("/").pop()} (#${task})`;
  if (view === "changes") return letter ? tx`Changes of #${task} ${letter}` : tx`Changes of #${task}`;
  if (view === "proof") return proof ? proofName(proof) : tx("Proof");
  const { details, factory } = useFactory.getState();
  const title = details.get(task)?.card.title ?? factory?.cards.find((c) => c.id === task)?.title;
  return title ? `#${task} ${title}` : `#${task}`;
}

const ICONS: Record<TaskTab["view"], IconName> = {
  place: "document",
  live: "people",
  history: "history",
  links: "code-link",
  changes: "diff",
  proof: "image",
};

/** Whether the keyboard is in a task's page, not in a file of its worktree. */
const inTask = (target: EventTarget | null) =>
  target instanceof Element &&
  !target.closest(".cm-editor") &&
  (!!target.closest("[data-factory-task]") ||
    // The tab around the page, or nothing at all while a task's page is what shows.
    (target.matches("body, [data-editor-area], [data-editor-focus]") &&
      maybeEditorService()?.activeInput?.()?.kind === TASK_KIND));

const isStrokeOf = (action: string, stroke: string) => bindingsFor(action).some((b) => normalizeBinding(b) === stroke);

export function activateTask(): () => void {
  const disposers = [
    registerEditorKind({
      kind: TASK_KIND,
      component: lazyComponent(() => import("./TaskPage").then((m) => m.TaskPage)),
      title: titleOf,
      icon: (input) => ICONS[(input.data as TaskTab).view],
      restorable: true,
    }),
    registerEditorKind({
      kind: TICKET_KIND,
      component: lazyComponent(() => import("./TicketPage").then((m) => m.TicketTabPage)),
      title: (input) => (input.data as TicketTab).key,
      icon: () => "ticket",
      restorable: true,
    }),
    activatePlace(),
    registerEditorBanner({ id: "factory.task", order: 5, useBanner: usePlaceBanner, component: PlaceBanner }),
    registerActions([
      {
        id: "factory.task.open",
        title: "Open Task",
        category: "Software Factory",
        hidden: true,
        when: "projectOpen",
        run: async ({ arg }) => {
          const task = numberIn(arg);
          if (task !== null) await openTask(task);
        },
      },
      {
        // Run in a worktree's window by the frame that is about to show it.
        id: "factory.task.arrive",
        title: "Arrive at a Task",
        category: "Software Factory",
        hidden: true,
        run: async ({ arg }) => {
          const task = numberIn(arg);
          const from = textIn(arg, "from");
          if (task !== null && from) await arrive(task, from);
        },
      },
      {
        id: "factory.task.back",
        title: "Back to the Board",
        description: "Returns from a task to the whole work, or from its files to yours.",
        category: "Software Factory",
        icon: "arrow-left",
        when: "projectOpen",
        // In the editor the same key is Navigate › Back.
        keyWhen: "factoryOpen && !editorFocus",
        enabled: canGoBack,
        run: () => goBack(),
      },
      {
        id: "factory.task.worktree",
        title: "Edit There",
        category: "Software Factory",
        icon: "branch",
        when: "projectOpen",
        enabled: () => useFactory.getState().openTask !== null,
        run: async ({ arg }) => {
          const task = taskIn(arg);
          if (task === null) return;
          await editThere(task);
        },
      },
      {
        // `{ key }`: the ticket's card when the board has one, else its page alone.
        id: "factory.ticket.open",
        title: "Open Jira Ticket",
        category: "Software Factory",
        hidden: true,
        when: "projectOpen",
        run: async ({ arg }) => {
          const key = textIn(arg, "key");
          if (key) await openTicket(key);
        },
      },
      {
        id: "factory.ticket.handOver",
        title: "Hand to Team",
        description: "Makes the open Jira ticket the team's task, and opens it.",
        category: "Software Factory",
        icon: "ticket",
        when: "projectOpen",
        enabled: ({ arg }) => mirrored(taskIn(arg)),
        run: async ({ arg }) => {
          const task = taskIn(arg);
          if (task !== null && mirrored(task)) await handOver(task);
        },
      },
      {
        id: "factory.task.links",
        title: "Show Linked Work",
        description: "Shows what the open task builds on and what came out of it.",
        category: "Software Factory",
        icon: "code-link",
        when: "projectOpen",
        enabled: ({ arg }) => taskIn(arg) !== null,
        run: async ({ arg }) => {
          const task = taskIn(arg);
          if (task === null) return;
          await loadTask(task);
          await showTab({ task, view: "links" }, true);
        },
      },
      {
        id: "factory.task.history",
        title: "Show Task History",
        description: "Shows everything that happened to the open task, and what changed between its tries.",
        category: "Software Factory",
        icon: "history",
        when: "projectOpen",
        enabled: ({ arg }) => taskIn(arg) !== null,
        run: async ({ arg }) => {
          const task = taskIn(arg);
          if (task === null) return;
          await loadTask(task);
          await showTab({ task, view: "history" }, true);
        },
      },
      {
        // `{ task, letter?, against? }`, or `{ task, grant }` for what was edited under one access.
        id: "factory.task.changes",
        title: "Show What Changed",
        category: "Software Factory",
        hidden: true,
        when: "projectOpen",
        run: async ({ arg }) => {
          const task = taskIn(arg);
          if (task === null) return;
          const detail = await loadTask(task);
          const grant = detail.grants.find((g) => g.id === textIn(arg, "grant"));
          if (grant) {
            const made = candidateOf(detail, grant);
            const against = (made && beforeIt(detail, made)?.letter) ?? null;
            return showTab({ task, view: "changes", letter: made?.letter, against, grant: grant.id }, true);
          }
          const letter = textIn(arg, "letter") ?? detail.card.candidate ?? undefined;
          await showTab({ task, view: "changes", letter, against: textIn(arg, "against") }, true);
        },
      },
      {
        id: "factory.task.proof",
        title: "Open Proof",
        category: "Software Factory",
        hidden: true,
        when: "projectOpen",
        run: async ({ arg }) => {
          const proof = (arg as { proof?: Proof } | null)?.proof;
          if (!proof?.digest) return;
          const { openTask: open } = useFactory.getState();
          // What was recorded where the result runs is played there.
          if (proof.kind === "recording" && open !== null && showInPlace(open, true)) return;
          await showTab({ task: useFactory.getState().openTask ?? 0, view: "proof", proof }, true);
        },
      },
      {
        id: "factory.task.showMessage",
        title: "Show Message",
        category: "Software Factory",
        hidden: true,
        when: "projectOpen",
        run: async ({ arg }) => {
          const message = textIn(arg, "message");
          if (message) await showMessage(message, numberIn(arg));
        },
      },
      {
        id: "factory.task.decision",
        title: "Open Decision",
        category: "Software Factory",
        hidden: true,
        when: "projectOpen",
        run: async ({ arg }) => {
          const id = textIn(arg, "decision");
          const decision = useFactory.getState().factory?.decisions.find((d) => d.id === id);
          if (decision?.task != null) await openTask(decision.task);
          else if (decision) await executeAction("factory.lead.open");
        },
      },
      {
        id: "factory.task.focusMessage",
        title: "Write About the Task",
        description: "Puts the caret in the message box, about the open task.",
        category: "Software Factory",
        icon: "comment-add",
        when: "projectOpen",
        enabled: () => useFactory.getState().openTask !== null,
        run: () => writeToLead(useFactory.getState().openTask),
      },
    ]),
    // Inside a task the usual keys mean the task: go to the box, and back to where one was.
    registerKeyClaim((e, stroke) => {
      if (!inTask(e.target)) return false;
      const action = isStrokeOf("agents.focusInput", stroke)
        ? "factory.task.focusMessage"
        : isStrokeOf("navigate.back", stroke)
          ? "factory.task.back"
          : null;
      if (!action) return false;
      e.preventDefault();
      e.stopPropagation();
      void executeAction(action);
      return true;
    }),
  ];
  return () => disposers.reverse().forEach((d) => d());
}
