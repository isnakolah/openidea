/**
 * A new project from one sentence. A review belongs to a window's project and a window needs a
 * folder, so an empty one is made first, where the person said. The factory writes nothing into it
 * until the review is accepted.
 */
import { create } from "zustand";
import { Channel } from "@tauri-apps/api/core";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands, isTauri, nextRequestId, type ScaffoldEvent } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { isRemoteWindow } from "@/platform/remote";
import { startSetup, useSetup } from "./store";

/** What the person said, until a review holds it. */
export interface Wish {
  idea: string;
  /** A kind's id; `null` leaves it to the Lead. */
  kind: string | null;
  /** The folder made for it; `null` waits for the next folder opened on a server. */
  root: string | null;
}

interface NewProjectState {
  open: boolean;
  idea: string;
  kind: string | null;
  /** A server's name; `null` for this computer. */
  server: string | null;
  location: string;
  name: string;
  busy: boolean;
  error: string | null;
}

const FRESH: NewProjectState = {
  open: false,
  idea: "",
  kind: null,
  server: null,
  location: "",
  name: "",
  busy: false,
  error: null,
};

export const useNewProject = create<NewProjectState>(() => FRESH);

const WISH_KEY = "openidea.factory.wish";
const LOCATION_KEY = "openidea.factory.location";
/** Where File › New Project last made one. */
const NEW_PROJECT_KEY = "openidea.newProject.location";

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage is off: the sentence lives as long as this window.
  }
};

export function keptWish(): Wish | null {
  try {
    const v = JSON.parse(read(WISH_KEY) ?? "null") as Partial<Wish> | null;
    if (typeof v?.idea !== "string" || !v.idea) return null;
    return { idea: v.idea, kind: v.kind ?? null, root: v.root ?? null };
  } catch {
    return null;
  }
}
export const keepWish = (wish: Wish | null) => write(WISH_KEY, wish && JSON.stringify(wish));

const joined = (location: string, name: string) => `${location.replace(/[/\\]+$/, "")}/${name}`;
const absolute = (path: string) => /^(\/|\\\\|[A-Za-z]:[/\\])/.test(path);

/** Why no folder can be made in `location`, or `null`. */
export function locationError(location: string): string | null {
  const l = location.trim();
  if (!l) return tx("Choose where the folder goes");
  return absolute(l) ? null : tx("Enter an absolute location");
}

/** Why `name` can't name a folder, or `null`. */
export function nameError(name: string): string | null {
  const n = name.trim();
  if (!n) return tx("Enter a name");
  if (/[/\\:*?"<>|]/.test(n) || n.startsWith(".")) return tx("The name contains characters a folder name cannot have");
  return null;
}

/** "A booking site for a small restaurant: tables…" → "booking-site-small-restaurant". */
export function suggestName(idea: string): string {
  const small = new Set(["a", "an", "the", "for", "of", "to", "and", "with", "in", "on", "that", "where", "my", "our"]);
  const first = idea.split(/[.:;,\n]/)[0] ?? "";
  const words = first.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return words
    .filter((w) => !small.has(w))
    .slice(0, 4)
    .join("-");
}

const parentOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), 1));

/** `said`: the sentence typed elsewhere; without it the one kept from last time. */
export function showNewProject(said?: string) {
  const { project, settings } = useProject.getState();
  const wish = said ? { idea: said, kind: null } : keptWish();
  useNewProject.setState({
    ...FRESH,
    open: true,
    idea: wish?.idea ?? "",
    kind: wish?.kind ?? null,
    location:
      settings?.general?.defaultProjectDirectory?.trim() ||
      read(LOCATION_KEY) ||
      read(NEW_PROJECT_KEY) ||
      (project && !isRemoteWindow() ? parentOf(project.root) : ""),
  });
  if (!useNewProject.getState().location && isTauri())
    void import("@tauri-apps/api/path")
      .then((p) => p.homeDir())
      .then((home) => useNewProject.setState((s) => (s.location ? s : { location: home })))
      .catch(() => {});
}

export const closeNewProject = () => useNewProject.setState({ open: false });

const makeFolder = (location: string, name: string) =>
  call(
    commands.scaffoldCreate(
      { generator: "empty", location, name, git: true, values: {} },
      nextRequestId(),
      new Channel<ScaffoldEvent>(),
    ),
  );
const taken = (name: string) => tx`${name} already exists there and is not empty.`;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Makes the project's folder and opens it; the review goes on there (`continueWish`). */
export async function openProject(): Promise<void> {
  const { idea, kind, location: typed, name: own, busy } = useNewProject.getState();
  if (busy) return;
  if (!isTauri()) return useNewProject.setState({ error: tx("A folder can only be made in the desktop app.") });
  const location = typed.trim();
  useNewProject.setState({ busy: true, error: null });
  try {
    const name = own.trim() || suggestName(idea);
    // Made by an attempt whose window was never opened, unless it was deleted since.
    const before = joined(location, name);
    const made = keptWish()?.root === before && (await call(commands.scaffoldTargetTaken(location, name)));
    let root = before;
    if (!made) {
      const free = own.trim() ? name : await call(commands.scaffoldFreeName(location, name));
      if (await call(commands.scaffoldTargetTaken(location, free))) throw new Error(taken(free));
      root = await makeFolder(location, free);
    }
    write(LOCATION_KEY, location);
    keepWish({ idea: idea.trim(), kind, root });
    useNewProject.setState({ open: false });
    await executeAction("file.openPaths", [root]);
  } catch (e) {
    useNewProject.setState({ open: true, error: message(e) });
  } finally {
    useNewProject.setState({ busy: false });
  }
}

/** The factory lives where the project does: a server's folder is opened over SSH first. */
export async function connectServer(): Promise<void> {
  const { idea, kind } = useNewProject.getState();
  keepWish({ idea: idea.trim(), kind, root: null });
  useNewProject.setState({ open: false });
  await executeAction("remote.connect");
}

/** Goes on with a kept sentence once the window shows its folder. */
export async function continueWish(): Promise<void> {
  const wish = keptWish();
  const root = useProject.getState().project?.root;
  if (!wish || !root) return;
  if (wish.root === null ? !isRemoteWindow() : wish.root !== root) return;
  useNewProject.setState({ ...FRESH, open: true, idea: wish.idea, kind: wish.kind });
  if (useSetup.getState().setup?.idea === wish.idea) return keepWish(null);
  if (await startSetup({ idea: wish.idea, kind: wish.kind, sources: null, host: null })) keepWish(null);
}
