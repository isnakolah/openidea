/** What the New Project window is asked to open on, left by its project window where both can read it. */
import { create } from "zustand";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { readProjectRequest, type NewProjectRequest } from "@/workbench/contributions";

const KEY = "openidea.newProject.request";
/** Tells an open New Project window that a request waits for it. */
export const NEW_PROJECT_REQUEST = "openidea://new-project/request";

/** Leaves `request` for the New Project window of `parent`; it takes the place of one nobody took. */
export function leaveRequest(parent: string, request: NewProjectRequest) {
  try {
    localStorage.setItem(`${KEY}.${parent}`, JSON.stringify(request));
  } catch {
    // Storage is off: the window opens on its first page.
  }
}

/** Takes the request, once. */
export function takeRequest(parent: string): NewProjectRequest | null {
  try {
    const left = localStorage.getItem(`${KEY}.${parent}`);
    localStorage.removeItem(`${KEY}.${parent}`);
    return left === null ? null : readProjectRequest(JSON.parse(left));
  } catch {
    return null;
  }
}

export const useWindowRequest = create<{ request: NewProjectRequest | null }>(() => ({ request: null }));

/** In the New Project window of `parent`: takes the request it was opened with, then each later one. */
export function followRequests(parent: string): () => void {
  let disposed = false;
  let off: (() => void) | undefined;
  const take = (sent?: unknown) => {
    const left = takeRequest(parent);
    // Sent along: what one window stores is not at once in the other.
    const request = sent === undefined ? left : readProjectRequest(sent);
    if (request) useWindowRequest.setState({ request });
  };
  useWindowRequest.setState({ request: takeRequest(parent) ?? {} });
  void getCurrentWebviewWindow()
    .listen(NEW_PROJECT_REQUEST, ({ payload }) => take(payload))
    .then((u) => {
      if (disposed) return u();
      off = u;
      // One left between the first look and now.
      take();
    });
  return () => {
    disposed = true;
    off?.();
  };
}
