/** What the person reads after an answer on a card, where no next question shows that it was taken. */
import { tx } from "@/platform/i18n";
import type { Decision, DecisionOption } from "@/platform/ipc";
import { notifications } from "@/workbench/contributions";
import { aboutTask, plainNames, taskName } from "../shared/names";
import { useFactory } from "../store";

/**
 * "ORD-733: Add It. The Lead has it." `option`: as the button had it, in the person's language. `quick`: a quick task
 * asked, which no Lead is told of, so what the answer does is said instead.
 */
export function sayAnswered(
  { id, task }: Pick<Decision, "id" | "task">,
  option: Pick<DecisionOption, "id" | "label"> & Partial<Pick<DecisionOption, "detail">>,
  quick = false,
) {
  // That opens the merge and decides nothing.
  if (option.id === "open" && id.startsWith("merge-")) return;
  // Said once its branch and folder are gone, with the Undo.
  if (quick && option.id === "drop") return;
  const answer = plainNames(option.label).replace(/[.。]$/, "");
  const about = task === null ? useFactory.getState().factory?.title : taskName(task);
  // "Allow for ORD-733 Only" names it already.
  const named = !about || aboutTask(about, answer) === answer;
  notifications().notify({
    level: "info",
    ...(quick
      ? { title: named ? answer : `${about}: ${answer}`, body: option.detail ? plainNames(option.detail) : undefined }
      : { title: named ? tx`${answer}. The Lead has it.` : tx`${about}: ${answer}. The Lead has it.` }),
    verbatim: true,
    userInitiated: true,
    system: false,
  });
}
