/** Answering one waiting decision, by the revision that was read. */
import { tx } from "@/platform/i18n";
import type { Decision, DecisionOption } from "@/platform/ipc";
import { factoryClient } from "../client";
import { loadTask, refreshFactory, useFactory } from "../store";
import { notifications } from "@/workbench/contributions";

/** `stale`: the question changed or was settled before the answer arrived, and nothing was decided. */
export type AnswerOutcome = "done" | "stale" | "failed";

async function readAgain(task: number | null) {
  await refreshFactory();
  if (task !== null && useFactory.getState().details.has(task)) await loadTask(task).catch(() => undefined);
}

export async function answerDecision(
  decision: Pick<Decision, "id" | "revision" | "task">,
  option: string,
  note: string | null = null,
): Promise<AnswerOutcome> {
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
      body: error instanceof Error ? error.message : String(error),
    });
    return "failed";
  }
}

/** The option that asks for words first ("Ask for changes"). */
export const wantsWords = (option: DecisionOption) => option.id === "changes";

const DECLINES = new Set(["decline", "stop", "no", "keepAsItIs"]);

/** What Escape answers; nothing when the question has no way to say no. */
export const declining = (options: readonly DecisionOption[]) => options.find((o) => DECLINES.has(o.id));

/** The recommendation first, declining last, the others as they were asked. */
export function inOrder(options: readonly DecisionOption[]): DecisionOption[] {
  const no = declining(options);
  const rank = (o: DecisionOption) => (o.recommended ? 0 : o === no ? 2 : 1);
  return [...options].sort((a, b) => rank(a) - rank(b));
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
