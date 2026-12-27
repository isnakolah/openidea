/** Access as the Access page groups it: scope levels, the audit by day, identities by environment. Pure. */
import type { AzAccessEvent, AzIdentity, AzRole } from "@/platform/ipc";
import { timeOf } from "../pages/numbers";

export type ScopeLevel = "root" | "managementGroup" | "subscription" | "resourceGroup" | "resource";

/** The level of a scope, from its id. */
export function scopeLevelOf(scope: string): ScopeLevel {
  const s = scope.trim().toLowerCase();
  if (!s || s === "/") return "root";
  if (s.startsWith("/providers/microsoft.management/managementgroups/")) return "managementGroup";
  if (s.includes("/providers/")) return "resource";
  if (s.includes("/resourcegroups/")) return "resourceGroup";
  return "subscription";
}

/** Roles by how wide their scope is, then by name. */
export function rolesByScope<T extends Pick<AzRole, "scope" | "roleName">>(roles: readonly T[]): T[] {
  const rank: Record<ScopeLevel, number> = {
    root: 0,
    managementGroup: 1,
    subscription: 2,
    resourceGroup: 3,
    resource: 4,
  };
  return [...roles].sort(
    (a, b) => rank[scopeLevelOf(a.scope)] - rank[scopeLevelOf(b.scope)] || a.roleName.localeCompare(b.roleName),
  );
}

/** `YYYY-MM-DD` of `ms` in local time. */
const dayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export interface AuditDay {
  key: string;
  /** Midnight of the day, local time. */
  at: number;
  events: AzAccessEvent[];
}

/** The events by local day, the newest day and event first. */
export function auditByDay(events: readonly AzAccessEvent[]): AuditDay[] {
  const days = new Map<string, AuditDay>();
  for (const e of events) {
    const ms = timeOf(e.at);
    if (ms === null) continue;
    const key = dayKey(ms);
    const d = new Date(ms);
    const day = days.get(key) ?? {
      key,
      at: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(),
      events: [],
    };
    day.events.push(e);
    days.set(key, day);
  }
  for (const day of days.values()) day.events.sort((a, b) => (timeOf(b.at) ?? 0) - (timeOf(a.at) ?? 0));
  return [...days.values()].sort((a, b) => b.at - a.at);
}

/** Events with every word of `text` in who, what, where or to whom. */
export function filterEvents(events: readonly AzAccessEvent[], text: string): AzAccessEvent[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...events];
  return events.filter((e) => {
    const said = [e.caller, e.operation, e.scopeName, e.environment ?? "", e.roleName ?? "", e.principal ?? ""]
      .join(" ")
      .toLowerCase();
    return words.every((w) => said.includes(w));
  });
}

/** Identities by environment, in the config's order; prod first when asked. */
export function identitiesByEnv(
  identities: readonly AzIdentity[],
  envs: readonly { name: string; prod: boolean }[],
): { env: string | null; identities: AzIdentity[] }[] {
  const groups = new Map<string | null, AzIdentity[]>();
  for (const i of identities) groups.set(i.environment, [...(groups.get(i.environment) ?? []), i]);
  const rank = (env: string | null) => {
    const at = envs.findIndex((e) => e.name === env);
    return at < 0 ? envs.length : at;
  };
  return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b)).map(([env, list]) => ({ env, identities: list }));
}
