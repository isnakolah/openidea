/**
 * From the New Project window its project window connects, as the remote project may open in it: the window hands the
 * target over, shows the progress it is sent, and closes once the project is open; a failure stays in the window.
 */
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Window } from "@tauri-apps/api/window";
import { executeAction } from "@/platform/actions";
import { isCancelled, isTauri, type RemoteProgress, type RemoteTarget } from "@/platform/ipc";
import { useRemoteProgress } from "@/platform/remote";
import { showError } from "@/workbench/messages";
import { openRemoteProject } from "@/workbench/projectWindow";
import { REMOTE_KIND } from "@/workbench/contributions";
import { openDevContainer } from "./container";
import { useConnectDialog } from "./model";

const REQUEST = "openidea://connect/request";
const PROGRESS = "openidea://connect/progress";
const RESULT = "openidea://connect/result";

interface ConnectRequest {
  id: number;
  from: string;
  target: RemoteTarget;
  path: string;
}
interface ConnectResult {
  id: number;
  opened: boolean;
  error?: string;
}

/** Another machine, among the kinds of New Project. */
export function showConnect(kind: string = REMOTE_KIND) {
  void executeAction("file.newProject", { kind });
}

/** Connects for the New Project window, here in its project window. */
export function installConnectHandoff(): () => void {
  if (!isTauri()) return () => {};
  let self: ReturnType<typeof getCurrentWebviewWindow>;
  try {
    self = getCurrentWebviewWindow();
  } catch {
    return () => {}; // Not a desktop window (tests).
  }
  let disposed = false;
  let off: (() => void) | undefined;
  void self
    .listen<ConnectRequest>(REQUEST, ({ payload: { id, from, target, path } }) => {
      void self.setFocus().catch(() => {});
      const relay = useRemoteProgress.subscribe((s) => void emitTo(from, PROGRESS, s.progress).catch(() => {}));
      useConnectDialog.setState({ inWindow: true });
      const reply = async (result: ConnectResult) => {
        const dialog = await Window.getByLabel(from);
        if (dialog) {
          if (!result.opened) await dialog.setFocus().catch(() => {});
          return emitTo(from, RESULT, result);
        }
        // The window is gone (closed, or with this window's old project): tell it here.
        if (result.error) await showError("Cannot connect to the remote host", result.error);
      };
      void (
        target.kind === "devContainer"
          ? openDevContainer(target.folder, target.config)
          : openRemoteProject(target, path)
      )
        .then(
          (opened) => reply({ id, opened }),
          (e: unknown) => reply(isCancelled(e) ? { id, opened: false } : { id, opened: false, error: errorText(e) }),
        )
        .finally(() => {
          relay();
          useConnectDialog.setState({ inWindow: false });
        });
    })
    .then((u) => (disposed ? u() : (off = u)));
  return () => {
    disposed = true;
    off?.();
  };
}

function errorText(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

let nextId = 0;

/** Asks project window `parent` to connect; true once the project is open, false if it was not. */
export async function requestConnect(parent: string, target: RemoteTarget, path: string): Promise<boolean> {
  const self = getCurrentWebviewWindow();
  const id = ++nextId;
  const offs: Array<() => void> = [];
  try {
    const result = new Promise<ConnectResult>((resolve) => {
      void self
        .listen<ConnectResult>(RESULT, ({ payload }) => payload.id === id && resolve(payload))
        .then((u) => {
          offs.push(u);
        });
    });
    offs.push(
      await self.listen<RemoteProgress | null>(PROGRESS, ({ payload }) =>
        useRemoteProgress.setState({ progress: payload }),
      ),
    );
    await emitTo(parent, REQUEST, { id, from: self.label, target, path } satisfies ConnectRequest);
    const { opened, error } = await result;
    if (error) throw new Error(error);
    return opened;
  } finally {
    offs.forEach((off) => off());
    useRemoteProgress.setState({ progress: null });
  }
}
