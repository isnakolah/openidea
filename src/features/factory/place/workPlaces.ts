/**
 * Tells the rest of the IDE in which folder the open tab works: the project, the worktree of a task or
 * the checkout of a pull request under review. Run, Build and the branch in the title bar follow it.
 */
import {
  call,
  commands,
  onIdeEvent,
  type FactorySnapshot,
  type TaskCard,
  type TaskDetail,
  type Worktree,
} from "@/platform/ipc";
import { isSameOrInside } from "@/platform/paths";
import { basename, dirname, relativePath, samePath, useProject } from "@/platform/project";
import { maybeEditorService, publishWorkPlaces, type EditorInput, type WorkPlace } from "@/workbench/contributions";
import { COLUMNS, columnOf, isOutside } from "../board/model";
import { nameOf, titleBeside } from "../shared/names";
import { taskOfTicket, ticketOf } from "../shared/ticketSummary";
import { useFactory } from "../store";
import { TASK_KIND, type TaskTab } from "../task/places";
import { TICKET_KIND, type TicketTab } from "../task/ticket";
import { worktreeOf } from "./context";

const PROJECT = "project";
/** Git tells about changes in bursts; its worktrees are read once after them. */
const SETTLED_MS = 250;

type Tree = Pick<Worktree, "path" | "branch" | "prunable">;
type Known = Pick<FactorySnapshot, "cards" | "setAside" | "members">;

interface Around {
  root: string;
  name: string;
  /** The main checkout, when the window has a worktree of it open. */
  repositoryRoot?: string | null;
}

/** Where a place is, before it has its order in the menu. */
interface Found {
  root: string;
  branch: string | null;
}

const idOf = ({ id, review }: TaskCard) => (review ? `pr:${review.pullRequest}` : `task:${id}`);

/** It is being worked on or looked at, so it may have a folder of its own. */
const hasBegun = (card: TaskCard) => {
  const column = columnOf(card);
  return column !== "planned" && column !== "done";
};

/** `key` as a whole word: "CRT-73" is not in "CRT-733". */
function names(text: string, key: string): boolean {
  const [where, what] = [text.toUpperCase(), key.toUpperCase()];
  const isWord = (at: number) => /[A-Z0-9]/.test(where[at] ?? "");
  for (let at = where.indexOf(what); at >= 0; at = where.indexOf(what, at + 1))
    if (!isWord(at - 1) && !isWord(at + what.length)) return true;
  return false;
}

/** Where the record or somebody at work says the task is; a Tester only has a copy of the candidate. */
function toldOf(card: TaskCard, factory: Known, details: ReadonlyMap<number, TaskDetail>): Found | null {
  const workspace = details.get(card.id)?.workspace;
  if (workspace?.state === "ready" && workspace.path) return { root: workspace.path, branch: workspace.branch };
  const member = factory.members.find(
    (m) => m.task === card.id && m.worktree && m.role !== "tester" && m.role !== "lead" && m.state !== "gone",
  );
  return member ? { root: member.worktree!, branch: member.branch } : null;
}

/** The worktrees the factory made: they stand side by side in a folder next to one of `roots`. */
function madeByFactory(trees: readonly Tree[], roots: readonly (string | null | undefined)[]): Tree[] {
  const beside = roots.flatMap((at) => (at ? [`${at}.worktrees`] : []));
  return trees.filter((t) => !t.prunable && beside.some((at) => samePath(at, dirname(t.path))));
}

/** The worktree the host made for `card`, by the branch and the folder it gives a task. */
function madeFor<T extends Tree>(card: TaskCard, trees: readonly T[]): T | undefined {
  if (card.review) return trees.find((t) => basename(t.path) === `pr-${card.review!.pullRequest}`);
  const branches = [card.pullRequest?.source, `factory/${card.id}`];
  const own = trees.find((t) => t.branch !== null && branches.includes(t.branch));
  if (own) return own;
  const key = ticketOf(card);
  return (
    trees.find((t) => basename(t.path) === `factory-${card.id}`) ??
    (key === null
      ? undefined
      : (trees.find((t) => names(basename(t.path), key)) ?? trees.find((t) => t.branch && names(t.branch, key))))
  );
}

/** The innermost of `all` that has `path` in it. */
const holderOf = <T>(all: readonly T[], folderOf: (one: T) => string, path: string): T | undefined =>
  all.filter((one) => isSameOrInside(path, folderOf(one))).sort((a, b) => folderOf(b).length - folderOf(a).length)[0];

/** The project and every task that has a folder of its own, in the order of the menu. */
export function placesOf(
  project: Around,
  factory: Known,
  details: ReadonlyMap<number, TaskDetail>,
  trees: readonly Tree[] = [],
): WorkPlace[] {
  const checkout = holderOf(trees, (t) => t.path, project.root);
  /** As Git has it now. A worktree it did not list yet may lie in the project's own folder. */
  const branchAt = (root: string) => {
    const tree = holderOf(trees, (t) => t.path, root);
    return tree && (tree !== checkout || samePath(root, project.root)) ? tree.branch : null;
  };
  const cards = factory.cards.filter(hasBegun);
  const found = new Map<TaskCard, Found>();
  const taken: string[] = [];
  const put = (card: TaskCard, at: Found) => {
    found.set(card, at);
    taken.push(at.root);
  };
  for (const card of cards) {
    const told = toldOf(card, factory, details);
    if (told) put(card, { ...told, branch: branchAt(told.root) ?? told.branch });
  }
  // The project may be a folder inside its repository; the task then works in the same folder of its worktree.
  const inside = checkout && checkout.path !== project.root ? relativePath(checkout.path, project.root) : "";
  const made = madeByFactory(trees, [project.root, project.repositoryRoot, checkout?.path]).map((t) => ({
    ...t,
    root: inside ? `${t.path}/${inside}` : t.path,
  }));
  // Nobody is on these: the folder is still there under the name the host gave it.
  for (const card of cards.filter((c) => !isOutside(c) && !found.has(c)).sort((a, b) => a.id - b.id)) {
    const free = made.filter((t) => !taken.some((root) => samePath(root, t.root)));
    const tree = madeFor(card, free);
    if (tree) put(card, { root: tree.root, branch: tree.branch });
  }

  const at = (card: TaskCard) => (card.review ? -1 : COLUMNS.indexOf(columnOf(card)));
  const tasks = [...found]
    // Opened with Edit There, the task's worktree is the project itself.
    .filter(([, { root }]) => !samePath(root, project.root))
    .sort(([a], [b]) => at(b) - at(a) || b.id - a.id);
  return [
    {
      id: PROJECT,
      root: project.root,
      ref: project.name,
      title: project.name,
      branch: checkout?.branch ?? null,
      task: null,
      isProject: true,
      order: 0,
    },
    ...tasks.map(([card, { root, branch }], i) => ({
      id: idOf(card),
      root,
      ref: nameOf(card),
      title: titleBeside(card),
      branch,
      task: card.id,
      isProject: false,
      order: i + 1,
    })),
  ];
}

/** The folders a tab says it is about: a file's path, or where a console or a comparison works. */
function foldersOf({ path, data }: EditorInput): string[] {
  const said = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
  const all = [path, said.path, said.cwd, said.root, said.repo];
  return all.filter((p): p is string => typeof p === "string" && p !== "");
}

/** The place the open tab works in. */
export function placeOfInput(
  input: EditorInput | null,
  places: readonly WorkPlace[],
  factory: Known,
  details: ReadonlyMap<number, TaskDetail>,
): string {
  if (!input) return PROJECT;
  const ofTask = (task: number | null | undefined) =>
    task == null ? undefined : places.find((p) => p.task === task && !p.isProject);
  if (input.kind === TASK_KIND) return ofTask((input.data as TaskTab | undefined)?.task)?.id ?? PROJECT;
  if (input.kind === TICKET_KIND) {
    const key = (input.data as TicketTab | undefined)?.key;
    return ofTask(key ? taskOfTicket(factory, key)?.id : null)?.id ?? PROJECT;
  }
  for (const folder of foldersOf(input)) {
    const place =
      holderOf(places, (p) => p.root, folder) ?? ofTask(worktreeOf(folder, factory, details.values())?.task);
    if (place) return place.id;
  }
  return PROJECT;
}

let starts = 0;
let stopAll = () => {};

/** Publishes the places and the tab's for as long as the factory's part of the window runs. */
export function startWorkPlaces(): () => void {
  if (starts++ === 0) stopAll = follow();
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    if (--starts === 0) stopAll();
  };
}

function follow(): () => void {
  let trees: { root: string; list: readonly Tree[] } | null = null;
  let reading = false;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const publish = () => {
    const { factory, details } = useFactory.getState();
    const { project } = useProject.getState();
    if (!factory || !project) return publishWorkPlaces({ factory: false, tab: null, places: [] });
    const { root, repositoryRoot } = project;
    const around = { root, repositoryRoot, name: project.displayName || project.name };
    const places = placesOf(around, factory, details, trees?.root === root ? trees.list : []);
    const tab = placeOfInput(maybeEditorService()?.activeInput?.() ?? null, places, factory, details);
    publishWorkPlaces({ factory: true, tab, places });
  };

  /** Without a factory Git is not asked. */
  const readTrees = async () => {
    const root = useProject.getState().project?.root;
    if (stopped || !root || !useFactory.getState().factory) return;
    if (reading) return void (again = true);
    reading = true;
    let list: readonly Tree[] | null = null;
    try {
      list = await call(commands.vcsWorktrees(null));
    } catch {
      // Without Git, or out of reach: what the factory says is all there is.
    }
    reading = false;
    if (stopped) return;
    if (list && useProject.getState().project?.root === root) {
      trees = { root, list };
      publish();
    }
    if (again) {
      again = false;
      void readTrees();
    }
  };
  const readSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void readTrees(), SETTLED_MS);
  };

  publish();
  void readTrees();
  const off = [
    useFactory.subscribe((s, before) => {
      if (s.factory === before.factory && s.details === before.details) return;
      publish();
      if (!s.factory) return;
      if (!before.factory) void readTrees();
      // A task begins or ends with its folder.
      else if (s.factory.cards !== before.factory.cards && begun(s.factory) !== begun(before.factory)) readSoon();
    }),
    useProject.subscribe((s, before) => {
      if (s.project === before.project) return;
      publish();
      if (s.project?.root !== before.project?.root) void readTrees();
    }),
    maybeEditorService()?.onActiveInputChange?.(publish) ?? (() => {}),
    onIdeEvent("vcsChanged", readSoon),
  ];
  return () => {
    stopped = true;
    clearTimeout(timer);
    off.forEach((stop) => stop());
    publishWorkPlaces({ factory: false, tab: null, places: [] });
  };
}

const begun = ({ cards }: Pick<FactorySnapshot, "cards">) =>
  cards
    .filter(hasBegun)
    .map((c) => c.id)
    .join();
