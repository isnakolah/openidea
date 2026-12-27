/**
 * Reads of the resource pages beyond the overview (`azure_resources` on the host): a container app's
 * log stream, Service Bus dead letters and traffic, PostgreSQL Query Store, a registry's pages, scans
 * and attached artifacts, Redis and Storage. Each rejects with the host's `IpcError`.
 *
 * `busReplay` is the one write: it sends a copy of a dead letter and completes the original. Call it
 * only from `ReplayConfirm`, after the person read what it does.
 */
import { call, commands } from "@/platform/ipc";
import type {
  AzBusEntity,
  AzBusTraffic,
  AzDeadLetters,
  AzImageScans,
  AzLogBatch,
  AzPgInsights,
  AzRedis,
  AzReferrer,
  AzReplayResult,
  AzRepositoryPage,
  AzStorage,
  AzTagPage,
} from "@/platform/ipc";

export const resources = {
  /** The next batch of an app's log lines after `since` (`null`: the newest of the last 30 minutes). */
  appLogs: (
    env: string,
    name: string,
    since: string | null,
    revision: string | null = null,
    replica: string | null = null,
  ): Promise<AzLogBatch> => call(commands.azureAppLogs(env, name, since, revision, replica)),
  /** The first dead letters; bodies only with `bodies`. */
  deadLetters: (entity: AzBusEntity, max: number, bodies: boolean): Promise<AzDeadLetters> =>
    call(commands.azureBusDeadLetters(entity, max, bodies)),
  busReplay: (entity: AzBusEntity, sequenceNumber: number): Promise<AzReplayResult> =>
    call(commands.azureBusReplay(entity, sequenceNumber)),
  busTraffic: (env: string, minutes: number): Promise<AzBusTraffic> => call(commands.azureBusTraffic(env, minutes)),
  postgresInsights: (env: string, server: string, refresh = false): Promise<AzPgInsights> =>
    call(commands.azurePostgresInsights(env, server, refresh)),
  repositories: (name: string, last: string | null): Promise<AzRepositoryPage> =>
    call(commands.azureRegistryRepositories(name, last)),
  tags: (name: string, repository: string, last: string | null): Promise<AzTagPage> =>
    call(commands.azureRegistryTags(name, repository, last)),
  scans: (name: string, refresh = false): Promise<AzImageScans> => call(commands.azureRegistryScans(name, refresh)),
  referrers: (name: string, repository: string, digest: string): Promise<AzReferrer[]> =>
    call(commands.azureRegistryReferrers(name, repository, digest)),
  redis: (env: string, name: string): Promise<AzRedis> => call(commands.azureRedis(env, name)),
  storage: (env: string, name: string): Promise<AzStorage> => call(commands.azureStorage(env, name)),
};
