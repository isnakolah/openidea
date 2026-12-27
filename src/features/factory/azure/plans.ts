/**
 * Every change the Azure view can make, as the exact `az` command that makes it. Looking is free;
 * a change is shown first (`parts/Confirm.tsx`) and runs in the IDE's terminal, as the person, only
 * after they said yes. The host has no command that writes to Azure. These builders are pure: ids
 * and times come in as arguments.
 */
import { tx } from "@/platform/i18n";
import type { AdoApproval, AzFiredAlert, AzRole } from "@/platform/ipc";

export interface AzPlan {
  program: "az";
  args: string[];
  /** The command as one line to read and copy; a secret value shows as dots. */
  display: string;
  /** What it does, in one sentence. */
  summary: string;
  /** The command that takes it back, where there is one. */
  undo?: string;
}

const SAFE = /^[A-Za-z0-9_@%+=:,./-]+$/;

/** An argument as a POSIX shell reads it back. */
export function quoteArg(arg: string): string {
  return arg !== "" && SAFE.test(arg) ? arg : `'${arg.replace(/'/g, "'\\''")}'`;
}

/** What a secret value shows as; it stands for the value and is never quoted. */
const HIDDEN = "••••••";

export const commandLine = (program: string, args: readonly string[]): string =>
  [program, ...args].map((arg) => (arg === HIDDEN ? arg : quoteArg(arg))).join(" ");

function planOf(args: string[], summary: string, extra: { shown?: string[]; undo?: string } = {}): AzPlan {
  return {
    program: "az",
    args,
    display: commandLine("az", extra.shown ?? args),
    summary,
    ...(extra.undo !== undefined && { undo: extra.undo }),
  };
}

const subscriptionArgs = (subscription?: string | null) => (subscription ? ["--subscription", subscription] : []);
const labelArgs = (label?: string | null) => (label ? ["--label", label] : []);

// Signing in

/** Signs the Azure CLI in again, so that its tokens carry roles and groups activated since. */
export function azLogin(tenant?: string | null): AzPlan {
  return planOf(["login", ...(tenant ? ["--tenant", tenant] : [])], tx("Sign in to Azure again"));
}

// Container Apps

export interface AppTarget {
  app: string;
  resourceGroup: string;
  subscription?: string | null;
}

export interface RevisionWeight {
  revision: string;
  weight: number;
}

const appArgs = ({ app, resourceGroup }: AppTarget) => ["--name", app, "--resource-group", resourceGroup];

function trafficArgs(target: AppTarget, weights: readonly RevisionWeight[]): string[] {
  if (!weights.length) throw new Error("A traffic split needs at least one revision");
  if (weights.some((w) => !Number.isInteger(w.weight) || w.weight < 0 || w.weight > 100))
    throw new Error("Traffic weights are whole numbers from 0 to 100");
  if (weights.reduce((sum, w) => sum + w.weight, 0) !== 100) throw new Error("Traffic weights must add up to 100");
  return [
    "containerapp",
    "ingress",
    "traffic",
    "set",
    ...appArgs(target),
    "--revision-weight",
    ...weights.map((w) => `${w.revision}=${w.weight}`),
    ...subscriptionArgs(target.subscription),
  ];
}

const splitText = (weights: readonly RevisionWeight[]) => weights.map((w) => `${w.revision} ${w.weight}%`).join(", ");

/** Splits the app's traffic over its revisions; `before`, the split now, is how to take it back. */
export function trafficSet(
  target: AppTarget,
  weights: readonly RevisionWeight[],
  before?: readonly RevisionWeight[],
): AzPlan {
  return planOf(trafficArgs(target, weights), tx`Send the traffic of ${target.app} to ${splitText(weights)}`, {
    undo: before?.length ? commandLine("az", trafficArgs(target, before)) : undefined,
  });
}

export function revisionRestart(target: AppTarget, revision: string): AzPlan {
  return planOf(
    [
      "containerapp",
      "revision",
      "restart",
      ...appArgs(target),
      "--revision",
      revision,
      ...subscriptionArgs(target.subscription),
    ],
    tx`Restart revision ${revision} of ${target.app}`,
  );
}

// App Configuration

export interface ConfigTarget {
  /** The App Configuration store's name. */
  store: string;
  key: string;
  label?: string | null;
  subscription?: string | null;
}

const keyArgs = (target: ConfigTarget) => ["--name", target.store, "--key", target.key, ...labelArgs(target.label)];
const tailArgs = (target: ConfigTarget) => ["--auth-mode", "login", "--yes", ...subscriptionArgs(target.subscription)];

const keyName = ({ key, label }: ConfigTarget) => (label ? `${key} (${label})` : key);

export interface ConfigSet extends ConfigTarget {
  value: string;
  /** Shown as dots: the key or its content type looks secret. */
  secret?: boolean;
  /** The value now: `null` when the key is not there yet. Gives the plan its undo, unless it is secret. */
  previous?: { value: string | null; secret?: boolean };
}

export function configSet(change: ConfigSet): AzPlan {
  const head = ["appconfig", "kv", "set", ...keyArgs(change)];
  const args = [...head, "--value", change.value, ...tailArgs(change)];
  const shown = change.secret ? [...head, "--value", HIDDEN, ...tailArgs(change)] : undefined;
  const { previous } = change;
  let undo: string | undefined;
  if (previous && previous.value === null)
    undo = commandLine("az", ["appconfig", "kv", "delete", ...keyArgs(change), ...tailArgs(change)]);
  else if (previous && previous.value !== null && !previous.secret && !change.secret)
    undo = commandLine("az", [...head, "--value", previous.value, ...tailArgs(change)]);
  return planOf(args, tx`Set ${keyName(change)} in ${change.store}`, { shown, undo });
}

/** Puts a key back to the value it had at `at` (RFC 3339), as App Configuration kept it. */
export function configRestore(target: ConfigTarget & { at: string; atText?: string }): AzPlan {
  return planOf(
    [
      "appconfig",
      "kv",
      "restore",
      "--name",
      target.store,
      "--datetime",
      target.at,
      "--key",
      target.key,
      ...labelArgs(target.label),
      ...tailArgs(target),
    ],
    tx`Restore ${keyName(target)} in ${target.store} to its value of ${target.atText ?? target.at}`,
  );
}

// Privileged Identity Management

export type PimRole = Pick<
  AzRole,
  "scope" | "scopeName" | "roleName" | "roleDefinitionId" | "principalId" | "eligibilityScheduleId"
>;

const PIM_API = "2020-10-01";

/** The justification of a request, by the config's `pim.reason` ("{ticket} · {action}"); without a ticket its part goes. */
export function pimReason(template: string, ticket: string | null, action: string): string {
  return template
    .replace(/\{ticket\}/g, ticket ?? "")
    .replace(/\{action\}/g, action)
    .replace(/^[\s·:,–-]+|[\s·:,–-]+$/g, "");
}

/** `PT2H`, or `PT90M` for an hour and a half. */
export function isoHours(hours: number): string {
  if (!(hours > 0)) throw new Error("A role is activated for more than no time");
  return Number.isInteger(hours) ? `PT${hours}H` : `PT${Math.round(hours * 60)}M`;
}

function pimRequest(role: PimRole, requestName: string, properties: Record<string, unknown>, summary: string): AzPlan {
  const scope = role.scope.startsWith("/") ? role.scope : `/${role.scope}`;
  const url = `https://management.azure.com${scope}/providers/Microsoft.Authorization/roleAssignmentScheduleRequests/${requestName}?api-version=${PIM_API}`;
  const body = JSON.stringify({
    properties: { principalId: role.principalId, roleDefinitionId: role.roleDefinitionId, ...properties },
  });
  return planOf(["rest", "--method", "put", "--url", url, "--body", body], summary);
}

interface PimTime {
  /** A new GUID: the name of the request. */
  requestName: string;
  hours: number;
  justification: string;
}

const timed = (role: PimRole, requestType: string, { hours, justification }: PimTime) => ({
  requestType,
  ...(role.eligibilityScheduleId ? { linkedRoleEligibilityScheduleId: role.eligibilityScheduleId } : {}),
  justification,
  scheduleInfo: { expiration: { type: "AfterDuration", duration: isoHours(hours) } },
});

export function pimActivate(role: PimRole, time: PimTime): AzPlan {
  return pimRequest(
    role,
    time.requestName,
    timed(role, "SelfActivate", time),
    tx`Activate ${role.roleName} on ${role.scopeName} for ${time.hours} h`,
  );
}

export function pimExtend(role: PimRole, time: PimTime): AzPlan {
  return pimRequest(
    role,
    time.requestName,
    timed(role, "SelfExtend", time),
    tx`Extend ${role.roleName} on ${role.scopeName} by ${time.hours} h`,
  );
}

export function pimDeactivate(
  role: PimRole,
  { requestName, justification }: { requestName: string; justification?: string },
): AzPlan {
  return pimRequest(
    role,
    requestName,
    { requestType: "SelfDeactivate", ...(justification ? { justification } : {}) },
    tx`Deactivate ${role.roleName} on ${role.scopeName}`,
  );
}

// Alerts

const ALERTS_API = "2019-05-05-preview";

type AlertState = "New" | "Acknowledged" | "Closed";

const changeStateArgs = (alert: Pick<AzFiredAlert, "id">, state: AlertState) => [
  "rest",
  "--method",
  "post",
  "--url",
  `https://management.azure.com${alert.id}/changestate?api-version=${ALERTS_API}&newState=${state}`,
];

export function alertAcknowledge(alert: Pick<AzFiredAlert, "id" | "name">): AzPlan {
  return planOf(changeStateArgs(alert, "Acknowledged"), tx`Acknowledge the alert ${alert.name}`, {
    undo: commandLine("az", changeStateArgs(alert, "New")),
  });
}

export function alertClose(alert: Pick<AzFiredAlert, "id" | "name">): AzPlan {
  return planOf(changeStateArgs(alert, "Closed"), tx`Close the alert ${alert.name}`, {
    undo: commandLine("az", changeStateArgs(alert, "New")),
  });
}

// Azure DevOps approvals

/** Azure DevOps as a resource of Microsoft Entra: what `az rest` asks a token for. */
export const ADO_RESOURCE = "499b84ac-1321-427f-aa17-267ca6975798";

export interface AdoProject {
  org: string;
  project: string;
}

type ApprovalRef = Pick<AdoApproval, "id" | "pipelineName" | "stageName">;

function decide({ org, project }: AdoProject, approval: ApprovalRef, status: "approved" | "rejected", comment: string) {
  const url = `https://dev.azure.com/${encodeURIComponent(org)}/${encodeURIComponent(project)}/_apis/pipelines/approvals?api-version=7.1`;
  const body = JSON.stringify([{ approvalId: approval.id, status, comment }]);
  return ["rest", "--method", "patch", "--url", url, "--resource", ADO_RESOURCE, "--body", body];
}

const approvalName = (a: ApprovalRef) => [a.pipelineName, a.stageName].filter(Boolean).join(" · ") || a.id;

export function approve(project: AdoProject, approval: ApprovalRef, comment = ""): AzPlan {
  return planOf(decide(project, approval, "approved", comment), tx`Approve ${approvalName(approval)}`);
}

export function reject(project: AdoProject, approval: ApprovalRef, comment = ""): AzPlan {
  return planOf(decide(project, approval, "rejected", comment), tx`Reject ${approvalName(approval)}`);
}

// Azure DevOps runs

const projectUrl = ({ org, project }: AdoProject) =>
  `https://dev.azure.com/${encodeURIComponent(org)}/${encodeURIComponent(project)}/_apis`;

const adoRest = (method: "patch" | "post", url: string, body: unknown) => [
  "rest",
  "--method",
  method,
  "--url",
  url,
  "--resource",
  ADO_RESOURCE,
  "--body",
  JSON.stringify(body),
];

/** A branch as a ref: `main` is `refs/heads/main`; `refs/pull/7/merge` stays as it is. */
export const refOf = (branch: string) => (branch.startsWith("refs/") ? branch : `refs/heads/${branch}`);

export interface RunRef {
  id: number;
  definitionName: string;
}

const runName = (run: RunRef) => `${run.definitionName} #${run.id}`;

/** Starts a new run of pipeline `definition` on `branch`, at `commit` when given, else its newest commit. */
export function runPipeline(
  project: AdoProject,
  pipeline: { id: number; name: string },
  branch: string,
  commit?: string | null,
): AzPlan {
  const ref = refOf(branch.trim());
  if (!branch.trim() || /\s/.test(ref)) throw new Error(`Not a branch: ${branch}`);
  const self = { refName: ref, ...(commit ? { version: commit } : {}) };
  const url = `${projectUrl(project)}/pipelines/${pipeline.id}/runs?api-version=7.1`;
  const where = ref.replace(/^refs\/heads\//, "");
  const short = commit?.slice(0, 7);
  return planOf(
    adoRest("post", url, { resources: { repositories: { self } } }),
    short ? tx`Run ${pipeline.name} again on ${where} at ${short}` : tx`Run ${pipeline.name} on ${where}`,
  );
}

/** Cancels a run that is queued or in progress; what already deployed stays deployed. */
export function cancelRun(project: AdoProject, run: RunRef): AzPlan {
  const url = `${projectUrl(project)}/build/builds/${run.id}?api-version=7.1`;
  const title = runName(run);
  return planOf(adoRest("patch", url, { status: "cancelling" }), tx`Cancel ${title}`);
}

/** Runs a stage of a finished run again: its failed jobs and what depends on them, or all its jobs. */
export function retryStage(
  project: AdoProject,
  run: RunRef,
  stage: { name: string; identifier: string },
  allJobs = false,
): AzPlan {
  const url = `${projectUrl(project)}/build/builds/${run.id}/stages/${encodeURIComponent(stage.identifier)}?api-version=7.1-preview.1`;
  return planOf(
    adoRest("patch", url, { state: "retry", forceRetryAllJobs: allJobs }),
    allJobs ? tx`Run every job of ${stage.name} in ${runName(run)} again` : tx`Retry ${stage.name} in ${runName(run)}`,
  );
}

// Container Registry

export interface AcrPurge {
  registry: string;
  repository: string;
  /** A regular expression of the tags; all of them by default. */
  tags?: string;
  /** Older than this, as `acr purge` reads it: `30d`, `2d3h`. */
  ago: string;
  /** The newest this many stay, whatever their age. */
  keep?: number;
  /** Manifests without a tag go too. */
  untagged?: boolean;
  /** Only lists what would go. The first run of a purge always is one. */
  dryRun: boolean;
  subscription?: string | null;
}

const AGO = /^(?=\d)(\d+d)?(\d+h)?(\d+m)?$/;

export function acrPurge(purge: AcrPurge): AzPlan {
  const tags = purge.tags ?? ".*";
  if (!AGO.test(purge.ago)) throw new Error(`Not an age acr purge reads: ${purge.ago}`);
  if (/['"\s]/.test(purge.repository + tags)) throw new Error("A repository or tag filter with quotes or spaces");
  const cmd = [
    "acr purge",
    `--filter '${purge.repository}:${tags}'`,
    `--ago ${purge.ago}`,
    ...(purge.keep !== undefined ? [`--keep ${purge.keep}`] : []),
    ...(purge.untagged ? ["--untagged"] : []),
    ...(purge.dryRun ? ["--dry-run"] : []),
  ].join(" ");
  return planOf(
    ["acr", "run", "--registry", purge.registry, "--cmd", cmd, "/dev/null", ...subscriptionArgs(purge.subscription)],
    purge.dryRun
      ? tx`List what a purge of ${purge.repository} in ${purge.registry} would delete`
      : tx`Delete images of ${purge.repository} in ${purge.registry} older than ${purge.ago}`,
  );
}
