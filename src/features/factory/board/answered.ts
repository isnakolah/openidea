/** What the person reads after an answer on a card, where no next question shows that it was taken. */
import { tx } from "@/platform/i18n";
import type { Decision, DecisionOption } from "@/platform/ipc";
import { notifications } from "@/workbench/contributions";
import { aboutTask, plainNames, taskName } from "../shared/names";
import { useFactory } from "../store";

/** "CRT-733: Add It. The Lead has it." `option`: as the button had it, in the person's language. */
export function sayAnswered({ id, task }: Pick<Decision, "id" | "task">, option: Pick<DecisionOption, "id" | "label">) {
  // That opens the merge and decides nothing.
  if (option.id === "open" && id.startsWith("merge-")) return;
  const answer = plainNames(option.label).replace(/[.。]$/, "");
  const about = task === null ? useFactory.getState().factory?.title : taskName(task);
  // "Allow for CRT-733 Only" names it already.
  const named = !about || aboutTask(about, answer) === answer;
  notifications().notify({
    level: "info",
    title: named ? tx`${answer}. The Lead has it.` : tx`${about}: ${answer}. The Lead has it.`,
    verbatim: true,
    userInitiated: true,
    system: false,
  });
}
