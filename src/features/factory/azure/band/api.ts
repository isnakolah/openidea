/**
 * The reads of the band and the System page: KQL aggregates through `azure.query` (one bounded
 * query per window), the project's saved queries, and the App Configuration changes of an
 * environment since a time. Each rejects with the host's `IpcError`.
 */
import { call, commands, nextRequestId } from "@/platform/ipc";
import type { AzConfigChanges, AzSavedQuery, AzTable } from "@/platform/ipc";
import { azure, cancelRead } from "../api";
import {
  DAY_MINUTES,
  endpointsQuery,
  MAP_QUERY,
  parseEndpoints,
  parseMap,
  parseRequests,
  parseRewind,
  requestsQuery,
  REWIND_QUERY,
  type EndpointRow,
  type MapRow,
  type RequestRow,
  type RewindRow,
} from "./kql";

/** A query that stops when `signal` aborts. */
async function query(env: string, kql: string, minutes: number, signal?: AbortSignal): Promise<AzTable> {
  const id = nextRequestId();
  const stop = () => cancelRead(id);
  signal?.addEventListener("abort", stop, { once: true });
  try {
    return await azure.query(env, kql, minutes, id);
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}

export const band = {
  /** Who calls whom in `env` over the last day. */
  map: async (env: string): Promise<MapRow[]> => parseMap(await query(env, MAP_QUERY, DAY_MINUTES)),
  /** The last day of `env` in 5-minute steps, for the rewind. */
  rewind: async (env: string): Promise<RewindRow[]> => parseRewind(await query(env, REWIND_QUERY, DAY_MINUTES)),
  /** The newest requests of `roles` in `env`. */
  requests: async (env: string, roles: readonly string[]): Promise<RequestRow[]> =>
    parseRequests(await query(env, requestsQuery(roles), DAY_MINUTES)),
  /** The endpoints of `roles` called over the last day. */
  endpoints: async (env: string, roles: readonly string[]): Promise<EndpointRow[]> =>
    parseEndpoints(await query(env, endpointsQuery(roles), DAY_MINUTES)),
  /** Any query the person wrote; stops when `signal` aborts. */
  run: (env: string, kql: string, minutes: number, signal?: AbortSignal): Promise<AzTable> =>
    query(env, kql, minutes, signal),
  savedQueries: (): Promise<AzSavedQuery[]> => call(commands.azureSavedQueries()),
  saveQueries: (queries: AzSavedQuery[]): Promise<null> => call(commands.azureSaveQueries(queries)),
  /** Key-values written in `env` since `since` (RFC 3339), newest first; secret values masked. */
  configChanges: (env: string, since: string): Promise<AzConfigChanges> =>
    call(commands.azureIncidentConfigChanges(env, since)),
};
