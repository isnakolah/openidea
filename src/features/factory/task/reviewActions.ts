/** Starts the review of a colleague's pull request from anywhere. */
import type { Action } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { promptInput } from "@/workbench/inputDialogs";
import { act, useFactory } from "../store";
import { openTask } from "./open";
import { pullRequestIn } from "./review";

export function reviewActions(): Action[] {
  return [
    {
      // `{ pullRequest }`, or nothing to ask for the number.
      id: "factory.review.start",
      title: "Review a Pull Request…",
      description: "The Reviewer reads a colleague's pull request and drafts comments. You pick what is sent.",
      category: "Software Factory",
      icon: "toolwindow-pull-requests",
      keywords: ["pr", "pull request", "review", "azure"],
      when: "projectOpen",
      enabled: () => !!useFactory.getState().factory,
      run: async ({ arg }) => {
        const given = (arg as { pullRequest?: unknown } | null | undefined)?.pullRequest;
        const typed =
          typeof given === "number"
            ? `${given}`
            : await promptInput({
                title: "Review a Pull Request",
                label: "Pull request number or link:",
                placeholder: "8790",
                okLabel: "Review",
                validate: (v) => (pullRequestIn(v) ? null : tx("Enter the number of a pull request, such as 8790")),
              });
        const pullRequest = typed ? pullRequestIn(typed) : null;
        if (pullRequest === null) return;
        const receipt = await act({ type: "startReview", pullRequest });
        if (receipt && receipt.task !== null) await openTask(receipt.task);
      },
    },
  ];
}
