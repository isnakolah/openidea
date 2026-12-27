/**
 * PIM for Groups as the Access page shows it: the groups by environment (prod first), the hours a
 * request may ask for, and the exact Graph request the confirmation shows, built as the host
 * builds it (`ide_azure::pimgroups::request_body`). Pure.
 */
import { tx } from "@/platform/i18n";
import type { AzPimGroup, AzPimGroupActive, AzureEnvironment } from "@/platform/ipc";
import { commandLine, type AzPlan } from "../plans";
import { timeOf } from "../pages/numbers";

export const PIM_GROUP_REQUESTS_URL =
  "https://graph.microsoft.com/v1.0/identityGovernance/privilegedAccess/group/assignmentScheduleRequests";

/** The longest activation the dialog offers. */
export const MAX_GROUP_HOURS = 8;

/** Eligible groups from which the panel has a filter. */
export const GROUP_FILTER_FROM = 12;

/** Now, as RFC 3339 to the second, as the host sends it. */
export const nowRfc3339 = (now: number): string =>
  new Date(Math.floor(now / 1000) * 1000).toISOString().replace(".000Z", "Z");

export interface GroupRequest {
  principalId: string;
  groupId: string;
  accessId: string;
  justification: string;
}

/** The body of a request to activate a membership for `hours` from `start`, pretty-printed. */
export function activateBody(request: GroupRequest, hours: number, start: string): string {
  if (!(Number.isInteger(hours) && hours >= 1)) throw new Error("A group is activated for whole hours");
  return JSON.stringify(
    {
      accessId: request.accessId,
      principalId: request.principalId,
      groupId: request.groupId,
      action: "selfActivate",
      scheduleInfo: { startDateTime: start, expiration: { type: "afterDuration", duration: `PT${hours}H` } },
      justification: request.justification.trim(),
    },
    null,
    2,
  );
}

/** The body of a request to end a membership before its time, pretty-printed. */
export function deactivateBody(request: GroupRequest): string {
  const justification = request.justification.trim();
  return JSON.stringify(
    {
      accessId: request.accessId,
      principalId: request.principalId,
      groupId: request.groupId,
      action: "selfDeactivate",
      ...(justification ? { justification } : {}),
    },
    null,
    2,
  );
}

/** The hours the dialog offers: the usual ones and the settings' own, up to [`MAX_GROUP_HOURS`]. */
export function groupHourChoices(defaultHours: number | null | undefined): number[] {
  const all = new Set([1, 2, 4, MAX_GROUP_HOURS]);
  if (defaultHours && defaultHours >= 1 && defaultHours <= MAX_GROUP_HOURS) all.add(defaultHours);
  return [...all].sort((a, b) => a - b);
}

/** The hours the dialog starts with: the settings' `pim.default_hours`, kept to 1–8. */
export function groupDefaultHours(defaultHours: number | null | undefined): number {
  if (!defaultHours || !(defaultHours >= 1)) return 2;
  return Math.min(MAX_GROUP_HOURS, Math.round(defaultHours));
}

export interface GroupBlock<T> {
  /** The config's environment; `null` for groups whose name names none. */
  env: AzureEnvironment | null;
  groups: T[];
}

/** Groups by environment: prod environments first, then the rest in promotion order, then the others. */
export function groupsByEnv<T extends Pick<AzPimGroup, "environment" | "prod" | "groupName" | "accessId">>(
  groups: readonly T[],
  envs: readonly AzureEnvironment[],
): GroupBlock<T>[] {
  const order = [...envs.filter((e) => e.prod), ...envs.filter((e) => !e.prod)];
  const blocks: GroupBlock<T>[] = order.map((env) => ({ env, groups: [] }));
  const others: GroupBlock<T> = { env: null, groups: [] };
  for (const group of groups) {
    const block = blocks.find((b) => b.env!.name.toLowerCase() === group.environment?.toLowerCase()) ?? others;
    block.groups.push(group);
  }
  // Of the groups no environment claims, those that change prod come first.
  for (const block of [...blocks, others])
    block.groups.sort(
      (a, b) =>
        (block.env ? 0 : Number(b.prod) - Number(a.prod)) ||
        a.groupName.localeCompare(b.groupName) ||
        a.accessId.localeCompare(b.accessId),
    );
  return [...blocks, others].filter((b) => b.groups.length);
}

/** The active membership an eligible one was activated as, if it is active now. */
export const activeGroupOf = (
  group: Pick<AzPimGroup, "groupId" | "accessId">,
  active: readonly AzPimGroupActive[],
): AzPimGroupActive | undefined =>
  active.find((a) => a.groupId.toLowerCase() === group.groupId.toLowerCase() && a.accessId === group.accessId);

/** Memberships that end first, then the ones for good, each by name. */
export function activeGroupOrder(active: readonly AzPimGroupActive[]): AzPimGroupActive[] {
  const end = (a: AzPimGroupActive) => timeOf(a.endAt) ?? Number.POSITIVE_INFINITY;
  return [...active].sort((a, b) => end(a) - end(b) || a.groupName.localeCompare(b.groupName));
}

/** Only an activation made through PIM can be ended early by the person. */
export const canDeactivate = (active: Pick<AzPimGroupActive, "assignmentType" | "endAt">): boolean =>
  active.assignmentType.toLowerCase() === "activated" && !!active.endAt;

/** `az login` again, in the tenant of the settings: new Azure CLI tokens name the new group. */
export function azLogin(tenant: string | null | undefined): AzPlan {
  const args = tenant ? ["login", "--tenant", tenant] : ["login"];
  return { program: "az", args, display: commandLine("az", args), summary: tx("Sign in to Azure again") };
}
