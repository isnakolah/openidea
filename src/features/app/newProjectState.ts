/** New Project…: whether its in-page dialog is open, and its window. Apart from the dialog, which loads with it. */
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { executeAction } from "@/platform/actions";
import { logError } from "@/platform/errorLog";
import { call, commands, isTauri } from "@/platform/ipc";
import { isRemoteWindow } from "@/platform/remote";
import type { NewProjectRequest } from "@/workbench/contributions";
import { windowBackgroundHex } from "@/workbench/theme";
import { leaveRequest, NEW_PROJECT_REQUEST } from "./newProjectRequest";
import { openProjectWithPolicy } from "./windows";
import { create } from "zustand";

const NOTHING_ASKED: NewProjectRequest = {};
export const useNewProject = create<{ open: boolean; request: NewProjectRequest }>(() => ({
  open: false,
  request: NOTHING_ASKED,
}));
const showInPage = (request: NewProjectRequest) => useNewProject.setState({ open: true, request });

/** Sent by the New Project window to its project window with the created folder. */
export const NEW_PROJECT_CREATED = "openidea://new-project/created";

/** File › New Project…: its own window in the desktop app, else a dialog in this page. */
export function showNewProject(request: NewProjectRequest = NOTHING_ASKED) {
  if (!isTauri() || isRemoteWindow()) return showInPage(request);
  const self = getCurrentWebviewWindow().label;
  leaveRequest(self, request);
  void call(commands.windowOpenNewProject(windowBackgroundHex()))
    // A window that is open already takes it now; a new one, once it is there.
    .then(() => emitTo(`new-project-${self}`, NEW_PROJECT_REQUEST, request))
    .catch((e: unknown) => {
      logError("cannot open the New Project window", e);
      showInPage(request);
    });
}

/** Opens a project the New Project window created, like the in-page dialog does. */
function openCreatedProject(dir: string) {
  void getCurrentWebviewWindow()
    .setFocus()
    .catch(() => {});
  // Open Recent already handles SSH locations, window choice and project trust.
  if (dir.startsWith("ssh://")) return executeAction("file.openRecentProject", dir);
  return openProjectWithPolicy(dir);
}

/** Opens in this window what its New Project window created. */
export function installNewProjectHandoff(): () => void {
  if (!isTauri()) return () => {};
  let disposed = false;
  let off: (() => void) | undefined;
  void getCurrentWebviewWindow()
    .listen<{ dir: string }>(NEW_PROJECT_CREATED, ({ payload }) => {
      void openCreatedProject(payload.dir).catch((e: unknown) => logError("cannot open the new project", e));
    })
    .then((u) => (disposed ? u() : (off = u)));
  return () => {
    disposed = true;
    off?.();
  };
}
