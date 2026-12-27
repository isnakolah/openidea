/**
 * A way into the "Groups you can activate" panel from anywhere in the Azure view, such as an error
 * that says access is missing: `openPimGroups(env)` shows the Access tab and brings that
 * environment's groups into view.
 */
import { create } from "zustand";
import { go } from "../store";

interface Focus {
  /** The environment whose groups to show; `null` for the panel itself. */
  env: string | null;
  /** Bumped by every call, so asking twice for the same environment still scrolls. */
  seq: number;
}

export const usePimGroupsFocus = create<Focus>(() => ({ env: null, seq: 0 }));

/** Shows the Access tab with the groups the person can activate, those of `env` in view. */
export function openPimGroups(env: string | null = null): void {
  usePimGroupsFocus.setState((s) => ({ env, seq: s.seq + 1 }));
  go({ tab: "access" });
}
