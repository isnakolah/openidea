/** Answering one waiting decision, by the revision that was read. */
import { executeAction } from "@/platform/actions";
import { t, tx } from "@/platform/i18n";
import type { Decision, DecisionOption } from "@/platform/ipc";
import { stopStarted } from "../board/browserRun";
import { factoryClient } from "../client";
import { leadsToPage, showAsked } from "../task/brief/open";
import { loadTask, refreshFactory, useFactory } from "../store";
import { notifications } from "@/workbench/contributions";
import { worded } from "./hostWords";
import { plainNames, taskName } from "./names";

/** `stale`: the question changed or was settled before the answer arrived, and nothing was decided. */
export type AnswerOutcome = "done" | "stale" | "failed" | "opened";

async function readAgain(task: number | null) {
  await refreshFactory();
  if (task !== null && useFactory.getState().details.has(task)) await loadTask(task).catch(() => undefined);
}

export async function answerDecision(
  decision: Pick<Decision, "id" | "revision" | "task"> & Partial<Pick<Decision, "kind">>,
  option: string,
  note: string | null = null,
): Promise<AnswerOutcome> {
  // Opening the merge decides nothing: the question waits until the person says that it is done.
  if (option === "open" && decision.id.startsWith("merge-") && decision.task !== null) {
    await executeAction("factory.task.merge", { task: decision.task });
    return "done";
  }
  // What is asked is read on the page of the task, and approved with it.
  if (decision.task !== null && leadsToPage(decision, option)) {
    await showAsked(decision.task);
    return "opened";
  }
  // Its folder goes with it, and what runs there would hold on to it.
  if (option === "drop" && decision.task !== null) await stopStarted(decision.task);
  try {
    await factoryClient().act({ type: "decide", decision: decision.id, revision: decision.revision, option, note });
    await readAgain(decision.task);
    return "done";
  } catch (error) {
    await readAgain(decision.task);
    const now = useFactory.getState().factory?.decisions.find((d) => d.id === decision.id);
    if (now?.state !== "waiting" || now.revision !== decision.revision) return "stale";
    notifications().notify({
      level: "error",
      title: tx("Your answer was not recorded"),
      body: plainNames(worded(error instanceof Error ? error.message : String(error))),
    });
    return "failed";
  }
}

/** The option that asks for words first ("Ask for Changes"). */
export const wantsWords = (option: DecisionOption) => option.id === "changes";

const DECLINES = new Set(["decline", "stop", "no", "keepAsItIs"]);

/** What Escape answers; nothing when the question has no way to say no. */
export const declining = (options: readonly DecisionOption[]) => options.find((o) => DECLINES.has(o.id));

/** An answer as the person reads it. The factory's own are in English; an agent's stay as it wrote them. */
export function answerWord(label: string): string {
  // Questions from before the answer had the name of the action.
  if (label === "Set It Aside") return tx("Set Aside");
  if (label === "Open Pull Request") return t("factory.answer.openPullRequest");
  const only = /^Allow for #(\d+) Only$/.exec(label);
  if (only) return tx`Allow for ${taskName(Number(only[1]))} Only`;
  const more = /^Raise to (.+)$/.exec(label);
  if (more) return tx`Raise to ${more[1]}`;
  const known = tx(label);
  // One with the name of a repository in it.
  const said = known === label ? worded(label) : known;
  const side = said === label && /^Take (\S+)$/.exec(label);
  return side ? tx`Take ${side[1]}` : said;
}

function answerDetail(detail: string): string {
  const branch = /^The Builder keeps what (\S+) has, wherever both changed the same lines\.$/.exec(detail);
  return branch
    ? tx`The Builder keeps what ${branch[1]} has, wherever both changed the same lines.`
    : worded(tx(detail));
}

/** The recommendation first, declining last, the others as they were asked; in the person's language. */
export function inOrder(options: readonly DecisionOption[]): DecisionOption[] {
  const no = declining(options);
  const rank = (o: DecisionOption) => (o.recommended ? 0 : o === no ? 2 : 1);
  return [...options]
    .sort((a, b) => rank(a) - rank(b))
    .map((o) => ({ ...o, label: answerWord(o.label), detail: o.detail && answerDetail(o.detail) }));
}

export type DockKey = { type: "choose"; option: DecisionOption } | null;

/** What a key means to the dock that shows `options` in this order. */
export function dockKey(key: string, options: readonly DecisionOption[]): DockKey {
  if (key === "Enter") {
    const option = options.find((o) => o.recommended);
    return option ? { type: "choose", option } : null;
  }
  if (key === "Escape") {
    const option = declining(options);
    return option ? { type: "choose", option } : null;
  }
  const option = /^[1-9]$/.test(key) ? options[Number(key) - 1] : undefined;
  return option ? { type: "choose", option } : null;
}
