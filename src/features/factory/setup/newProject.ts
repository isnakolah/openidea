/**
 * A new project from one sentence. A review belongs to a window's project, and the window may have none, so the folder
 * is made first, then its repository, then it is opened, and only then the Lead is asked. Each step can be tried again
 * on its own. The factory writes nothing into the folder until the review is accepted.
 */
import { create } from "zustand";
import { Channel } from "@tauri-apps/api/core";
import { executeAction, executeActionOrThrow } from "@/platform/actions";
import { logError } from "@/platform/errorLog";
import { tx } from "@/platform/i18n";
import {
  call,
  commands,
  isCancelled,
  isErrorKind,
  isTauri,
  nextRequestId,
  type RemoteTarget,
  type ScaffoldEvent,
} from "@/platform/ipc";
import { dirname, useProject } from "@/platform/project";
import { isRemoteWindow, remoteLocation, useRemote } from "@/platform/remote";
import { folderName, numbered } from "./folderName";
import { isUnaccepted, startSetup, useSetup } from "./store";
import { openInParent, resumeInParent } from "./openInParent";
import { FACTORY_KIND, REMOTE_KIND } from "@/workbench/contributions";
import { useDialogWindow } from "@/workbench/dialogWindow";

/** The folder that was made, by where it was asked for. */
interface Made {
  location: string;
  name: string;
  /** The person named it. */
  typed: boolean;
  /** The server it is on; `null` for this computer. */
  target: RemoteTarget | null;
}

/** What the person said, until a review holds it. */
export interface Wish {
  idea: string;
  /** A kind's id; `null` leaves it to the Lead. */
  kind: string | null;
  /** The folder made for it; `null` waits for the next folder opened on a server. */
  root: string | null;
  made?: Made;
}

type Step = "folder" | "repository" | "open" | "start";

interface NewProjectState {
  open: boolean;
  /** Shown in New Project or on Welcome, which draw it; otherwise it has a dialog of its own. */
  hosted: boolean;
  idea: string;
  kind: string | null;
  /** A server's name; `null` for this computer. */
  server: string | null;
  location: string;
  /** As the person typed it; `null` while it follows the sentence. */
  name: string | null;
  /** The first name like `like` that nothing in `location` has. */
  free: { location: string; like: string; name: string } | null;
  /** The step at work. */
  busy: Step | null;
  /** The step that did not work, which the next try begins with. */
  failed: Step | null;
  /** What is wrong, in the person's words; under its field when it is about one. */
  problem: { text: string; field: "name" | "location" | null } | null;
  made: (Made & { root: string }) | null;
}

const FRESH: NewProjectState = {
  open: false,
  hosted: false,
  idea: "",
  kind: null,
  server: null,
  location: "",
  name: null,
  free: null,
  busy: null,
  failed: null,
  problem: null,
  made: null,
};

export const useNewProject = create<NewProjectState>(() => FRESH);
const now = useNewProject.getState;
const set = useNewProject.setState;

const WISH_KEY = "openidea.factory.wish";
const LOCATION_KEY = "openidea.factory.location";
/** Where File › New Project last made one. */
const NEW_PROJECT_KEY = "openidea.newProject.location";
/** More folders of one name than this are not looked through. */
const MOST_ALIKE = 99;

/** The server this window works on. Every command of the four steps runs there. */
const targetHere = (): RemoteTarget | null => useRemote.getState().session?.target ?? null;
const machine = (target: RemoteTarget | null) => (target ? remoteLocation(target, "/") : "");
/** The same path on another machine is another folder. */
const isHere = (made: { target: RemoteTarget | null }) => machine(made.target) === machine(targetHere());
/** Each server has a parent folder of its own. */
const locationKey = () => [LOCATION_KEY, machine(targetHere())].filter(Boolean).join(".");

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
    const { name, location } = v.made ?? {};
    const made =
      typeof name === "string" && typeof location === "string"
        ? { location, name, typed: !!v.made?.typed, target: v.made?.target ?? null }
        : undefined;
    return { idea: v.idea, kind: v.kind ?? null, root: v.root ?? null, ...(made && { made }) };
  } catch {
    return null;
  }
}
export const keepWish = (wish: Wish | null) => write(WISH_KEY, wish && JSON.stringify(wish));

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

/** The name the folder gets, as far as it is known now. */
export function shownName({ name, idea, kind, location, free }: NewProjectState): string {
  if (name !== null) return name.trim();
  const like = folderName(idea, kind);
  return free?.like === like && free.location === location.trim() ? free.name : like;
}

const parentOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), 1));

/** The kept sentence belongs to the project this window shows: only the Lead is left to ask. */
const isOpenHere = (wish: Wish | null) =>
  !!wish?.root &&
  wish.root === useProject.getState().project?.root &&
  isHere(wish.made ?? { target: null });

/**
 * "New Factory Project". `said`: the sentence typed elsewhere. What is under way or waits for an answer in this
 * window comes first; otherwise New Project opens on the factory's form.
 */
export function showNewProject(said?: string) {
  // Closed while a step was still at work: it goes on where it is.
  if (now().busy) return set({ open: true });
  if (!said || said === keptWish()?.idea) {
    if (isOpenHere(keptWish())) return void continueWish();
    const { setup } = useSetup.getState();
    if (isUnaccepted(setup) && setup.idea) return set({ ...FRESH, open: true, idea: setup.idea });
  }
  void executeAction("file.newProject", { kind: FACTORY_KIND, ...(said && { text: said }) });
}

/** The Lead is asked where the project is open: the New Project window leaves it to its project window. */
function resume(wish: Wish): void {
  const { parent } = useDialogWindow.getState();
  if (!parent) return void continueWish();
  resumeInParent(parent, wish);
  set(FRESH);
}

/** The form is shown in New Project or on Welcome: with `said`, or with the sentence kept from last time. */
export function beginNewProject(said?: string) {
  // It was closed there while a step was still at work.
  if (now().busy) return set({ open: true, hosted: true });
  const { project, settings } = useProject.getState();
  const kept = keptWish();
  const wish: Wish | null = said && said !== kept?.idea ? { idea: said, kind: null, root: null } : kept;
  if (wish && isOpenHere(wish)) return resume(wish);
  const made = wish?.root && wish.made && isHere(wish.made) ? { ...wish.made, root: wish.root } : null;
  set({
    ...FRESH,
    open: true,
    hosted: true,
    idea: wish?.idea ?? "",
    kind: wish?.kind ?? null,
    made,
    name: made?.typed ? made.name : null,
    location:
      made?.location ||
      read(locationKey()) ||
      (isRemoteWindow()
        ? dirname(useRemote.getState().session!.root)
        : settings?.general?.defaultProjectDirectory?.trim() ||
          read(NEW_PROJECT_KEY) ||
          (project ? parentOf(project.root) : "")),
  });
  if (!now().location && isTauri() && !isRemoteWindow())
    void import("@tauri-apps/api/path")
      .then((p) => p.homeDir())
      .then((home) => set((s) => (s.location ? s : { location: home })))
      .catch(() => {});
}

export const closeNewProject = () => set({ open: false, hosted: false });
/** The form is gone from New Project or Welcome; the dialog may have taken over by then. */
export const leaveForm = () => set((s) => (s.hosted ? { open: false, hosted: false } : s));

/** A change of the form; what was wrong with a field is looked at again. */
export function changeForm(change: Partial<Pick<NewProjectState, "idea" | "kind" | "server" | "location" | "name">>) {
  set((s) => ({ ...change, problem: s.problem?.field ? null : s.problem }));
}

/** The parent folder, kept for the next project too. */
export function chooseLocation(location: string) {
  write(locationKey(), location);
  changeForm({ location });
}

const isMade = (location: string, name: string) => {
  const { made } = now();
  return made?.location === location && made.name === name;
};
const taken = (location: string, name: string) => call(commands.scaffoldTargetTaken(location, name));

async function freeName(location: string, like: string): Promise<string> {
  for (let n = 1; n < MOST_ALIKE; n++) {
    const name = numbered(like, n);
    // oxlint-disable-next-line no-await-in-loop -- the first free one is wanted
    if (isMade(location, name) || !(await taken(location, name))) return name;
  }
  return numbered(like, MOST_ALIKE);
}

const isTaken = (name: string) => ({
  text: tx`${name} is already there and not empty. Choose another name.`,
  field: "name" as const,
});

/** Looks whether the folder is there already: a name from the sentence gets a number, a typed one is refused. */
export async function checkName(): Promise<void> {
  const { idea, kind, name: typed, location: at, busy } = now();
  const location = at.trim();
  if (busy || !isTauri() || locationError(location)) return;
  const like = folderName(idea, kind);
  const same = () => {
    const s = now();
    return !s.busy && s.location === at && s.name === typed && (typed !== null || folderName(s.idea, s.kind) === like);
  };
  try {
    if (typed === null) {
      const name = await freeName(location, like);
      if (same()) set({ free: { location, like, name } });
    } else if (!nameError(typed)) {
      const name = typed.trim();
      if (!isMade(location, name) && (await taken(location, name)) && same()) set({ problem: isTaken(name) });
    }
  } catch {
    // Making the folder says what is wrong there.
  }
}

/** Why a step did not work and what to do; what the host said goes to the log. */
function why(step: Step, e: unknown, name: string, location: string): NewProjectState["problem"] {
  const text = e instanceof Error ? e.message : String(e);
  const about = (said: string, field: "location" | null = null) => ({ text: said, field });
  const { lost } = useRemote.getState();
  if (lost && !isCancelled(e))
    return about(
      step === "folder"
        ? tx`The connection to ${lost} was lost. Try again when it is back.`
        : tx`The folder ${name} is made, but the connection to ${lost} was lost. Try again when it is back.`,
    );
  if (step === "folder") {
    if (/already exists and is not empty/.test(text)) return isTaken(name);
    if (isErrorKind(e, "permissionDenied") || /permission denied|read-only/i.test(text))
      return about(tx`OpenIDEA may not write in ${location}. Choose another folder.`, "location");
    return about(tx`The folder could not be made in ${location}. Check that there is room, or choose another folder.`);
  }
  if (step === "repository")
    return about(
      /git executable not found|xcode-select|developer tools|No such file or directory|program not found/i.test(text)
        ? tx`The folder ${name} is made, but Git is not installed. Install Git, then try again.`
        : tx`The folder ${name} is made, but it could not become a Git repository. Try again.`,
    );
  return about(
    isCancelled(e)
      ? tx`The folder ${name} is made, but it is not open yet. Try again to open it.`
      : tx`The folder ${name} is made, but it could not be opened. Try again.`,
  );
}

const makeFolder = (location: string, name: string) =>
  call(
    commands.scaffoldCreate(
      { generator: "empty", location, name, git: false, values: {} },
      nextRequestId(),
      new Channel<ScaffoldEvent>(),
    ),
  );

async function makeRepository(root: string): Promise<void> {
  try {
    await call(commands.factoryNewRepository(root));
  } catch (e) {
    // A server from before this command, or a window with an untrusted project: the start makes the repository.
    const { message } = e as Error;
    const older = isErrorKind(e, "protocol") && / is not available remotely$/.test(message);
    const restricted = isErrorKind(e, "unavailable") && /Restricted Mode/.test(message);
    if (!older && !restricted) throw e;
  }
}

/** Makes the folder and its repository and opens it, from the step that did not work the last time. */
export async function createProject(): Promise<void> {
  const { idea: said, kind, location: at, name: typed, busy, made: before } = now();
  const [idea, location] = [said.trim(), at.trim()];
  if (busy || !idea) return;
  if (before && isHere(before) && useProject.getState().project?.root === before.root) {
    const wish = { idea, kind, root: before.root, made: before };
    keepWish(wish);
    return useDialogWindow.getState().parent ? resume(wish) : continueWish();
  }
  if (!isTauri())
    return set({ problem: { text: tx("A folder can only be made in the desktop app."), field: null }, failed: null });
  const target = before && !isHere(before) ? before.target : targetHere();
  if (target?.kind === "devContainer")
    return set({
      problem: {
        text: tx("A dev container holds one project. Create the new one from a window outside it."),
        field: null,
      },
      failed: null,
    });
  const noPlace = locationError(location);
  if (noPlace) return set({ problem: { text: noPlace, field: "location" } });
  const noName = typed === null ? null : nameError(typed);
  if (noName) return set({ problem: { text: noName, field: "name" } });

  let step = "folder" as Step;
  let name = shownName(now());
  const begin = (next: Step) => {
    step = next;
    set({ busy: next });
  };
  const openMade = async (root: string) => {
    begin("open");
    const wish = { idea, kind, root, made: now().made! };
    keepWish(wish);
    const { parent } = useDialogWindow.getState();
    if (parent) await openInParent(parent, wish);
    else await executeActionOrThrow("file.openMadeProject", { path: root, target });
    // Another window has it, and goes on there with the kept sentence.
    if (useProject.getState().project?.root !== root || !isHere({ target })) set(FRESH);
    else step = "start";
  };
  // Opening it can have cost the window its server, where the folder is ready: only that is left to do.
  const ready = before && !isHere(before) ? before.root : null;
  set({ busy: step, failed: null, problem: null });
  try {
    if (ready !== null) {
      await openMade(ready);
      return;
    }
    if (typed === null) name = await freeName(location, folderName(idea, kind));
    const there = await taken(location, name);
    let root = isMade(location, name) && there ? before!.root : null;
    if (root === null) {
      if (there) return set({ problem: isTaken(name) });
      root = await makeFolder(location, name);
    }
    const made = { location, name, typed: isMade(location, name) ? before!.typed : typed !== null, target, root };
    // From now on the folder keeps its name, also when the sentence changes.
    set({ made, name });
    write(locationKey(), location);
    keepWish({ idea, kind, root, made });

    begin("repository");
    await makeRepository(root);
    // Cancelled meanwhile: the folder waits for the next time.
    if (!now().open) return;

    await openMade(root);
  } catch (e) {
    if (!isCancelled(e)) logError(`new factory project (${step})`, e);
    const problem = why(step, e, name, location);
    set({ problem, failed: problem?.field ? null : step });
  } finally {
    // Once the project is open here, `continueWish` has the dialog.
    // The project's change has started it; a start that failed by now is for the person to try again.
    if (step !== "start") set({ busy: null });
    else if (now().failed !== "start") await continueWish();
  }
}

/** The factory lives where the project does: a server's folder is opened over SSH first. */
export function connectServer(show: (kind: string) => void): void {
  const { idea, kind } = now();
  keepWish({ idea: idea.trim(), kind, root: null });
  show(REMOTE_KIND);
}

let going: { root: string; done: Promise<void> } | null = null;

/** Goes on with a kept sentence once the window shows its folder. */
export function continueWish(): Promise<void> {
  const wish = keptWish();
  const root = useProject.getState().project?.root;
  if (!root) return Promise.resolve();
  // Both the one who opened the project and the change of the project ask for it.
  if (going?.root === root) return going.done;
  if (!wish || (wish.root === null ? !isRemoteWindow() : wish.root !== root || !isHere(wish.made ?? { target: null })))
    return Promise.resolve();
  const mine = { root, done: goOn(wish, root) };
  going = mine;
  return mine.done.finally(() => {
    if (going === mine) going = null;
  });
}

async function goOn(wish: Wish, root: string): Promise<void> {
  const { idea, kind, made } = wish;
  set({
    ...FRESH,
    open: true,
    idea,
    kind,
    busy: "start",
    location: made?.location ?? "",
    name: made?.name ?? null,
    made: made ? { ...made, root } : { location: "", name: "", typed: false, target: targetHere(), root },
  });
  const known = useSetup.getState().setup?.idea === idea;
  const started = known || (await startSetup({ idea, kind, sources: null, host: null })) !== null;
  // Another project is open by now; the sentence waits for this one.
  if (useProject.getState().project?.root !== root) return set((s) => (s.made?.root === root ? FRESH : s));
  if (started) {
    keepWish(null);
    return set({ busy: null, made: null });
  }
  const { error } = useSetup.getState();
  // The host's sentences for a person begin with a capital; anything else is for the log.
  const told = !!error && /^[\p{Lu}\p{Script=Han}]/u.test(error) && !/os error/.test(error);
  const reason = told ? tx(error).replace(/[.。]$/, "") : "";
  if (error && !told) logError("new factory project (start)", error);
  set({
    busy: null,
    failed: "start",
    problem: {
      text: reason
        ? tx`The project is open, but the Lead could not start: ${reason}. Try again.`
        : tx("The project is open, but the Lead could not start. Try again."),
      field: null,
    },
  });
}
