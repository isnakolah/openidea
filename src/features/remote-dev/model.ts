/** File › Remote Development…: state of the connection's form and the folder browser helpers. */
import { create } from "zustand";
import type { RemoteEntry } from "@/platform/ipc";
export { remoteStageLabel as stageLabel } from "@/platform/remote";

/** `forms`: how many forms of New Project in this page show the progress. `inWindow`: connecting for its window. */
export const useConnectDialog = create<{ forms: number; inWindow: boolean }>(() => ({ forms: 0, inWindow: false }));

/** A form is shown until the returned function is called. */
export function shownConnectForm(): () => void {
  useConnectDialog.setState((s) => ({ forms: s.forms + 1 }));
  return () => useConnectDialog.setState((s) => ({ forms: s.forms - 1 }));
}

/** The Windows share of `distro` that the folder picker browses for a WSL project. */
export function wslSharePath(distro: string): string {
  return `\\\\wsl.localhost\\${distro}`;
}

/** The parent of absolute POSIX path `path` (`/` stays `/`). */
export function remoteParent(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  const i = trimmed.lastIndexOf("/");
  return i <= 0 ? "/" : trimmed.slice(0, i);
}

/** The folders of a listing, sorted by name (hidden ones last). */
export function browsableFolders(entries: readonly RemoteEntry[]): RemoteEntry[] {
  const hidden = (e: RemoteEntry) => e.name.startsWith(".");
  return entries
    .filter((e) => e.isDir)
    .sort((a, b) => Number(hidden(a)) - Number(hidden(b)) || a.name.localeCompare(b.name));
}

/** The directory a listing of `requested` stands for (`~` resolves on the server). */
export function listedDirectory(requested: string, entries: readonly RemoteEntry[]): string {
  if (requested.startsWith("/")) return requested.replace(/(.)\/+$/, "$1");
  const first = entries[0];
  return first ? remoteParent(first.path) : requested;
}
