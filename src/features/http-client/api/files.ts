/** Reading and writing the project's API files: through an open editor when there is one. */
import { editorsFor, whenSynced } from "@/editor/api";
import { toBase64 } from "@/platform/base64";
import { call, commands, emitLocalIdeEvent, isErrorKind } from "@/platform/ipc";

/** The file's text, unsaved edits included; null when there is no such file. */
export async function readText(path: string): Promise<string | null> {
  const open = editorsFor(path)[0];
  if (open) return open.view.state.doc.toString();
  return call(commands.fsReadText(path)).catch(() => null);
}

/** The part of `after` that differs, so the caret, folds and undo of an open editor stay useful. */
export function changedPart(before: string, after: string): { from: number; to: number; insert: string } {
  let from = 0;
  const most = Math.min(before.length, after.length);
  while (from < most && before[from] === after[from]) from++;
  let end = 0;
  while (end < most - from && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { from, to: before.length - end, insert: after.slice(from, after.length - end) };
}

/** Creates `path` (and its folders), or changes what differs in it, and saves. */
export async function writeText(path: string, text: string): Promise<void> {
  const before = await readText(path);
  if (before === null) {
    await call(commands.fsCreateDir(path.slice(0, path.lastIndexOf("/")))).catch((e) => {
      if (!isErrorKind(e, "alreadyExists")) throw e;
    });
    await call(commands.fsCreateFileBytes(path, toBase64(new TextEncoder().encode(text))));
    emitLocalIdeEvent({ type: "fsChanged", created: [path], modified: [], removed: [] });
    return;
  }
  if (before === text) return;
  // An open editor keeps its caret, folds and undo. The notice a refactoring gets would be noise here.
  const open = editorsFor(path)[0];
  if (open) {
    open.view.dispatch({ changes: changedPart(before, text) });
    await whenSynced(open.view);
  }
  const doc = await call(commands.docOpen(path));
  try {
    if (doc.text !== text)
      await call(commands.docEdit(doc.id, doc.version, { changes: [changedPart(doc.text, text)] }));
    await call(commands.docSave(doc.id));
  } finally {
    void commands.docClose(doc.id);
  }
}

/** Deletes `path`; Local History keeps it. */
export async function removeFile(path: string): Promise<void> {
  await call(commands.fsDelete(path, null));
  emitLocalIdeEvent({ type: "fsChanged", created: [], modified: [], removed: [path] });
}
