/** Where the person is needed on one task. */
import { tx } from "@/platform/i18n";
import type { Decision, FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { isFixed, waitingDecisions } from "../board/model";
import { openNeed } from "./NeedsBadge";
import { inOneVoice } from "./voice";

export interface Need {
  key: string;
  text: string;
  /** What it holds up, or that it holds up nothing. */
  sub: string;
  blocking: boolean;
  tip: string;
  /** `run` opens a popover. */
  popup: boolean;
  run(anchor: HTMLElement): void;
}

/** The task that stands still until `decision` is answered; the team goes on with the others meanwhile. */
function heldBy(decision: Decision, task: number, working: boolean): number | null {
  if (decision.blocks.includes(task) || !working) return task;
  return decision.blocks[0] ?? null;
}

/**
 * Most urgent first: what holds work up, then the rest, each oldest first. The record knows no
 * other thing that waits for the person on a task than its decisions.
 */
export function needsOf(factory: FactorySnapshot, task: number, detail?: TaskDetail | null): Need[] {
  if (isFixed(factory)) return [];
  const { decisions } = factory;
  const more = detail?.card.id === task ? detail.decisions.filter((d) => !decisions.some((o) => o.id === d.id)) : [];
  const card = [...factory.cards, ...factory.setAside].find((c) => c.id === task) ?? detail?.card;
  const working = card?.state === "building" || card?.state === "testing";
  const needs = waitingDecisions({ decisions: [...decisions, ...more] })
    .filter((d) => d.task === task)
    .map((d): Need => {
      const held = heldBy(d, task, working);
      return {
        key: d.id,
        text: inOneVoice(d.question),
        sub: held === null ? tx("Not blocking") : tx`Blocks #${held} until you answer`,
        blocking: held !== null,
        tip: tx("Answer it here"),
        popup: true,
        run: (anchor) => openNeed(d, anchor),
      };
    });
  return [...needs.filter((n) => n.blocking), ...needs.filter((n) => !n.blocking)];
}
