/** The Changes view of a task: its tab, what it adds to the diff viewer and its actions. */
import { createElement } from "react";
import { registerDiffViewerProvider } from "@/features/vcs/diffViewerProviders";
import { registerActions } from "@/platform/actions";
import { lazyComponent } from "@/ui";
import { askTeamAboutLine, type AskedLine } from "./askLine";
import { askAboutLineAtCaret, canAskAboutLine, changesDiffProvider } from "./changesDiff";
import { toggleComments, toggleCoverage, toggleResolved } from "./changesView";
import { currentCandidate } from "./places";
import { registerTaskSubView } from "./taskViews";
import { workOf } from "./workSoFar";

const Changes = lazyComponent(() => import("./ChangesPage").then((m) => m.ChangesPage));

const isAskedLine = (arg: unknown): arg is AskedLine => {
  const { task, path, line } = (arg ?? {}) as Partial<AskedLine>;
  return typeof task === "number" && typeof path === "string" && typeof line === "number";
};

export function activateChanges(): () => void {
  const disposers = [
    registerTaskSubView({
      id: "changes",
      count: (detail) => {
        const files = currentCandidate(detail)?.files ?? workOf(detail)?.files.length;
        return files === undefined ? null : String(files);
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
    ]),
  ];
  return () => disposers.reverse().forEach((d) => d());
}
