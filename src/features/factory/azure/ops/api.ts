/**
 * Reads of the operations pages: silences and alert rules, identities, PIM roles at every scope,
 * the access audit, the cost report and idle resources, and Azure DevOps log pages, earlier
 * attempts and service connections. Each rejects with the host's `IpcError`; none writes.
 */
import { call, commands } from "@/platform/ipc";
import type {
  AdoAttempt,
  AdoLogPage,
  AdoServiceConnection,
  AzAccessAudit,
  AzAccessRoles,
  AzAlertRuleDetail,
  AzCostReport,
  AzIdentities,
  AzIdleReport,
  AzSilences,
} from "@/platform/ipc";

export const ops = {
  /** Alert processing rules of the environments' subscriptions. */
  silences: (): Promise<AzSilences> => call(commands.azureSilences()),
  /** One alert rule in full, with its firings of the last 30 days. */
  alertRule: (ruleId: string): Promise<AzAlertRuleDetail> => call(commands.azureAlertRule(ruleId)),
  /** The user's PIM roles at every scope of the project. */
  accessRoles: (): Promise<AzAccessRoles> => call(commands.azureAccessRoles()),
  identities: (): Promise<AzIdentities> => call(commands.azureIdentities()),
  accessAudit: (days: number): Promise<AzAccessAudit> => call(commands.azureAccessAudit(days)),
  /** Kept in the host for 30 minutes; `refresh` reads again what is older than 5. */
  costReport: (env: string | null, refresh = false): Promise<AzCostReport> =>
    call(commands.azureCostReport(env, refresh)),
  idle: (refresh = false): Promise<AzIdleReport> => call(commands.azureIdle(refresh)),
};

export const adoOps = {
  /** Lines `startLine..=endLine` (from 1), or the tail without a start. */
  logPage: (
    org: string,
    project: string,
    runId: number,
    logId: number,
    startLine: number | null = null,
    endLine: number | null = null,
  ): Promise<AdoLogPage> => call(commands.adoRunLogPage(org, project, runId, logId, startLine, endLine)),
  attempts: (org: string, project: string, runId: number): Promise<AdoAttempt[]> =>
    call(commands.adoRunAttempts(org, project, runId)),
  serviceConnections: (org: string, project: string): Promise<AdoServiceConnection[]> =>
    call(commands.adoServiceConnections(org, project)),
};
