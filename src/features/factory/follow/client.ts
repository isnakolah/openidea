/**
 * The calls for the members' steps; in a plain browser the sample answers. The commands are not in the generated
 * bindings yet, so they are called by their names here and nowhere else.
 */
import { Channel, invoke } from "@tauri-apps/api/core";
import { commands, IpcError, isTauri, type IdeError, type RequestId } from "@/platform/ipc";
import type { FollowEvent, FollowTarget, StepBody, StepPage, StepPicture } from "./types";

export interface FollowClient {
  /** Ends when `request` is cancelled; before that something was lost. */
  follow(target: FollowTarget, request: RequestId, onEvent: (event: FollowEvent) => void): Promise<void>;
  cancel(request: RequestId): void;
  /** Up to `limit` steps before `before`, oldest first; `null` is the Lead. */
  steps(task: number | null, before: number | null, limit: number): Promise<StepPage>;
  step(task: number | null, step: number): Promise<StepBody>;
  picture(task: number | null, step: number): Promise<StepPicture | null>;
}

async function ask<T>(command: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (e) {
    if (e && typeof e === "object" && !(e instanceof Error) && "kind" in e && "message" in e)
      throw new IpcError(e as IdeError);
    throw e;
  }
}

/**
 * A host from before there were steps does not know the command. With another version or over P2P the app puts its
 * own sentences around the host's and gives the error another kind, so only the words tell.
 */
export function isOlderHost(e: unknown): boolean {
  const message = e instanceof Error ? e.message : String(e);
  return /command \w+ is not available remotely/.test(message) || /^command \w+ not found$/i.test(message);
}

const hostClient: FollowClient = {
  follow: (target, request, onEvent) => {
    const channel = new Channel<FollowEvent>();
    channel.onmessage = onEvent;
    return ask("factory_follow", { target, request, onEvent: channel });
  },
  cancel: (request) => void commands.cancelRequest(request).catch(() => {}),
  steps: (task, before, limit) => ask("factory_steps", { task, before, limit }),
  step: (task, step) => ask("factory_step", { task, step }),
  picture: (task, step) => ask("factory_step_picture", { task, step }),
};

/** Loaded on its first call, so the app itself never carries the sample. */
const sample = async () => (await import("../sample/follow")).sampleFollow;
const sampleClient: FollowClient = {
  follow: async (...args) => (await sample()).follow(...args),
  cancel: (request) => void sample().then((s) => s.cancel(request)),
  steps: async (...args) => (await sample()).steps(...args),
  step: async (...args) => (await sample()).step(...args),
  picture: async (...args) => (await sample()).picture(...args),
};

export const followClient = (): FollowClient => (isTauri() ? hostClient : sampleClient);
