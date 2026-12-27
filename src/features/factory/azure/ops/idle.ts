/**
 * Apps that run without doing anything, from what the view already read: stopped apps, apps whose
 * revisions run no replica, and apps with an address that answered no request in 7 days. Pure.
 */
import type { AzAppSummary, AzEnvOverview, AzEnvRequests } from "@/platform/ipc";

export type AppIdleWhy = { kind: "stopped"; status: string } | { kind: "noReplicas" } | { kind: "noRequests" };

export interface AppIdle {
  env: string;
  app: Pick<AzAppSummary, "id" | "name" | "role">;
  why: AppIdleWhy;
}

const STOPPED = new Set(["stopped", "suspended", "deactivated"]);

const lower = (s: string) => s.trim().toLowerCase();

/** Whether the roles Application Insights recorded name the app. */
function answered(app: Pick<AzAppSummary, "name" | "role">, roles: AzEnvRequests["roles"]): boolean {
  const names = [lower(app.name), lower(app.role)];
  return roles.some((r) => {
    const role = lower(r.role);
    return (
      r.requests > 0 && (names.includes(role) || role.endsWith(`-${lower(app.role)}`) || role.endsWith(lower(app.name)))
    );
  });
}

/** The apps of `envs` that look idle, each with why; one reason per app, the strongest. */
export function idleApps(envs: readonly AzEnvOverview[], requests: readonly AzEnvRequests[]): AppIdle[] {
  const out: AppIdle[] = [];
  for (const env of envs) {
    const read = requests.find((r) => r.environment === env.name);
    for (const app of env.apps) {
      const status = lower(app.runningStatus);
      let why: AppIdleWhy | null = null;
      if (STOPPED.has(status)) why = { kind: "stopped", status: app.runningStatus };
      else if (app.revisions.length > 0 && app.revisions.every((r) => r.replicas === 0)) why = { kind: "noReplicas" };
      else if (app.fqdn && read?.read && !answered(app, read.roles)) why = { kind: "noRequests" };
      if (why) out.push({ env: env.name, app: { id: app.id, name: app.name, role: app.role }, why });
    }
  }
  return out;
}
