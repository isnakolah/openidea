/**
 * From the New Project window: its project window opens the folder that was made, and asks the Lead there. What went
 * wrong comes back, so that the form can offer another try.
 */
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Window } from "@tauri-apps/api/window";
import { executeActionOrThrow } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { IpcError, isCancelled, isTauri } from "@/platform/ipc";
import { logError } from "@/platform/errorLog";
import { showError } from "@/workbench/messages";
import type { Wish } from "./newProject";

const REQUEST = "openidea://factory/open-made";
const RESUME = "openidea://factory/resume";
const RESULT = "openidea://factory/open-made-result";

interface OpenRequest {
  id: number;
  from: string;
  /** Sent along: what one window stores is not at once in the other. */
  wish: Wish;
}
interface OpenResult {
  id: number;
  error?: { message: string; cancelled: boolean };
}

let nextId = 0;

export async function openInParent(parent: string, wish: Wish): Promise<void> {
  const self = getCurrentWebviewWindow();
  const id = ++nextId;
  let off = () => {};
  try {
    let answer = (_: OpenResult) => {};
    const result = new Promise<OpenResult>((resolve) => (answer = resolve));
    off = await self.listen<OpenResult>(RESULT, ({ payload }) => payload.id === id && answer(payload));
    await emitTo(parent, REQUEST, { id, from: self.label, wish } satisfies OpenRequest);
    const { error } = await result;
    if (error) throw new IpcError({ kind: error.cancelled ? "cancelled" : "internal", message: error.message });
  } finally {
    off();
  }
}

/** The project window has the project open already: it goes on with the sentence. */
export function resumeInParent(parent: string, wish: Wish): void {
  void emitTo(parent, RESUME, wish).catch((e: unknown) => logError("cannot reach the project window", e));
}

/** Opens for the New Project window, here in its project window. `keep` and `resume` are the form's own steps. */
export function installOpenForNewProject(keep: (wish: Wish) => void, resume: () => Promise<void>): () => void {
  if (!isTauri()) return () => {};
  let self: ReturnType<typeof getCurrentWebviewWindow>;
  try {
    self = getCurrentWebviewWindow();
  } catch {
    return () => {}; // Not a desktop window (tests).
  }
  let disposed = false;
  const offs: (() => void)[] = [];
  const later = (u: () => void) => void (disposed ? u() : offs.push(u));
  void self
    .listen<Wish>(RESUME, ({ payload }) => {
      void self.setFocus().catch(() => {});
      keep(payload);
      void resume();
    })
    .then(later);
  void self
    .listen<OpenRequest>(REQUEST, ({ payload: { id, from, wish } }) => {
      const path = wish.root!;
      keep(wish);
      void self.setFocus().catch(() => {});
      const reply = async (result: OpenResult) => {
        const form = await Window.getByLabel(from);
        if (form) {
          if (result.error) await form.setFocus().catch(() => {});
          return emitTo(from, RESULT, result);
        }
        // The window was closed meanwhile: told here.
        if (result.error && !result.error.cancelled)
          await showError(tx("The new project could not be opened"), tx`Its folder is ${path}.`);
      };
      executeActionOrThrow("file.openMadeProject", { path, target: null })
        .then(
          () => reply({ id }),
          (e: unknown) =>
            reply({ id, error: { message: e instanceof Error ? e.message : String(e), cancelled: isCancelled(e) } }),
        )
        .catch((e: unknown) => logError("cannot answer the New Project window", e));
    })
    .then(later);
  return () => {
    disposed = true;
    offs.forEach((off) => off());
  };
}
