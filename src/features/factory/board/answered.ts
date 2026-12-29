/** What the person reads after an answer on a card, where no next question shows that it was taken. */
import { tx } from "@/platform/i18n";
import type { Decision, DecisionOption } from "@/platform/ipc";
import { notifications } from "@/workbench/contributions";
import { aboutTask, plainNames, taskName } from "../shared/names";
import { useFactory } from "../store";
import { landsIn } from "./model";
import { cardOf } from "./quickRun";

type Asked = Pick<Decision, "id" | "task"> & Partial<Pick<Decision, "kind">>;
type Option = Pick<DecisionOption, "id" | "label">;

/** "#56: Keep. It is on its way into main." No Lead is told of a quick task, unless it is to be tested properly. */
function quickly(task: number | null, about: string, answer: string, option: string): string {
  if (option === "keep") {
    const { factory } = useFactory.getState();
    const card = cardOf(task);
    const branch = (factory && card && landsIn(card, factory)) ?? "main";
    return tx`${about}: ${answer}. It is on its way into ${branch}.`;
  }
  if (option === "test") return tx`${about}: ${answer}. The Lead writes its checks first.`;
  return tx`${about}: ${answer}. The Builder goes on with it.`;
}

/**
 * "ORD-733: Add It. The Lead has it." `option`: as the button had it, in the person's language. `quick`: it is
 * about a quick task, whoever asked.
 */
export function sayAnswered({ id, task, kind }: Asked, option: Option, quick = false) {
  // That opens the merge and decides nothing.
  if (option.id === "open" && id.startsWith("merge-")) return;
  // Said once its branch and folder are gone, with the Undo.
  if (quick && option.id === "drop") return;
  // Nobody goes on then, and the card says so itself.
  if (quick && (option.id === "stop" || option.id === "decline" || kind === "publish")) return;
  const answer = plainNames(option.label).replace(/[.。]$/, "");
  const about = task === null ? useFactory.getState().factory?.title : taskName(task);
  // "Allow for ORD-733 Only" names it already.
  const named = !about || aboutTask(about, answer) === answer;
  notifications().notify({
    level: "info",
    title:
      quick && about
        ? quickly(task, about, answer, option.id)
        : named
          ? tx`${answer}. The Lead has it.`
          : tx`${about}: ${answer}. The Lead has it.`,
    verbatim: true,
    userInitiated: true,
    system: false,
  });
}
