/** The project open in this window. */
import { confirmProjectTrust } from "./projectTrust";
import { create } from "zustand";
import { setContext } from "./context";
import { call, commands, type ProjectInfo, type Settings } from "./ipc";
import { isVirtualUri, virtualContainer, virtualName, virtualParent } from "./virtualDocs";

interface ProjectState {
  project: ProjectInfo | null;
  /** Effective settings (project-layered when a project is open). */
  settings: Settings | null;
  opening: boolean;
  openingPath: string | null;
  /** LightEdit: this window edits loose files without a project (`project` stays null). */
  lightEdit: boolean;
  lightEditCarriedUntitled?: ProjectInfo["carriedUntitled"];
}

export const useProject = create<ProjectState>(() => ({
  project: null,
  settings: null,
  opening: false,
  openingPath: null,
  lightEdit: false,
}));

useProject.subscribe((s) => setContext("projectOpening", s.openingPath !== null));

type Identified = Pick<ProjectInfo, "root" | "repositoryRoot">;

/**
 * The folder that identifies `project` across its checkouts: its main checkout (a worktree names
 * it), else its own root. What belongs to the project as a whole is kept under this.
 */
export function projectIdentity(project: Identified | null | undefined): string | null {
  return project ? (project.repositoryRoot ?? project.root) : null;
}

/** Whether this window shows a worktree of its project rather than the main checkout. */
export function isLinkedCheckout(project: Identified | null | undefined): boolean {
  return !!project?.repositoryRoot && project.repositoryRoot !== project.root;
}

/**
 * What changed between two projects of this window: nothing, the checkout it shows of the same
 * project (a worktree, or back to the main one), or the project. A checkout change swaps what
 * the window shows in place; only a project change starts over.
 */
export type ProjectChange = "none" | "checkout" | "project";

export function projectChange(next: Identified | null | undefined, prev: Identified | null | undefined): ProjectChange {
  if ((next?.root ?? null) === (prev?.root ?? null)) return "none";
  const identity = projectIdentity(next);
  return identity !== null && identity === projectIdentity(prev) ? "checkout" : "project";
}

/** `keepUntitled`: the window opens another project in place and keeps its untitled buffers. */
type LeaveGuard = (keepUntitled: boolean, saveConfirmed: boolean) => Promise<boolean>;
let leaveGuard: LeaveGuard | null = null;
let flushDrafts: (() => Promise<void>) | null = null;
let pendingOpen: Promise<unknown> | null = null;

/** Finish replacing this window's document registry before starting another open. */
function queueOpen<T>(open: () => Promise<T>): Promise<T> {
  const next = (pendingOpen ? pendingOpen.then(open, open) : open()).finally(() => {
    if (pendingOpen === next) pendingOpen = null;
  });
  pendingOpen = next;
  return next;
}

export function provideProjectDraftFlush(flush: () => Promise<void>): () => void {
  flushDrafts = flush;
  return () => {
    if (flushDrafts === flush) flushDrafts = null;
  };
}

/** Pause edits between the last draft flush and replacement of the document registry. */
async function withSyncedDrafts<T>(open: () => Promise<T>): Promise<T> {
  const { project, lightEdit } = useProject.getState();
  const flush = flushDrafts;
  if (!flush || (!project && !lightEdit)) return open();
  const { suspendKeyboardDispatch } = await import("./keymap");
  const focused = document.activeElement;
  const inert = document.body.hasAttribute("inert");
  if (focused instanceof HTMLElement) focused.blur();
  document.body.toggleAttribute("inert", true);
  const resumeKeys = suspendKeyboardDispatch();
  try {
    await flush();
    return await open();
  } finally {
    resumeKeys();
    document.body.toggleAttribute("inert", inert);
    if (!inert && focused instanceof HTMLElement && focused.isConnected) focused.focus();
  }
}

/** Installs the check run before this window leaves its project (unsaved changes). */
export function provideLeaveProjectGuard(guard: LeaveGuard): () => void {
  leaveGuard = guard;
  return () => {
    if (leaveGuard === guard) leaveGuard = null;
  };
}

let checkoutSwitch = false;

/**
 * Marks the window's coming open as a switch to another checkout of its project (after
 * `agentPrepareSwitch`): the checkout left keeps its runs, terminals and agents running.
 */
export function setCheckoutSwitch(on: boolean) {
  checkoutSwitch = on;
}

/** Whether the window is leaving its project for another checkout of it (see `setCheckoutSwitch`). */
export function leavingForCheckout(): boolean {
  return checkoutSwitch;
}

/**
 * False when the user chose to stay (another project in place, Close Project). Untitled buffers
 * follow the window only into another local project (`keepUntitled`); leaving for Welcome or a
 * remote host asks about them too.
 */
export function confirmLeaveProject(keepUntitled = true, saveConfirmed = false): Promise<boolean> {
  const s = useProject.getState();
  return (s.project || s.lightEdit) && leaveGuard ? leaveGuard(keepUntitled, saveConfirmed) : Promise.resolve(true);
}

let startupLaunch: Promise<void> | null = null;
let startupLaunchProject = false;

/** Installs this window's startup launch (the project it was started or created for, features/app/windows.ts). */
export function provideStartupLaunch(launch: Promise<void>) {
  startupLaunch = launch;
}

/** Notes that this window's startup launch opened the project itself (an explicit launch). */
export function markStartupLaunchedProject() {
  startupLaunchProject = true;
}

/** True when this window's project came from the startup launch, not from a session restore. */
export function startupLaunchedProject(): boolean {
  return startupLaunchProject;
}

/** Tests only. */
export function _resetStartupLaunchForTests() {
  startupLaunchProject = false;
}

/** Settles once the startup launch has opened its project (if any), so a restore doesn't race it. */
export function startupLaunchHandled(): Promise<void> {
  return (startupLaunch ?? Promise.resolve()).catch(() => {});
}

export function openProject(path: string): Promise<ProjectInfo> {
  return queueOpen(async () => {
    await confirmProjectTrust(path, "local");
    useProject.setState({ opening: true, openingPath: path });
    try {
      return await withSyncedDrafts(async () => {
        try {
          const project = await call(commands.openProject(path));
          useProject.setState({ project, settings: project.settings, lightEdit: false });
          return project;
        } catch (error) {
          // The open command may fail after replacing the previous project.
          const current = useProject.getState().project;
          if (current) {
            const project = await commands.projectCurrent().catch(() => undefined);
            if (project !== undefined && project?.root !== current.root)
              useProject.setState({ project, ...(project ? { settings: project.settings } : {}), lightEdit: false });
            if (project === null) await dropProjectSettings();
          }
          throw error;
        }
      });
    } finally {
      useProject.setState({ opening: false, openingPath: null });
    }
  });
}

/** Switches this window to LightEdit for the loose file `path` (kept when already in LightEdit). */
export function openLightEdit(path: string): Promise<void> {
  return queueOpen(() =>
    withSyncedDrafts(async () => {
      const { settings, carriedUntitled } = await call(commands.lightEditOpen(path));
      useProject.setState({ project: null, settings, lightEdit: true, lightEditCarriedUntitled: carriedUntitled });
    }),
  );
}

/** Switches this window to LightEdit without a file (File › New File from the welcome screen). */
export function openLightEditUntitled(): Promise<void> {
  return queueOpen(() =>
    withSyncedDrafts(async () => {
      const { settings, carriedUntitled } = await call(commands.lightEditOpenUntitled());
      useProject.setState({ project: null, settings, lightEdit: true, lightEditCarriedUntitled: carriedUntitled });
    }),
  );
}

export async function closeProject() {
  await commands.closeProject();
  useProject.setState({ project: null, lightEdit: false });
  await dropProjectSettings();
}

/** Without a project, its own values (a background image) must not stay on the welcome screen. */
async function dropProjectSettings() {
  await loadSettings().catch((e) => console.warn("cannot reload settings", e));
}

export async function loadSettings() {
  const root = () => useProject.getState().project?.root;
  const before = root();
  const settings = await commands.settingsGet();
  // A project opened meanwhile brought its own settings; these are of the one before it.
  if (root() === before) useProject.setState({ settings });
}

/** Joins and normalises POSIX-style paths returned by the backend. */
/** Path relative to `root`; a virtual document (library class) shows where it comes from. */
export function relativePath(root: string, path: string): string {
  if (isVirtualUri(path)) return [virtualContainer(path), virtualName(path)].filter(Boolean).join(" › ");
  return path.startsWith(root + "/") ? path.slice(root.length + 1) : path;
}

/** Project-relative directory of `path`; "" for files directly in `root`. */
export function relativeDir(root: string, path: string): string {
  if (isVirtualUri(path)) return virtualContainer(path);
  const dir = dirname(path);
  return dir === root ? "" : relativePath(root, dir);
}

export function basename(path: string): string {
  if (isVirtualUri(path)) return virtualName(path);
  // Windows paths (`C:\p\src`, `\\server\share`) separate with `\` too; on POSIX it is a file-name character.
  const windows = /^([A-Za-z]:[\\/]|\\\\)/.test(path);
  const i = windows ? Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) : path.lastIndexOf("/");
  return i < 0 ? path : path.slice(i + 1);
}

export function dirname(path: string): string {
  if (isVirtualUri(path)) return virtualParent(path);
  // Windows paths (`C:\p\src`, `\\server\share`) separate with `\` too; on POSIX it is a file-name character.
  const windows = /^([A-Za-z]:[\\/]|\\\\)/.test(path);
  const i = windows ? Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) : path.lastIndexOf("/");
  if (i <= 0) return "/";

  let parent = path.slice(0, i);
  if (/^[A-Za-z]:[/\\]/.test(path) && i === 2) parent = path.slice(0, 3);

  const unc = path.match(/^(\\\\[^\\]+\\[^\\]+)/)?.[1];
  if (unc && (path === unc || (parent.length < unc.length && unc.startsWith(parent)))) return unc;

  return parent;
}

/** One spelling for all of a path's, to keep something by it: what `samePath` compares. */
export function pathKey(path: string): string {
  const s = path.replace(/\\/g, "/");
  return /^[A-Za-z]:\//.test(s) ? s.toLowerCase() : s;
}

/** Paths compared as the OS does: Windows paths (`C:/…`, `c:\…`) without case. */
export const samePath = (a: string, b: string): boolean => pathKey(a) === pathKey(b);

/** The user-visible folder containing a file; workspace state is never a content root. */
export function projectFolder(project: ProjectInfo | null, path: string): { root: string; name: string } | null {
  if (!project) return null;
  if (!project.workspace) return project;
  const root = project.workspace.projects
    .filter((r) => path === r || path.startsWith(r + "/"))
    .sort((a, b) => b.length - a.length)[0];
  return root ? { root, name: basename(root) } : null;
}
