/** A task's tab with its pages, and the actions that go there and back. */
import { createElement } from "react";
import { worded } from "../shared/hostWords";
import { proofName } from "../shared/proof-name";
import { registerActions, executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { Proof } from "@/platform/ipc";
import { bindingsFor, normalizeBinding, registerKeyClaim } from "@/platform/keymap";
import { lazyComponent } from "@/ui";
import {
  maybeEditorService,
  registerEditorBanner,
  registerEditorKind,
  type EditorInput,
} from "@/workbench/contributions";
import { isKept, seeRunning } from "../board/quickRun";
import { writeToLead } from "../place/Conversation";
import { activatePlace } from "../place/source";
import { taskName, taskTitle } from "../shared/names";
import { loadTask, useFactory } from "../store";
import { activityActions } from "./activityActions";
import { focusBox } from "./activityState";
import { PlaceBanner, usePlaceBanner } from "./banner";
import { activateChanges } from "./activateChanges";
import { activateChecks } from "./checksActions";
import { tallyOf } from "./checksModel";
import { openMerge, restartTask } from "./doing";
import { showInPlace } from "./surface";
import { activateFlows } from "./flowsView";
import { registerTaskPlaceItems } from "./placeItems";
import { activateUsage } from "./usageActions";
import { arrive, canGoBack, editThere, goBack, openTask, showMessage, showTab, type FilePlace } from "./open";
import { beforeIt, candidateOf, TASK_KIND, TICKET_KIND, type TaskTab, type TicketTab } from "./places";
import { usePickedProof } from "./proof";
import { openTaskSubView, registerTaskSubView } from "./taskViews";
import { handOver, moveTicketTo, openTicket, ticketTitle } from "./ticket";
import { reviewActions } from "./reviewActions";

const numberIn = (arg: unknown, key = "task"): number | null => {
  const value = typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>)[key] : arg;
  return typeof value === "number" && Number.isInteger(value) ? value : null;
};
const textIn = (arg: unknown, key: string): string | null => {
  const value = typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>)[key] : null;
  return typeof value === "string" ? value : null;
};
/** `file: { path, line, col }`: where to go on in a task's own files. */
const fileIn = (arg: unknown): FilePlace | null => {
  const file = typeof arg === "object" && arg !== null ? (arg as { file?: unknown }).file : null;
  const path = textIn(file, "path");
  return path ? { path, line: numberIn(file, "line") ?? 0, col: numberIn(file, "col") ?? 0 } : null;
};
/** The task named by the call, or the open one. */
const taskIn = (arg: unknown) => numberIn(arg) ?? useFactory.getState().openTask;

const mirrored = (task: number | null) => !!useFactory.getState().factory?.cards.find((c) => c.id === task)?.mirror;

function titleOf(input: EditorInput): string {
  const { task, proof } = input.data as TaskTab;
  if (!task) return proof ? worded(proofName(proof)) : tx("Proof");
  const { details, factory } = useFactory.getState();
  const card = details.get(task)?.card ?? factory?.cards.find((c) => c.id === task);
  return card ? taskTitle(card) : taskName(task, factory);
}

const ChecksPage = lazyComponent(() => import("./ChecksPage").then((m) => m.ChecksPage));

/** Whether the keyboard is in a task's page, not in a file of its worktree. */
const inTask = (target: EventTarget | null) =>
  target instanceof Element &&
  !target.closest(".cm-editor") &&
  (!!target.closest("[data-factory-task]") ||
    // The tab around the page, or nothing at all while a task's page is what shows.
    (target.matches("body, [data-editor-area], [data-editor-focus]") &&
      [TASK_KIND, TICKET_KIND].includes(maybeEditorService()?.activeInput?.()?.kind ?? "")));

const isStrokeOf = (action: string, stroke: string) => bindingsFor(action).some((b) => normalizeBinding(b) === stroke);

export function activateTask(): () => void {
  const disposers = [
    registerEditorKind({
      kind: TASK_KIND,
      component: lazyComponent(() => import("./TaskPage").then((m) => m.TaskPage)),
      title: titleOf,
      icon: (input) => {
        const { task } = input.data as TaskTab;
        return mirrored(task) ? "ticket" : task ? "people" : "image";
      },
      restorable: true,
    }),
    registerTaskSubView({
      id: "checks",
      count: (detail) => {
        if (detail.card.quick) return null;
        const { passed, total } = tallyOf(detail);
        return total ? `${passed}/${total}` : null;
      },
      failed: (detail) => tallyOf(detail).failed > 0,
      render: (props) => createElement(ChecksPage, props),
    }),
    activateChecks(),
    registerEditorKind({
      kind: TICKET_KIND,
      component: lazyComponent(() => import("./TicketPage").then((m) => m.TicketTabPage)),
      title: (input) => ticketTitle((input.data as TicketTab).key),
      icon: () => "ticket",
      restorable: true,
    }),
    activatePlace(),
    registerTaskPlaceItems(),
    activateChanges(),
    // Where the file path stands for a file.
    activateFlows(),
    activateUsage(),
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
          if (task !== null && from) await arrive(task, from, { merge: textIn(arg, "merge"), file: fileIn(arg) });
        },
      },
      {
        id: "factory.task.back",
        title: "Back to the Board",
        description:
          "Returns from a page of a task to the task, from there to the whole work, or from its files to yours.",
        category: "Software Factory",
        icon: "arrow-left",
        when: "projectOpen",
        // In the editor the same key is Navigate › Back.
        keyWhen: "factoryOpen && !editorFocus",
        enabled: canGoBack,
        // `{ files: true }`: to your files, whatever page of the task is open.
        run: ({ arg }) => goBack((arg as { files?: boolean } | null)?.files === true),
      },
      {
        id: "factory.task.worktree",
        title: "Edit There",
        category: "Software Factory",
        icon: "branch",
        when: "projectOpen",
        enabled: ({ arg }) => taskIn(arg) !== null,
        run: async ({ arg }) => {
          const task = taskIn(arg);
          if (task === null) return;
          await editThere(task, { file: fileIn(arg) });
        },
      },
      {
        // `{ key }` or the key alone: the page of its card when it has one, else a page of its own.
        id: "factory.ticket.open",
        title: "Open Jira Ticket",
        category: "Software Factory",
        hidden: true,
        when: "projectOpen",
        run: async ({ arg }) => {
          const key = typeof arg === "string" ? arg : textIn(arg, "key");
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
        title: "Show Task Activity",
        description: "Shows everything that happened to the open task.",
        category: "Software Factory",
        icon: "history",
        when: "projectOpen",
        enabled: ({ arg }) => taskIn(arg) !== null,
        run: async ({ arg }) => {
          const task = taskIn(arg);
          if (task !== null) await openTaskSubView(task, null);
        },
      },
      {
        // `{ task, letter?, against?, path? }`, or `{ task, grant }` for what was edited under one access.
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
            const { id, target } = grant;
            return openTaskSubView(task, "changes", { letter: made?.letter, against, grant: id, path: target });
          }
          const letter = textIn(arg, "letter") ?? detail.card.candidate ?? undefined;
          const path = textIn(arg, "path") ?? undefined;
          await openTaskSubView(task, "changes", { letter, against: textIn(arg, "against"), path });
        },
      },
      {
        // `{ task, question? }`: with the question it was asked from, the keyboard goes on at its first answer.
        id: "factory.task.seeRunning",
        title: "See It Running",
        description: "Runs what the open quick task built, from its own folder. Where nothing runs, its changes open.",
        category: "Software Factory",
        icon: "run",
        when: "projectOpen",
        enabled: ({ arg }) => {
          const card = useFactory.getState().factory?.cards.find((c) => c.id === taskIn(arg));
          return !!card?.quick && (card.state === "needsYou" || isKept(card));
        },
        run: async ({ arg }) => {
          const task = taskIn(arg);
          if (task !== null) await seeRunning(task, textIn(arg, "question"));
        },
      },
      {
        id: "factory.task.restart",
        title: "Restart It Now",
        description: "Ends the turn of whoever does not answer; the task goes on from its last saved step.",
        category: "Software Factory",
        icon: "restart",
        when: "projectOpen",
        enabled: ({ arg }) => taskIn(arg) !== null,
        run: async ({ arg }) => {
          const task = taskIn(arg);
          if (task !== null) await restartTask(task);
        },
      },
      {
        id: "factory.task.merge",
        title: "Open the Merge",
        description: "Brings the open task together with its branch, in the task's own files.",
        category: "Software Factory",
        icon: "git-merge",
        when: "projectOpen",
        enabled: ({ arg }) => !!useFactory.getState().details.get(taskIn(arg) ?? 0)?.conflict,
        run: async ({ arg }) => {
          const task = taskIn(arg);
          if (task !== null) await openMerge(task);
        },
      },
      {
        // `{ task, to }`: the ticket moves to status `to`. Only from the person's click.
        id: "factory.task.moveTicket",
        title: "Move the Ticket",
        category: "Software Factory",
        hidden: true,
        when: "projectOpen",
        run: async ({ arg }) => {
          const task = taskIn(arg);
          const to = textIn(arg, "to");
          const key = task === null ? undefined : useFactory.getState().details.get(task)?.ticket?.key;
          if (key && to) await moveTicketTo(key, to);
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
          // Evidence of a check is shown with that check.
          const detail = open === null ? undefined : useFactory.getState().details.get(open);
          const check = detail?.checks.find((c) => c.proof.some((p) => p.digest === proof.digest));
          if (open !== null && check) {
            usePickedProof.setState({ digest: proof.digest });
            return openTaskSubView(open, "checks", { check: check.id });
          }
          await showTab({ task: open ?? 0, view: "proof", proof }, true);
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
        run: () => {
          const task = useFactory.getState().openTask;
          if (task === null || !focusBox(task)) writeToLead(task);
        },
      },
      ...reviewActions(),
      ...activityActions(),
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
