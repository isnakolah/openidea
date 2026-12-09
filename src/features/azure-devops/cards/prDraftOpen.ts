/**
 * What the pull request draft opens in the editor: its own tab ("Edit in editor"), and Changes to
 * push (the version control feature's `vcs.changesToPush.show`), which opens on its own, without
 * the focus, the first time a session shows an active draft.
 */
import { executeAction, getAction } from "@/platform/actions";
import { editorService } from "@/workbench/contributions";
import { useBranchPr } from "../data/branchPr";
import { connectedRoot } from "../data/connection";
import { prDraftInput, pushBase } from "./prDraftModel";

const CHANGES_TO_PUSH_ACTION = "vcs.changesToPush.show";
const SHOWN_KEY = "openidea.azureDevOps.prDraftShown.v1";
const SHOWN_CAP = 200;

export const draftRoot = () => useBranchPr.getState().root ?? connectedRoot();

export function openPrDraftTab(task: string, card: string, title: string): Promise<void> {
  return editorService().openInput(prDraftInput(task, card, title), { focus: true });
}

/** Changes to push of the draft's repository against its target, for session `task`; `reveal` scrolls to that file (absolute). */
export function showChangesToPush(
  task: string,
  target: string | null | undefined,
  options: { focus?: boolean; reveal?: string } = {},
): void {
  const root = draftRoot();
  if (!root || !getAction(CHANGES_TO_PUSH_ACTION)) return;
  void executeAction(CHANGES_TO_PUSH_ACTION, { root, base: pushBase(target), task, ...options });
}

function shownDrafts(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(SHOWN_KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

/** Opens Changes to push the first time the draft `task`/`card` shows; whether it did. */
export function showChangesOnFirstSight(task: string, card: string, target: string | null | undefined): boolean {
  const key = `${task}:${card}`;
  const shown = shownDrafts();
  if (shown.includes(key) || !draftRoot()) return false;
  try {
    localStorage.setItem(SHOWN_KEY, JSON.stringify([key, ...shown].slice(0, SHOWN_CAP)));
  } catch {
    // Without storage the view may open again next time; nothing else depends on it.
  }
  showChangesToPush(task, target, { focus: false });
  return true;
}
