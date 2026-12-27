/**
 * The six states of anything in Azure, in the IDE's own status marks: the same shape, colour and word
 * on a card, in the band, on the map and on every page.
 */
import { tx, useTx } from "@/platform/i18n";
import type { AdoRun, AzAppSummary, AzEnvOverview, AzHealth, AzRevision } from "@/platform/ipc";
import { StatusMark, type StatusKind, type StatusMarkProps } from "@/ui";

export type AzState = "healthy" | "failing" | "waits" | "watch" | "deploying" | "notYet";

export const STATE_KINDS: Readonly<Record<AzState, StatusKind>> = {
  healthy: "done",
  failing: "failed",
  waits: "needsYou",
  watch: "stuck",
  deploying: "progress",
  notYet: "todo",
};

const WORDS: Readonly<Record<AzState, string>> = {
  healthy: "Healthy",
  failing: "Failing",
  waits: "Waits for you",
  watch: "To watch",
  deploying: "Deploying",
  notYet: "Not yet",
};

/** The state's word, translated. */
export const azStateWord = (state: AzState): string => tx(WORDS[state]);

interface MarkProps extends Omit<StatusMarkProps, "kind" | "label"> {
  state: AzState;
  /** Words instead of the state's own; alone with `iconOnly` they are its name and tooltip. */
  label?: string;
}

/** A state's mark, with its word unless `iconOnly`. */
export function Mark({ state, label, ...rest }: MarkProps) {
  // The word follows the language.
  useTx();
  return <StatusMark kind={STATE_KINDS[state]} label={label ?? azStateWord(state)} {...rest} />;
}

/** Worst first: what the person has to see before anything else. */
const RANK: readonly AzState[] = ["failing", "waits", "watch", "deploying", "healthy", "notYet"];

/** The state of a whole made of `states`; `notYet` for nothing. */
export function worst(states: Iterable<AzState>): AzState {
  let found = RANK.length - 1;
  for (const state of states) found = Math.min(found, RANK.indexOf(state));
  return RANK[found]!;
}

/** From this share of requests answered with 500 or above an environment is failing; from the next, to watch. */
export const FAILING_SHARE = 0.01;
export const WATCH_SHARE = 0.002;
/** A p95 above this is slow enough to watch. */
export const SLOW_P95_MS = 1000;

/** Of the requests of the last hour. Nothing asked is nothing wrong. */
export function healthState(health: AzHealth | null | undefined): AzState {
  if (!health) return "notYet";
  if (health.requests === 0) return "healthy";
  const share = health.failed / health.requests;
  if (share >= FAILING_SHARE) return "failing";
  if (share >= WATCH_SHARE || (health.p95Ms ?? 0) >= SLOW_P95_MS) return "watch";
  return "healthy";
}

const lower = (text: string | null | undefined) => (text ?? "").toLowerCase();

/** As Container Apps reports a revision: provisioning, running and health states. */
export function revisionState(revision: AzRevision): AzState {
  const provisioning = lower(revision.provisioningState);
  const running = lower(revision.runningState);
  if (provisioning === "failed" || running === "failed" || lower(revision.healthState) === "unhealthy")
    return "failing";
  if (provisioning === "provisioning" || provisioning === "deprovisioning") return "deploying";
  if (running === "processing" || running === "activating") return "deploying";
  if (running === "degraded") return "watch";
  if (running === "stopped" || provisioning === "deprovisioned") return "notYet";
  return "healthy";
}

/** The worst of the revisions that take traffic, or of all active ones when none says. */
export function appState(app: AzAppSummary): AzState {
  if (lower(app.runningStatus) === "stopped") return "notYet";
  const serving = app.revisions.filter((r) => r.active && r.trafficWeight > 0);
  const revisions = serving.length ? serving : app.revisions.filter((r) => r.active);
  return revisions.length ? worst(revisions.map(revisionState)) : "notYet";
}

/** The worst of its apps and of its requests. */
export function envState(env: AzEnvOverview): AzState {
  const states = env.apps.map(appState);
  if (env.health) states.push(healthState(env.health));
  return worst(states);
}

/** An Azure DevOps run as the pipelines tab shows it. */
export function runState(run: Pick<AdoRun, "status" | "result">): AzState {
  if (run.status === "inProgress" || run.status === "notStarted" || run.status === "cancelling") return "deploying";
  if (run.status === "postponed") return "waits";
  switch (run.result) {
    case "succeeded":
      return "healthy";
    case "partiallySucceeded":
      return "watch";
    case "failed":
      return "failing";
    default:
      return "notYet";
  }
}

/** "9 of 9 healthy", or "1 failing · 4 to watch": how many of `states` are in each state that counts. */
export function countsLine(states: readonly AzState[]): string {
  const total = states.length;
  const count = (state: AzState) => states.filter((s) => s === state).length;
  const healthy = count("healthy");
  if (healthy === total) return tx`${healthy} of ${total} healthy`;
  const said: string[] = [];
  const failing = count("failing");
  const waiting = count("waits");
  const watch = count("watch");
  const deploying = count("deploying");
  if (failing) said.push(tx`${failing} failing`);
  if (waiting) said.push(tx`${waiting} wait for you`);
  if (watch) said.push(tx`${watch} to watch`);
  if (deploying) said.push(tx`${deploying} deploying`);
  return said.length ? said.join(" · ") : tx`${healthy} of ${total} healthy`;
}
