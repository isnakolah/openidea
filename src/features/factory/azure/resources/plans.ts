/**
 * The changes the resource pages can make, as the exact `az` command, for `askFirst` to show and
 * run in a terminal tab: a console in a container app's replica and its log stream, a registry
 * cleanup (always a dry run first), and turning on PostgreSQL Query Store and sending it to Log
 * Analytics. Pure: names and ids come in as arguments.
 */
import { tx } from "@/platform/i18n";
import { acrPurge, commandLine, type AcrPurge, type AppTarget, type AzPlan } from "../plans";

const subscriptionArgs = (subscription?: string | null) => (subscription ? ["--subscription", subscription] : []);

const plan = (args: string[], summary: string, undo?: string): AzPlan => ({
  program: "az",
  args,
  display: commandLine("az", args),
  summary,
  ...(undo !== undefined && { undo }),
});

const optional = (flag: string, value: string | null | undefined) => (value ? [flag, value] : []);

// Container Apps

export interface ReplicaPick {
  revision?: string | null;
  replica?: string | null;
  container?: string | null;
}

/** A shell in a replica of the app: `az containerapp exec`. Without a replica, Azure picks one. */
export function containerConsole(target: AppTarget, pick: ReplicaPick = {}, command = "sh"): AzPlan {
  if (!/^[A-Za-z0-9_./ -]+$/.test(command)) throw new Error(`Not a console command: ${command}`);
  return plan(
    [
      "containerapp",
      "exec",
      "--name",
      target.app,
      "--resource-group",
      target.resourceGroup,
      ...optional("--revision", pick.revision),
      ...optional("--replica", pick.replica),
      ...optional("--container", pick.container),
      "--command",
      command,
      ...subscriptionArgs(target.subscription),
    ],
    pick.replica ? tx`Open a console in ${pick.replica}` : tx`Open a console in ${target.app}`,
  );
}

/** The app's log stream in the terminal: `az containerapp logs show --follow`. */
export function containerLogsFollow(
  target: AppTarget,
  pick: ReplicaPick & { system?: boolean } = {},
  tail = 100,
): AzPlan {
  return plan(
    [
      "containerapp",
      "logs",
      "show",
      "--name",
      target.app,
      "--resource-group",
      target.resourceGroup,
      ...optional("--revision", pick.revision),
      ...optional("--replica", pick.replica),
      ...optional("--container", pick.container),
      ...(pick.system ? ["--type", "system"] : []),
      "--follow",
      "--tail",
      String(Math.max(0, Math.min(300, Math.round(tail)))),
      ...subscriptionArgs(target.subscription),
    ],
    pick.system
      ? tx`Follow the system logs of ${target.app} in the terminal`
      : tx`Follow the console logs of ${target.app} in the terminal`,
  );
}

// Container Registry

/**
 * A registry cleanup as two steps: the dry run, which only lists what would go, and the purge
 * itself with the same filter. The page offers the second only after the first ran.
 */
export function purgeSteps(purge: Omit<AcrPurge, "dryRun">): { dryRun: AzPlan; purge: AzPlan } {
  return { dryRun: acrPurge({ ...purge, dryRun: true }), purge: acrPurge({ ...purge, dryRun: false }) };
}

/** An `acr purge` repository filter: a repository name or a regular expression over names, no quotes or spaces. */
export const isPurgeFilter = (text: string): boolean => /^[A-Za-z0-9_.*+?|()[\]/-]+$/.test(text);

// PostgreSQL

export interface PgServerTarget {
  name: string;
  resourceGroup: string;
  subscription?: string | null;
}

/** The log categories this page reads, as the diagnostic setting sends them. */
export const PG_CATEGORIES = ["PostgreSQLFlexQueryStoreRuntime", "PostgreSQLFlexQueryStoreWaitStats", "PostgreSQLLogs"];

/** The diagnostic setting the IDE creates; its name says where it came from. */
export const PG_SETTING = "openidea-query-store";

const parameterArgs = (server: PgServerTarget, name: string, value: string) => [
  "postgres",
  "flexible-server",
  "parameter",
  "set",
  "--resource-group",
  server.resourceGroup,
  "--server-name",
  server.name,
  "--name",
  name,
  "--value",
  value,
  ...subscriptionArgs(server.subscription),
];

/** Query Store captures the top statements: `pg_qs.query_capture_mode = top`. */
export function pgQueryStoreOn(server: PgServerTarget, before = "none"): AzPlan {
  return plan(
    parameterArgs(server, "pg_qs.query_capture_mode", "top"),
    tx`Turn on Query Store on ${server.name}`,
    commandLine("az", parameterArgs(server, "pg_qs.query_capture_mode", before)),
  );
}

/** Query Store sends the text of each query to Log Analytics too: `pg_qs.emit_query_text = on`. */
export function pgQueryTextOn(server: PgServerTarget): AzPlan {
  return plan(
    parameterArgs(server, "pg_qs.emit_query_text", "on"),
    tx`Send the text of each query from ${server.name} to Log Analytics`,
    commandLine("az", parameterArgs(server, "pg_qs.emit_query_text", "off")),
  );
}

/** A diagnostic setting that sends Query Store and the server logs to a workspace, in resource-specific tables. */
export function pgSendToWorkspace(
  serverId: string,
  serverName: string,
  workspaceId: string,
  workspaceName: string,
): AzPlan {
  const logs = JSON.stringify(PG_CATEGORIES.map((category) => ({ category, enabled: true })));
  const args = [
    "monitor",
    "diagnostic-settings",
    "create",
    "--name",
    PG_SETTING,
    "--resource",
    serverId,
    "--workspace",
    workspaceId,
    "--export-to-resource-specific",
    "true",
    "--logs",
    logs,
  ];
  return plan(
    args,
    tx`Send Query Store and the server logs of ${serverName} to ${workspaceName}`,
    commandLine("az", ["monitor", "diagnostic-settings", "delete", "--name", PG_SETTING, "--resource", serverId]),
  );
}
