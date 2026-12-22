/**
 * A new project from one sentence. A review belongs to a window's project and a window needs a
 * folder, so the review happens in an empty draft folder under the app's own data. The project's
 * folder is made only once the review is accepted: the accepted answers are kept aside, the new
 * folder is opened, and there they are given again and accepted, also after a restart.
 */
import { create } from "zustand";
import { Channel } from "@tauri-apps/api/core";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands, isTauri, nextRequestId, type ScaffoldEvent, type Setup } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { isRemoteWindow } from "@/platform/remote";
import { acceptSetup, blockers, editSetup, startSetup, useSetup } from "./store";

/** What a review came to, for giving it again in another folder. */
export type Accepted = Pick<Setup, "kind" | "questions" | "limits" | "team" | "delegation" | "plan">;

/** What the person said, until a review holds it. */
export interface Wish {
  idea: string;
  /** A kind's id; `null` leaves it to the Lead. */
  kind: string | null;
  /** The folder made for it; `null` waits for the next folder opened on a server. */
  root: string | null;
  /** The review was accepted in its draft folder: here it is only given again. */
  accepted?: Accepted;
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
const DRAFTS_KEY = "openidea.factory.drafts";
const DRAFTS = "factory-drafts";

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
    return { idea: v.idea, kind: v.kind ?? null, root: v.root ?? null, ...(v.accepted && { accepted: v.accepted }) };
  } catch {
    return null;
  }
}
export const keepWish = (wish: Wish | null) => write(WISH_KEY, wish && JSON.stringify(wish));

/** Where a draft's project will go. */
interface Draft {
  location: string;
  name: string;
  /** Made already, by an attempt that did not get to its end. */
  made?: string;
}
const drafts = (): Record<string, Draft> => {
  try {
    return (JSON.parse(read(DRAFTS_KEY) ?? "null") as Record<string, Draft> | null) ?? {};
  } catch {
    return {};
  }
};
const keepDraft = (root: string, draft: Draft | null) => {
  const { [root]: _, ...others } = drafts();
  write(DRAFTS_KEY, JSON.stringify(draft ? { ...others, [root]: draft } : others));
};
const joined = (location: string, name: string) => `${location.replace(/[/\\]+$/, "")}/${name}`;

/** Whether `root` is a folder that only holds a review. */
export const isDraft = (root: string) => root.split(/[/\\]/).at(-2) === DRAFTS;
/** The folder the project of the review in `root` gets. */
export function goesTo(root: string): string | null {
  const draft = drafts()[root];
  return draft ? joined(draft.location, draft.name) : isDraft(root) ? null : root;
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

export function showNewProject() {
  const { project, settings } = useProject.getState();
  const wish = keptWish();
  useNewProject.setState({
    ...FRESH,
    open: true,
    idea: wish?.idea ?? "",
    kind: wish?.kind ?? null,
    location:
      settings?.general?.defaultProjectDirectory?.trim() ||
      read(LOCATION_KEY) ||
      (project && !isRemoteWindow() ? parentOf(project.root) : ""),
  });
}

export const closeNewProject = () => useNewProject.setState({ open: false });

const makeFolder = (location: string, name: string, git: boolean) =>
  call(
    commands.scaffoldCreate(
      { generator: "empty", location, name, git, values: {} },
      nextRequestId(),
      new Channel<ScaffoldEvent>(),
    ),
  );
const taken = (name: string) => tx`${name} already exists there and is not empty.`;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Opens a draft folder for the review, which goes on there (`continueWish`). */
export async function openDraft(): Promise<void> {
  const { idea, kind, location, name: typed, busy } = useNewProject.getState();
  if (busy) return;
  if (!isTauri()) return useNewProject.setState({ error: tx("A folder can only be made in the desktop app.") });
  const name = typed.trim();
  useNewProject.setState({ busy: true, error: null });
  try {
    if (await call(commands.scaffoldTargetTaken(location, name))) throw new Error(taken(name));
    const home = joined((await commands.appInfo()).dataDir, DRAFTS);
    // An earlier draft of this name holds nothing but the IDE's own files.
    const used = await call(commands.scaffoldTargetTaken(home, name));
    const root = used ? joined(home, name) : await makeFolder(home, name, false);
    write(LOCATION_KEY, location);
    keepDraft(root, { location, name });
    keepWish({ idea: idea.trim(), kind, root });
    useNewProject.setState({ open: false });
    await executeAction("file.openPaths", [root]);
  } catch (e) {
    useNewProject.setState({ error: message(e) });
  } finally {
    useNewProject.setState({ busy: false });
  }
}

/** Accepts a review held in a draft folder: makes the project's own folder and goes on there. */
export async function acceptDraft(root: string): Promise<void> {
  const { setup, busy } = useSetup.getState();
  if (!setup || busy || blockers(setup).length) return;
  const draft = drafts()[root];
  if (!draft)
    return useSetup.setState({
      error: tx("Where this project should go is not known. Start again with New Factory Project."),
    });
  useSetup.setState({ busy: true, error: null });
  try {
    let { made } = draft;
    if (!made) {
      if (await call(commands.scaffoldTargetTaken(draft.location, draft.name))) throw new Error(taken(draft.name));
      made = await makeFolder(draft.location, draft.name, true);
      keepDraft(root, { ...draft, made });
    }
    const { idea, kind, questions, limits, team, delegation, plan } = setup;
    const accepted = { kind, questions, limits, team, delegation, plan };
    keepWish({ idea: idea ?? "", kind: kind.id, root: made, accepted });
    // The same window may show the new folder at once, with a review of its own.
    useSetup.setState({ busy: false });
    await executeAction("file.openPaths", [made]);
  } catch (e) {
    useSetup.setState({ busy: false, error: message(e) });
  }
}

/** Gives an accepted review again, step by step; `false` when a step was refused. */
async function giveAgain(accepted: Accepted): Promise<boolean> {
  for (const { id, answer } of accepted.questions) {
    const now = useSetup.getState().setup?.questions.find((q) => q.id === id);
    if (!now) return false;
    // oxlint-disable-next-line no-await-in-loop -- each edit is made on the revision the one before it left
    if (now.answer !== answer && !(await editSetup({ type: "answer", question: id, option: answer }))) return false;
  }
  const { limits, team, delegation, plan } = accepted;
  return (
    (await editSetup({ type: "setLimits", limits })) &&
    (await editSetup({ type: "setTeam", team })) &&
    (await editSetup({ type: "setDelegation", delegation })) &&
    (await editSetup({ type: "setPlan", plan }))
  );
}

/** The project's folder is open: the review accepted in the draft starts its factory. */
async function finish({ idea, kind, root, accepted }: Wish & { accepted: Accepted }): Promise<void> {
  if (!(await startSetup({ idea, kind, sources: [], host: null }))) return;
  const same = await giveAgain(accepted);
  // Never tried twice: from here on the review in this folder is the one that counts.
  keepWish(null);
  if (!same || !(await acceptSetup())) return void (await executeAction("factory.setup.open"));
  for (const [from, draft] of Object.entries(drafts())) {
    if (draft.made !== root) continue;
    keepDraft(from, null);
    void commands.removeRecentProject(from).catch(() => undefined);
  }
  await executeAction("factory.setup.started");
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
  if (wish.accepted) return finish({ ...wish, accepted: wish.accepted });
  useNewProject.setState({ ...FRESH, open: true, idea: wish.idea, kind: wish.kind });
  if (useSetup.getState().setup?.idea === wish.idea) return keepWish(null);
  if (await startSetup({ idea: wish.idea, kind: wish.kind, sources: [], host: null })) keepWish(null);
}
