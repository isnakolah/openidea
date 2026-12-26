/**
 * Where a ticket's merged change runs: per environment of `.openidea/azure.toml`, in promotion order,
 * the state of the pipeline stage that deploys it, since when, and the run. Read from the runs on
 * main that the merge started (by the pull request, or by its merge commit) and their timelines.
 * Pure: the store in `deliveryStore.ts` reads and caches what goes in.
 */
import { tx } from "@/platform/i18n";
import type { AdoApproval, AdoRun, AdoTimelineRecord, AzureEnvironment, TaskCard } from "@/platform/ipc";
import { clockOrDay } from "../shared/format";
import type { AzState } from "./parts/Mark";
import { checkpointsOf, failuresUnder, msOf, recordState, stagesOf, stateAt } from "./timeline";

/** What a change can be in an environment: a stage that only partly succeeded still deployed it. */
export type DeliveryState = Exclude<AzState, "watch">;

/** The pull request a finished ticket was merged by. */
export interface MergedPr {
  id: number;
  /** Known for the team's own pull requests; a Jira ticket's is matched by its number only. */
  mergeCommit: string | null;
}

/** The merged pull request of a card: the team's own, or the first completed one of its Jira ticket. */
export function mergedPullRequest(card: Pick<TaskCard, "pullRequest" | "mirror">): MergedPr | null {
  const pr = card.pullRequest;
  if (pr?.state === "merged") return { id: pr.id, mergeCommit: pr.mergeCommit };
  const theirs = card.mirror?.pullRequests.find((p) => p.status.toLowerCase() === "completed");
  return theirs ? { id: theirs.id, mergeCommit: null } : null;
}

/** Two commits are one when either is the start of the other, from 7 characters on. */
export function sameCommit(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = (a ?? "").trim().toLowerCase();
  const y = (b ?? "").trim().toLowerCase();
  return x.length >= 7 && y.length >= 7 && (x.startsWith(y) || y.startsWith(x));
}

/** The runs a merged pull request started: by its number, or by its merge commit. */
export const matchRuns = (runs: readonly AdoRun[], pr: MergedPr): AdoRun[] =>
  runs.filter((r) => r.prId === pr.id || (pr.mergeCommit !== null && sameCommit(r.sourceVersion, pr.mergeCommit)));

/**
 * The environment a stage deploys to: the one whose name its name or identifier is, or else
 * contains, case aside. The longest name wins, so that `Deploy_nonprod` is nonprod and not prod.
 */
export function envOfStage(
  stage: Pick<AdoTimelineRecord, "name" | "identifier">,
  names: readonly string[],
): string | null {
  const texts = [stage.name, stage.identifier ?? ""].map((t) => t.toLowerCase()).filter(Boolean);
  let found: string | null = null;
  for (const name of names) {
    const n = name.toLowerCase();
    if (!n) continue;
    if (texts.includes(n)) return name;
    if (texts.some((t) => t.includes(n)) && (found === null || n.length > found.length)) found = name;
  }
  return found;
}

export interface RunStage {
  record: AdoTimelineRecord;
  state: AzState;
  /** The environment it deploys to; `null` for a build or a check. */
  env: string | null;
  at: string | null;
}

export interface DeliveryRun {
  run: AdoRun;
  stages: RunStage[];
  /** Its whole timeline: the jobs and tasks of its stages. */
  records: readonly AdoTimelineRecord[];
  /** Its timeline is not known: it could not be read. */
  unread: boolean;
}

export interface EnvDelivery {
  name: string;
  label: string;
  prod: boolean;
  state: DeliveryState;
  /** Since when it is in that state; `null` while it has not got there. */
  at: string | null;
  run: AdoRun | null;
  stage: AdoTimelineRecord | null;
  /** The approvals that hold its stage. */
  gates: AdoApproval[];
  /** What failed in its stage, in Azure DevOps' words. */
  issues: string[];
}

export interface Delivery {
  pr: number;
  /** The runs it started, the newest first. */
  runs: DeliveryRun[];
  /** In promotion order. */
  envs: EnvDelivery[];
}

export interface DeliveryInput {
  pr: number;
  /** The runs it started; any order. */
  runs: readonly AdoRun[];
  /** By run; a run without one has an unread timeline. */
  timelines: ReadonlyMap<number, readonly AdoTimelineRecord[]>;
  environments: readonly Pick<AzureEnvironment, "name" | "label" | "prod">[];
  /** The approvals that wait, of the whole project. */
  approvals?: readonly AdoApproval[] | null;
}

/** Of the stages of one environment, the one that says how it stands: worst first, and not there yet before there. */
const RANK: readonly DeliveryState[] = ["failing", "waits", "deploying", "notYet", "healthy"];

const asDelivery = (state: AzState): DeliveryState => (state === "watch" ? "healthy" : state);

const queued = (run: AdoRun) => msOf(run.queuedAt) ?? 0;
const newestFirst = (a: AdoRun, b: AdoRun) => queued(b) - queued(a) || b.id - a.id;

/** The stages of a run with the state of each and the environment it deploys to. */
export function stagesOfRun(records: readonly AdoTimelineRecord[], names: readonly string[]): RunStage[] {
  return stagesOf(records).map((record) => {
    const state = recordState(record, records);
    return { record, state, env: envOfStage(record, names), at: stateAt(record, records, state) };
  });
}

/** The approvals that hold `stage` of `run`: by their checkpoint, or by the stage's name. */
function gatesOf(
  approvals: readonly AdoApproval[],
  run: AdoRun,
  stage: AdoTimelineRecord,
  records: readonly AdoTimelineRecord[],
): AdoApproval[] {
  const checkpoints = new Set(checkpointsOf(records, stage.id).map((r) => r.id.toLowerCase()));
  return approvals.filter(
    (a) =>
      a.status.toLowerCase() === "pending" &&
      (checkpoints.has(a.id.toLowerCase()) ||
        (a.runId === run.id && !!a.stageName && a.stageName.toLowerCase() === stage.name.toLowerCase())),
  );
}

export function deliveryOf(input: DeliveryInput): Delivery {
  const names = input.environments.map((e) => e.name);
  const approvals = input.approvals ?? [];
  const runs = [...input.runs].sort(newestFirst).map((run): DeliveryRun => {
    const records = input.timelines.get(run.id);
    return { run, stages: records ? stagesOfRun(records, names) : [], records: records ?? [], unread: !records };
  });
  // A newer run of the same pipeline, on the same change, stands for it.
  const current = new Map<number, DeliveryRun>();
  for (const r of runs) if (!current.has(r.run.definitionId)) current.set(r.run.definitionId, r);
  const envs = input.environments.map((env): EnvDelivery => {
    const out: EnvDelivery = {
      name: env.name,
      label: env.label || env.name.charAt(0).toUpperCase() + env.name.slice(1),
      prod: env.prod,
      state: "notYet",
      at: null,
      run: null,
      stage: null,
      gates: [],
      issues: [],
    };
    let rank = Number.POSITIVE_INFINITY;
    for (const { run, stages, records } of current.values()) {
      for (const s of stages) {
        if (s.env !== env.name) continue;
        for (const gate of gatesOf(approvals, run, s.record, records))
          if (!out.gates.some((g) => g.id === gate.id)) out.gates.push(gate);
        const state = asDelivery(s.state);
        const at = RANK.indexOf(state);
        if (at >= rank) continue;
        rank = at;
        out.state = state;
        out.at = s.at;
        out.run = run;
        out.stage = s.record;
        out.issues = state === "failing" ? failuresUnder(records, s.record.id) : [];
      }
    }
    // An approval that holds it says so, also where the timeline was read before it was asked.
    if (out.gates.length && out.state === "notYet") out.state = "waits";
    if (out.state === "waits" && out.at === null) out.at = out.gates[0]?.createdOn ?? null;
    return out;
  });
  return { pr: input.pr, runs, envs };
}

/** The furthest environment it reached: the last one where it is anything but not yet. */
export const furthestEnv = (delivery: Delivery): EnvDelivery | null =>
  delivery.envs.findLast((e) => e.state !== "notYet") ?? null;

/** What the Azure chip of a card says: where the change got to, and how it stands there. */
export interface DeliveryChip {
  /** The environment's name, as the config has it. */
  env: string;
  state: DeliveryState;
  at: string | null;
  /** It reached no environment: `env` is the first, and the state is the run's. */
  before: boolean;
  run: AdoRun | null;
}

/** `null` while no run on main is known to come from the change. */
export function chipOf(delivery: Delivery): DeliveryChip | null {
  if (!delivery.runs.length) return null;
  const furthest = furthestEnv(delivery);
  if (furthest) return { env: furthest.name, state: furthest.state, at: furthest.at, before: false, run: furthest.run };
  const first = delivery.envs[0];
  if (!first) return null;
  const { run } = delivery.runs[0]!;
  const state: DeliveryState =
    run.status === "inProgress" || run.status === "notStarted"
      ? "deploying"
      : run.status === "completed" && run.result === "failed"
        ? "failing"
        : "notYet";
  return { env: first.name, state, at: null, before: true, run };
}

const timeOf = (at: string | null): string | null => {
  const ms = msOf(at);
  return ms === null ? null : clockOrDay(ms);
};

/** The chip's tooltip and name: "Failing in nonprod since 10:41". */
export function chipText(chip: DeliveryChip): string {
  const { env } = chip;
  const time = timeOf(chip.at);
  if (chip.before) {
    const run = chip.run ? `${chip.run.definitionName} #${chip.run.id}` : "";
    if (chip.state === "failing") return tx`${run} failed before it reached ${env}`;
    if (chip.state === "deploying") return tx`${run} runs; it has not reached ${env} yet`;
    return tx`Not in ${env} yet`;
  }
  switch (chip.state) {
    case "healthy":
      return time ? tx`Healthy in ${env} since ${time}` : tx`Healthy in ${env}`;
    case "failing":
      return time ? tx`Failing in ${env} since ${time}` : tx`Failing in ${env}`;
    case "waits":
      return time
        ? tx`Waits for approval to deploy to ${env}, asked at ${time}`
        : tx`Waits for approval to deploy to ${env}`;
    case "deploying":
      return tx`Deploying to ${env}`;
    case "notYet":
      return tx`Not in ${env} yet`;
  }
}
