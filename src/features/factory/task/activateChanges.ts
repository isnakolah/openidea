/** The Changes view of a task: its tab, what it adds to the diff viewer and its actions. */
import { createElement } from "react";
import { registerDiffViewerProvider } from "@/features/vcs/diffViewerProviders";
import { registerActions } from "@/platform/actions";
import { lazyComponent } from "@/ui";
import { askTeamAboutLine, type AskedLine } from "./askLine";
import { askAboutLineAtCaret, canAskAboutLine, changesDiffProvider } from "./changesDiff";
import { toggleByDirectory, toggleComments, toggleCoverage, toggleResolved, type ChangesAt } from "./changesView";
import { LIST_CONTEXT, onShownFile, shownFile } from "./commit/shownFile";
import { openTaskSubView, registerTaskSubView } from "./taskViews";
import { changeOf, workOf } from "./workSoFar";

const Changes = lazyComponent(() => import("./ChangesPage").then((m) => m.ChangesPage));

const isProposal = (arg: unknown): arg is { task: number; decision: string } => {
  const { task, decision } = (arg ?? {}) as { task?: unknown; decision?: unknown };
  return typeof task === "number" && typeof decision === "string";
};

const isAskedLine = (arg: unknown): arg is AskedLine => {
  const { task, path, line } = (arg ?? {}) as Partial<AskedLine>;
  return typeof task === "number" && typeof path === "string" && typeof line === "number";
};

export function activateChanges(): () => void {
  const disposers = [
    registerTaskSubView({
      id: "changes",
      count: (detail) => {
        const change = changeOf(detail, workOf(detail));
        return change && String(change.files);
      },
      render: ({ detail }) => createElement(Changes, { key: detail.card.id, detail }),
    }),
    registerDiffViewerProvider(changesDiffProvider),
    registerActions([
      {
        // `{ task, path, line }`, or the line with the caret in the shown change.
        id: "factory.changes.askAboutLine",
        title: "Ask the Team About This Line",
        description: "Puts the place of the line in the task's message box.",
        category: "Software Factory",
        icon: "comment-add",
        when: "projectOpen",
        enabled: ({ arg }) => isAskedLine(arg) || canAskAboutLine(),
        run: ({ arg }) => (isAskedLine(arg) ? askTeamAboutLine(arg) : askAboutLineAtCaret()),
      },
      {
        id: "factory.changes.toggleComments",
        title: "Show or Hide Comments in the Changes",
        description: "Shows what the team and the pull request said under the lines it is about.",
        category: "Software Factory",
        icon: "toolwindow-comments",
        when: "projectOpen",
        enabled: canAskAboutLine,
        run: toggleComments,
      },
      {
        id: "factory.changes.toggleResolved",
        title: "Show or Hide Resolved Comments in the Changes",
        description: "Shows the threads that are resolved or closed again, folded to one line.",
        category: "Software Factory",
        icon: "check",
        when: "projectOpen",
        enabled: canAskAboutLine,
        run: toggleResolved,
      },
      {
        id: "factory.changes.toggleCoverage",
        title: "Show or Hide Coverage in the Changes",
        description: "Marks which changed lines a test ran.",
        category: "Software Factory",
        icon: "toolwindow-coverage",
        when: "projectOpen",
        enabled: canAskAboutLine,
        run: toggleCoverage,
      },
      {
        id: "factory.changes.groupByDirectory",
        title: "Group by Directory",
        description: "Lists the files of each commit under their folders.",
        category: "Software Factory",
        icon: "folder",
        when: "projectOpen",
        run: toggleByDirectory,
      },
      {
        // `{ task, decision }`: the change that a question proposes, whatever else the task has.
        id: "factory.changes.proposal",
        title: "Show a Proposed Change",
        category: "Software Factory",
        hidden: true,
        when: "projectOpen",
        run: async ({ arg }) => {
          if (!isProposal(arg)) return;
          const at: ChangesAt = { decision: arg.decision };
          await openTaskSubView(arg.task, "changes", at);
        },
      },
      {
        id: "factory.changes.leaveOut",
        title: "Leave the File Out of the Commits",
        description: "Takes the shown file of a task out of its commit. It stays in the folder.",
        category: "Software Factory",
        icon: "minus",
        when: "projectOpen",
        keyWhen: LIST_CONTEXT,
        enabled: () => !!shownFile()?.leaveOut,
        run: () => onShownFile("leaveOut"),
      },
      {
        id: "factory.changes.include",
        title: "Include the File in the Commits",
        description: "Adds the shown file of a task in a commit of its own.",
        category: "Software Factory",
        icon: "plus",
        when: "projectOpen",
        keyWhen: LIST_CONTEXT,
        enabled: () => !!shownFile()?.include,
        run: () => onShownFile("include"),
      },
      {
        id: "factory.changes.moveToTask",
        title: "Move the File to Its Own Task",
        description: "Takes the shown file of a task out of its change and puts it on the board as a task of its own.",
        category: "Software Factory",
        icon: "arrow-right",
        when: "projectOpen",
        keyWhen: LIST_CONTEXT,
        enabled: () => !!shownFile()?.moveToTask,
        run: () => onShownFile("moveToTask"),
      },
      {
        id: "factory.changes.discard",
        title: "Discard the File",
        description: "Takes back what was changed in the shown file of a task, which is left out. Undo brings it back.",
        category: "Software Factory",
        icon: "revert",
        when: "projectOpen",
        keyWhen: LIST_CONTEXT,
        enabled: () => !!shownFile()?.discard,
        run: () => onShownFile("discard"),
      },
      {
        id: "factory.changes.notASecret",
        title: "Mark the File as Not a Secret",
        description: "Says that what was found in the shown file of a task is no secret, so that the file goes in.",
        category: "Software Factory",
        icon: "check",
        when: "projectOpen",
        keyWhen: LIST_CONTEXT,
        enabled: () => !!shownFile()?.notASecret,
        run: () => onShownFile("notASecret"),
      },
      {
        id: "factory.changes.editMessage",
        title: "Edit the Message of the Commit",
        description: "Changes the message of the commit that has the shown file, until it is pushed.",
        category: "Software Factory",
        icon: "edit",
        when: "projectOpen",
        keyWhen: LIST_CONTEXT,
        enabled: () => !!shownFile()?.editMessage,
        run: () => onShownFile("editMessage"),
      },
    ]),
  ];
  return () => disposers.reverse().forEach((d) => d());
}
