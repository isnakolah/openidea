/** What a chat's answer changed: shown as a diff, or taken back. */
import { openDiff, withChain, type DiffData } from "@/features/vcs/diffInput";
import { tx } from "@/platform/i18n";
import { notifications, type AgentFileEdit } from "@/workbench/contributions";
import { readText, removeFile, writeText } from "./files";

/**
 * `text` before `edits`, which were made in order; null when it changed since, or an edit's place
 * isn't clear. `undefined`: the edits created the file.
 */
export function beforeEdits(text: string, edits: readonly AgentFileEdit[]): string | null | undefined {
  let now = text;
  for (const { oldText, newText } of edits.toReversed()) {
    // Deleted text leaves nothing to find its place by.
    if (!newText) return null;
    if (oldText === null && now === newText) return undefined;
    const at = now.indexOf(newText);
    if (at < 0 || now.includes(newText, at + 1)) return null;
    now = now.slice(0, at) + (oldText ?? "") + now.slice(at + newText.length);
  }
  return now;
}

/** Each changed file with its text before; null when one of them can't be told. */
async function changed(
  edits: readonly AgentFileEdit[],
): Promise<{ path: string; before: string | undefined }[] | null> {
  const out: { path: string; before: string | undefined }[] = [];
  for (const path of new Set(edits.map((e) => e.path))) {
    // oxlint-disable-next-line no-await-in-loop -- stops at the first that can't be told
    const text = await readText(path);
    const before =
      text === null
        ? null
        : beforeEdits(
            text,
            edits.filter((e) => e.path === path),
          );
    if (before === null) return null;
    out.push({ path, before });
  }
  return out;
}

const changedSince = () =>
  notifications().notify({
    level: "warning",
    title: tx("The files changed since Claude's edit"),
    body: tx("Undo it in the editor or from Local History instead."),
  });

export async function showEdits(edits: readonly AgentFileEdit[]): Promise<void> {
  const files = await changed(edits);
  if (!files?.length) return void changedSince();
  const diffs = files.map(({ path, before }): DiffData => ({
    path,
    left: { type: "text", text: before ?? "", label: tx("Before Claude's change") },
    right: { type: "worktree" },
    title: tx`${path.slice(path.lastIndexOf("/") + 1)} · Claude's changes`,
  }));
  await openDiff(diffs.length > 1 ? withChain(diffs, 0) : diffs[0]!, { preview: false });
}

/** True once every file is back as it was; none is touched when one of them can't be. */
export async function undoEdits(edits: readonly AgentFileEdit[]): Promise<boolean> {
  const files = await changed(edits);
  if (!files) {
    changedSince();
    return false;
  }
  await Promise.all(
    files.map(({ path, before }) => (before === undefined ? removeFile(path) : writeText(path, before))),
  );
  return true;
}
