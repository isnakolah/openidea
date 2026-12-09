/**
 * The project's Azure DevOps remote and connection. `azureDevOpsRemote` comes from the
 * local remotes (no network); `azureDevOpsConnected` once the signed-in user and the
 * repository were read from Azure DevOps.
 */
import { create } from "zustand";
import type { AdoAvailability, AdoRemote } from "@/platform/ipc";
import { call, commands } from "@/platform/ipc";
import { setContext } from "@/platform/context";

interface ConnectionState {
  /** The Azure DevOps remotes of the project's repositories; `origin` first in each. */
  remotes: AdoRemote[];
  detected: boolean;
  availability: AdoAvailability | null;
  connecting: boolean;
}

export const useAdoConnection = create<ConnectionState>(() => ({
  remotes: [],
  detected: false,
  availability: null,
  connecting: false,
}));

/** The repository pull requests come from: the first one with an Azure DevOps remote. */
export function connectedRoot(): string | null {
  return useAdoConnection.getState().remotes[0]?.root ?? null;
}

/** The organization of the project's Azure DevOps remote. */
export function currentOrg(): string | null {
  return useAdoConnection.getState().remotes[0]?.repo.org ?? null;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

let generation = 0;

export async function detect(): Promise<AdoRemote[]> {
  const gen = ++generation;
  let remotes: AdoRemote[] = [];
  try {
    remotes = await call(commands.adoDetect());
  } catch {
    remotes = [];
  }
  if (gen !== generation) return remotes;
  useAdoConnection.setState({ remotes, detected: true });
  setContext("azureDevOpsRemote", remotes.length > 0);
  if (!remotes.length) setAvailability(null);
  return remotes;
}

function setAvailability(availability: AdoAvailability | null) {
  useAdoConnection.setState({ availability });
  setContext("azureDevOpsConnected", availability?.kind === "ready");
}

/** Connects (again) to the repository of the first Azure DevOps remote. */
export async function connect(): Promise<AdoAvailability> {
  const gen = generation;
  useAdoConnection.setState({ connecting: true });
  let availability: AdoAvailability;
  try {
    const root = connectedRoot();
    availability = root ? await call(commands.adoConnect(root)) : { kind: "noRemote" };
  } catch (e) {
    availability = { kind: "error", message: message(e) };
  }
  if (gen === generation) setAvailability(availability);
  useAdoConnection.setState({ connecting: false });
  return availability;
}

/** Detects the remotes and connects when there is one. */
export async function refreshConnection(): Promise<void> {
  const remotes = await detect();
  if (remotes.length) await connect();
}

export function resetConnection() {
  generation++;
  useAdoConnection.setState({ remotes: [], detected: false, availability: null, connecting: false });
  setContext("azureDevOpsRemote", false);
  setContext("azureDevOpsConnected", false);
}
