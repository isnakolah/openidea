/** Roles as the Access page lists them: what kind each is, in what order, and which change prod. Pure. */
import type { AzRole, AzureConfig } from "@/platform/ipc";
import { timeOf } from "./numbers";

export type RoleKind = "pim" | "group" | "inherited" | "permanent";

/** An activation of PIM ends; a group's or an inherited role is the group's; the rest is for good. */
export function roleKind(role: Pick<AzRole, "endAt" | "eligibilityScheduleId" | "memberType">): RoleKind {
  if (role.endAt || role.eligibilityScheduleId) return "pim";
  const member = role.memberType.toLowerCase();
  if (member === "group") return "group";
  if (member === "inherited") return "inherited";
  return "permanent";
}

const sameRole = (a: Pick<AzRole, "roleDefinitionId" | "scope">, b: Pick<AzRole, "roleDefinitionId" | "scope">) =>
  a.roleDefinitionId.toLowerCase() === b.roleDefinitionId.toLowerCase() &&
  a.scope.toLowerCase() === b.scope.toLowerCase();

/** The active role an eligible one was activated as, if it is active now. */
export const activeOf = (eligible: AzRole, active: readonly AzRole[]): AzRole | undefined =>
  active.find((a) => sameRole(a, eligible));

/** An active role with the eligibility it was activated from, which a request to extend it needs. */
export function withEligibility(role: AzRole, eligible: readonly AzRole[]): AzRole {
  if (role.eligibilityScheduleId) return role;
  const from = eligible.find((e) => sameRole(e, role));
  return from?.eligibilityScheduleId ? { ...role, eligibilityScheduleId: from.eligibilityScheduleId } : role;
}

/** Roles that end first, then the ones for good, each by name. */
export function activeOrder(roles: readonly AzRole[]): AzRole[] {
  const end = (r: AzRole) => timeOf(r.endAt) ?? Number.POSITIVE_INFINITY;
  return [...roles].sort((a, b) => end(a) - end(b) || a.roleName.localeCompare(b.roleName));
}

/** Whether `scope` is, or is inside, a resource group of a prod environment, or a prod environment's own subscription. */
export function scopeIsProd(scope: string, config: AzureConfig | null | undefined): boolean {
  const s = scope.toLowerCase();
  return (config?.environments ?? []).some(
    (env) =>
      env.prod &&
      (env.resourceGroups.some((rg) => {
        const at = s.indexOf(`/resourcegroups/${rg.toLowerCase()}`);
        if (at < 0) return false;
        const next = s.charAt(at + `/resourcegroups/${rg}`.length);
        return next === "" || next === "/";
      }) ||
        (!!env.subscription && s.replace(/\/+$/, "") === `/subscriptions/${env.subscription.toLowerCase()}`)),
  );
}

/** How much of an activation is left, 0–1; `null` for a role that does not end. */
export function shareLeft(role: Pick<AzRole, "startAt" | "endAt">, now: number): number | null {
  const end = timeOf(role.endAt);
  if (end === null) return null;
  const start = timeOf(role.startAt);
  if (start === null || end <= start) return end > now ? 1 : 0;
  return Math.min(1, Math.max(0, (end - now) / (end - start)));
}

/** The hours a request can ask for: the usual ones and the settings' own. */
export function hourChoices(defaultHours: number | null | undefined): number[] {
  const all = new Set([1, 2, 4, 8]);
  if (defaultHours && defaultHours > 0) all.add(defaultHours);
  return [...all].sort((a, b) => a - b);
}
