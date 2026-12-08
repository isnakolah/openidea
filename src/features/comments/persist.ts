/**
 * Where a project's comment threads are kept: the IDE's local data for the project
 * (`comments_load` / `comments_save`), never the project's files. Without a backend (the
 * plain-browser development build) they stay in this window's local storage.
 */
import { call, commands, isTauri, type IdeError } from "@/platform/ipc";

type Result<T> = { status: "ok"; data: T } | { status: "error"; error: IdeError };

/** The two commands, typed here until the bindings that declare them are generated. */
interface CommentCommands {
  commentsLoad?: () => Promise<Result<string | null>>;
  commentsSave?: (data: string) => Promise<Result<null>>;
}

const backend = commands as unknown as CommentCommands;
const LOCAL_KEY = "openidea.comments.v1:";

export async function loadComments(root: string): Promise<string | null> {
  if (isTauri() && backend.commentsLoad) return call(backend.commentsLoad());
  try {
    return globalThis.localStorage?.getItem(LOCAL_KEY + root) ?? null;
  } catch {
    return null;
  }
}

export async function saveComments(root: string, data: string): Promise<void> {
  if (isTauri() && backend.commentsSave) {
    await call(backend.commentsSave(data));
    return;
  }
  try {
    globalThis.localStorage?.setItem(LOCAL_KEY + root, data);
  } catch {
    /* storage full or unavailable: the threads live until the window closes */
  }
}
