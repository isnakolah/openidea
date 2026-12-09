/** Opening what the cards link to: a file at a line, a thread in the editor. */
import { editorService } from "@/workbench/contributions";
import { revealThread } from "../review/editor";

/** Opens `path` (absolute) at 0-based `line` and focuses the editor. */
export async function openAt(path: string, line: number | null | undefined): Promise<void> {
  await editorService().openFile(path, {
    selection: line == null ? undefined : { line: Math.max(0, line), col: 0 },
    focus: true,
  });
}

/** Opens the file of a thread at its line, then puts the caret in the thread's reply box once it shows. */
export async function openThread(path: string, line: number, threadId: number): Promise<void> {
  await openAt(path, line);
  for (let i = 0; i < 20; i++) {
    if (revealThread(threadId)) return;
    // oxlint-disable-next-line no-await-in-loop -- polls until the editor has drawn the thread
    await new Promise((r) => setTimeout(r, 100));
  }
}
