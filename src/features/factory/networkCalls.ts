/**
 * The calls about what the factory knows of its repositories. The commands are not in the generated bindings yet, so
 * they are called by their names here and nowhere else.
 */
import { invoke } from "@tauri-apps/api/core";
import { commands, IpcError, nextRequestId, type IdeError } from "@/platform/ipc";
import type { ConnectionEvidence, NamedRepository, Network } from "./shared/networkTypes";

async function ask<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (e) {
    if (e && typeof e === "object" && !(e instanceof Error) && "kind" in e && "message" in e)
      throw new IpcError(e as IdeError);
    throw e;
  }
}

/** Nothing is known: of a host from before there was a network, too. */
export const noNetwork = (): Network => ({
  repositories: [],
  connections: [],
  changes: [],
  run: null,
  estimate: null,
  unreadable: [],
});

export const networkCalls = {
  network: (): Promise<Network> => ask("factory_network"),
  connectionEvidence: (connection: string): Promise<ConnectionEvidence> =>
    ask("factory_connection_evidence", { connection }),
  repositoriesNamed: async (signal: AbortSignal, text: string): Promise<NamedRepository[]> => {
    signal.throwIfAborted();
    const request = nextRequestId();
    const stop = () => void commands.cancelRequest(request).catch(() => {});
    signal.addEventListener("abort", stop, { once: true });
    try {
      return await ask("factory_repositories_named", { request, text });
    } finally {
      signal.removeEventListener("abort", stop);
    }
  },
};
