/**
 * Reads of Azure and of Azure DevOps pipelines, as plain promises: each rejects with the host's
 * `IpcError`. The host only reads; every change is an `az` command built in `plans.ts` and run in
 * the terminal after the person said yes.
 */
import { call, commands } from "@/platform/ipc";
import type {
  AdoApproval,
  AdoRun,
  AdoTimelineRecord,
  AzActivity,
  AzAlerts,
  AzAppDetail,
  AzConfigCompare,
  AzConfigRevision,
  AzCost,
  AzFailure,
  AzMetricSeries,
  AzOverview,
  AzPim,
  AzPostgresServer,
  AzRegistry,
  AzResourceGroup,
  AzSecretMeta,
  AzStatus,
  AzTable,
  AzTrace,
  AzBusNamespace,
  AzDiscovery,
  AzVpn,
  AzureConfig,
  RequestId,
} from "@/platform/ipc";

export const azure = {
  /** Whether `az` is there and signed in, with the account and its subscriptions. */
  status: (): Promise<AzStatus> => call(commands.azureStatus()),
  /** `.openidea/azure.toml`; `null` when the project has none. */
  config: (): Promise<AzureConfig | null> => call(commands.azureConfig()),
  saveConfig: (config: AzureConfig): Promise<null> => call(commands.azureSaveConfig(config)),
  resourceGroups: (subscription: string): Promise<AzResourceGroup[]> =>
    call(commands.azureResourceGroups(subscription)),
  /** The project's environments across the subscriptions `az` can read, named like the project. */
  discover: (): Promise<AzDiscovery> => call(commands.azureDiscover()),
  /** The VPN connections the system manages; none on other systems than macOS. */
  vpns: (): Promise<AzVpn[]> => call(commands.azureVpns()),
  vpnConnect: (id: string): Promise<null> => call(commands.azureVpnConnect(id)),
  /** Every environment of the config at once: its resources, apps and health. Cancellable. */
  overview: (requestId: RequestId): Promise<AzOverview> => call(commands.azureOverview(requestId)),
  app: (env: string, name: string): Promise<AzAppDetail> => call(commands.azureApp(env, name)),
  metrics: (
    resourceId: string,
    metrics: string[],
    minutes: number,
    intervalMinutes: number,
    filter: string | null = null,
  ): Promise<AzMetricSeries[]> => call(commands.azureMetrics(resourceId, metrics, minutes, intervalMinutes, filter)),
  /** A KQL query on the environment's Log Analytics workspace. Cancellable. */
  query: (env: string, query: string, minutes: number, requestId: RequestId): Promise<AzTable> =>
    call(commands.azureQuery(env, query, minutes, requestId)),
  failures: (env: string, minutes: number): Promise<AzFailure[]> => call(commands.azureFailures(env, minutes)),
  trace: (env: string, operationId: string): Promise<AzTrace> => call(commands.azureTrace(env, operationId)),
  alerts: (): Promise<AzAlerts> => call(commands.azureAlerts()),
  activity: (env: string, hours: number): Promise<AzActivity[]> => call(commands.azureActivity(env, hours)),
  /** App Configuration side by side; secret-looking values come back masked. */
  configKeys: (envs: string[]): Promise<AzConfigCompare> => call(commands.azureConfigKeys(envs)),
  configHistory: (env: string, key: string, label: string | null = null): Promise<AzConfigRevision[]> =>
    call(commands.azureConfigHistory(env, key, label)),
  /** Key Vault secrets' properties; never a value. */
  secrets: (env: string): Promise<AzSecretMeta[]> => call(commands.azureSecrets(env)),
  serviceBus: (env: string): Promise<AzBusNamespace[]> => call(commands.azureServiceBus(env)),
  postgres: (env: string): Promise<AzPostgresServer[]> => call(commands.azurePostgres(env)),
  registry: (name: string): Promise<AzRegistry> => call(commands.azureRegistry(name)),
  pim: (): Promise<AzPim> => call(commands.azurePim()),
  /** Of one environment, or of all of them with `null`. */
  cost: (env: string | null = null): Promise<AzCost> => call(commands.azureCost(env)),
};

/** Azure DevOps pipelines of the workflow's `[azure_devops]` organization and project. */
export const ado = {
  runs: (
    org: string,
    project: string,
    top: number,
    branch: string | null = null,
    definition: number | null = null,
  ): Promise<AdoRun[]> => call(commands.adoRuns(org, project, top, branch, definition)),
  runTimeline: (org: string, project: string, runId: number): Promise<AdoTimelineRecord[]> =>
    call(commands.adoRunTimeline(org, project, runId)),
  runLog: (org: string, project: string, runId: number, logId: number): Promise<string[]> =>
    call(commands.adoRunLog(org, project, runId, logId)),
  approvals: (org: string, project: string): Promise<AdoApproval[]> => call(commands.adoApprovals(org, project)),
};

/** Stops a cancellable read; its promise rejects with a `cancelled` error. */
export const cancelRead = (id: RequestId): void => void commands.cancelRequest(id);

/** What a failed read says, for a line on the page. */
export const readError = (e: unknown): string => (e instanceof Error ? e.message : String(e));
