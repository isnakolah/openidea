/**
 * What `vcs.changesToPush.show` asks the open Changes to push tab of a repository to show: only
 * some files (a commit's, from the commits card) or one file revealed in the diff.
 */
import { create } from "zustand";

export interface ChangesToPushRequest {
  /** Absolute paths to show alone; null for every file. */
  only: readonly string[] | null;
  /** What `only` is, such as the commit's subject. */
  label: string | null;
  /** An absolute path to scroll the diff to. */
  reveal: string | null;
  /** Bumped on each request, so asking for the same thing twice reveals it again. */
  seq: number;
}

export const useChangesToPushRequests = create<{ byRoot: ReadonlyMap<string, ChangesToPushRequest> }>(() => ({
  byRoot: new Map(),
}));

let seq = 0;

export function requestChangesToPush(root: string, request: Omit<ChangesToPushRequest, "seq">) {
  useChangesToPushRequests.setState((s) => ({ byRoot: new Map(s.byRoot).set(root, { ...request, seq: ++seq }) }));
}

/** A path relative to `root`, when it is inside it. */
export function underRoot(root: string, path: string): string | null {
  const r = root.replace(/\\/g, "/").replace(/\/+$/, "");
  const p = path.replace(/\\/g, "/");
  return p.startsWith(`${r}/`) ? p.slice(r.length + 1) : null;
}
