/** What a factory that lands by pull request shows in place of the stages: its work by ticket. */
import type { FactorySnapshot, TaskState } from "@/platform/ipc";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The board column a part stands for, and how many cards it counts. */
export interface SummaryPart {
  lane: Extract<TaskState, "building" | "review" | "done">;
  count: number;
}

/**
 * Cards being built and in review, and tasks whose version landed in the seven days before the
 * snapshot was read; parts with nothing in them are left out.
 */
export function ticketSummary(factory: Pick<FactorySnapshot, "cards" | "versions" | "host">): SummaryPart[] {
  const now = factory.host.asOfMs;
  const count = (state: TaskState) => factory.cards.filter((c) => c.state === state).length;
  const merged = new Set(
    factory.versions.filter((v) => v.task !== null && v.restores === null && now - v.atMs < WEEK_MS).map((v) => v.task),
  ).size;
  const parts: SummaryPart[] = [
    { lane: "building", count: count("building") },
    { lane: "review", count: count("review") },
    { lane: "done", count: merged },
  ];
  return parts.filter((p) => p.count > 0);
}
