/**
 * Incidents of the project (`.openidea/incidents/`, a local file each) and the App Configuration
 * changes an incident's timeline shows. Each call rejects with the host's `IpcError`.
 */
import { call, commands } from "@/platform/ipc";
import type { AzConfigChanges, Incident, IncidentList, IncidentSeed } from "@/platform/ipc";

export const incidents = {
  start: (seed: IncidentSeed): Promise<Incident> => call(commands.azureIncidentStart(seed)),
  update: (incident: Incident): Promise<Incident> => call(commands.azureIncidentUpdate(incident)),
  list: (): Promise<IncidentList> => call(commands.azureIncidentList()),
  read: (id: string): Promise<Incident> => call(commands.azureIncidentRead(id)),
  /** Writes the write-up beside the incident and returns its path. */
  writeUp: (id: string, markdown: string): Promise<string> => call(commands.azureIncidentWriteUp(id, markdown)),
  /** Key-values written in the environment's App Configuration since `since` (RFC 3339). */
  configChanges: (env: string, since: string): Promise<AzConfigChanges> =>
    call(commands.azureIncidentConfigChanges(env, since)),
};
