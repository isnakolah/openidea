/**
 * A run's timeline as Azure DevOps sends it, a flat list of records, read as the tree it is: stages,
 * the jobs in them, the tasks of a job, and the checkpoints (approvals, checks) a stage waits at.
 */
import { tx } from "@/platform/i18n";
import type { AdoTimelineRecord } from "@/platform/ipc";
import { duration } from "../shared/format";
import type { AzState } from "./parts/Mark";

type Rec = AdoTimelineRecord;

const sameId = (a: string | null | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase();

const byOrder = (a: Rec, b: Rec) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER);

/** The records right under `id`, in their order. */
export const childrenOf = (records: readonly Rec[], id: string): Rec[] =>
  records.filter((r) => sameId(r.parentId, id)).sort(byOrder);

/** Everything under `id`, in the order of the tree: a phase, then its jobs, then their tasks. */
export function descendantsOf(records: readonly Rec[], id: string): Rec[] {
  const out: Rec[] = [];
  const seen = new Set<string>([id.toLowerCase()]);
  const walk = (at: string) => {
    for (const child of childrenOf(records, at)) {
      const key = child.id.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(child);
      walk(child.id);
    }
  };
  walk(id);
  return out;
}

/** The stages of a run, in their order. */
export const stagesOf = (records: readonly Rec[]): Rec[] => records.filter((r) => r.kind === "stage").sort(byOrder);

/** The jobs of a stage, through its phases. */
export const jobsOf = (records: readonly Rec[], stageId: string): Rec[] =>
  descendantsOf(records, stageId).filter((r) => r.kind === "job");

/** The steps of a job. */
export const tasksOf = (records: readonly Rec[], jobId: string): Rec[] =>
  childrenOf(records, jobId).filter((r) => r.kind === "task");

/** The approval or check that `record` waits at now: itself, or one under it. */
export function waitingCheckpoint(record: Rec, records: readonly Rec[]): Rec | null {
  if (record.kind === "checkpoint" && record.state === "inProgress") return record;
  return descendantsOf(records, record.id).find((r) => r.kind === "checkpoint" && r.state === "inProgress") ?? null;
}

/** The checkpoints under a stage: the ids of its approvals are theirs. */
export const checkpointsOf = (records: readonly Rec[], stageId: string): Rec[] =>
  descendantsOf(records, stageId).filter((r) => r.kind === "checkpoint");

/** How a stage, job, task or checkpoint stands, in the six states. */
export function recordState(record: Rec, records: readonly Rec[]): AzState {
  if (record.state === "completed") {
    switch (record.result) {
      case "succeeded":
        return "healthy";
      case "partiallySucceeded":
        return "watch";
      case "failed":
        return "failing";
      // Cancelled or skipped: it did not get there.
      default:
        return "notYet";
    }
  }
  if (waitingCheckpoint(record, records)) return "waits";
  return record.state === "inProgress" ? "deploying" : "notYet";
}

/** Since when `record` is in `state`, as Azure DevOps wrote it; `null` while it has not begun. */
export function stateAt(record: Rec, records: readonly Rec[], state: AzState): string | null {
  switch (state) {
    case "healthy":
    case "watch":
    case "failing":
      return record.finishedAt ?? record.startedAt;
    case "waits":
      return waitingCheckpoint(record, records)?.startedAt ?? record.startedAt;
    case "deploying":
      return record.startedAt;
    case "notYet":
      return null;
  }
}

/** The milliseconds of an RFC 3339 time; `null` for none or one that does not read. */
export function msOf(at: string | null | undefined): number | null {
  if (!at) return null;
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? ms : null;
}

/** "42 s", "3 min": how long something took, or has taken by `now`. */
export function took(from: string | null, to: string | null, now: number): string | null {
  const start = msOf(from);
  if (start === null) return null;
  const ms = Math.max(0, (msOf(to) ?? now) - start);
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? tx`${seconds} s` : duration(ms);
}

/** The first 7 characters of a commit, as Azure DevOps shows it. */
export const shortCommit = (commit: string): string => commit.slice(0, 7);

/** The messages of what failed under `id`, the first `most` of them. */
export function failuresUnder(records: readonly Rec[], id: string, most = 3): string[] {
  const out: string[] = [];
  for (const r of descendantsOf(records, id)) {
    if (r.result !== "failed") continue;
    for (const issue of r.issues) if (!out.includes(issue)) out.push(issue);
    if (out.length >= most) break;
  }
  return out.slice(0, most);
}
