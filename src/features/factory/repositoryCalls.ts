/**
 * The calls about repositories. The commands are not in the generated bindings yet, so they are called by their names
 * here and nowhere else.
 */
import { invoke } from "@tauri-apps/api/core";
import { commands, IpcError, nextRequestId, type IdeError, type RequestId, type TriedCommand } from "@/platform/ipc";
import type { RepositoryFound, RepositoryId, RepositorySource } from "./shared/repositoryTypes";

/** Asks the host, and tells it to stop when `signal` is aborted. */
async function ask<T>(signal: AbortSignal, command: string, args: Record<string, unknown>): Promise<T> {
  signal.throwIfAborted();
  const request: RequestId = nextRequestId();
  const stop = () => void commands.cancelRequest(request).catch(() => {});
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await invoke<T>(command, { request, ...args });
  } catch (e) {
    if (e && typeof e === "object" && !(e instanceof Error) && "kind" in e && "message" in e)
      throw new IpcError(e as IdeError);
    throw e;
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

export const repositoryCalls = {
  repositoryLook: (signal: AbortSignal, source: RepositorySource): Promise<RepositoryFound> =>
    ask(signal, "factory_repository_look", { source }),
  repositoryTry: (
    signal: AbortSignal,
    repository: RepositoryId,
    build: string | null,
    tests: string | null,
  ): Promise<TriedCommand[]> => ask(signal, "factory_repository_try", { repository, build, tests }),
};
