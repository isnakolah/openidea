/**
 * Sort and Commit: the Committer sorts the chosen changes into commits, the person looks at them and
 * edits them, and one button makes them. Nothing is pushed.
 */
import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { registerActions } from "@/platform/actions";
import { t, tx, txTemplate } from "@/platform/i18n";
import {
  call,
  commands,
  isCancelled,
  isErrorKind,
  IpcError,
  nextRequestId,
  onIdeEvent,
  type BranchInfo,
  type CommitRefusal,
  type FileStatus,
  type LeftFile,
  type OwnCommitPlan,
  type PlannedCommit,
  type RequestId,
  type SheetFile,
} from "@/platform/ipc";
import { isSameOrInside } from "@/platform/paths";
import { samePath, useProject } from "@/platform/project";
import { onWorkflowSettingsChange, workflowSettings } from "@/platform/workflowSettings";
import { stripAnsi } from "@/ui/ansi";
import { maybeEditorService, notifications, useWorkPlaces } from "@/workbench/contributions";
import { activeRepository } from "./activeRepository";
import { groupOf, isPartiallyStaged, renamedFromPath, type CheckState } from "./changes";
import { useChangelists } from "./changelists";
import { ensureCommitIdentity } from "./commitIdentity";
import { currentPlan } from "./commitSelection";
import { useCommit } from "./commitStore";
import { closeCommittedDiffs } from "./committedDiffs";
import { isModalCommit, showLocalChanges } from "./commitUi";
import { openVcsDiff, withChain, type DiffData, type DiffSide } from "./diffInput";
import { readConfiguredGitIdentity } from "./gitIdentity";
import { baseName, stripSlash } from "./model";
import { errorMessage, notify, saveAll } from "./ops";
import { repositoryPath } from "./repositoryPaths";
import { hideSecrets } from "./secretText";
import { refreshNow, repoOf, useVcs, vcsKindOf } from "./store";

const SORT_AND_COMMIT = "vcs.sortAndCommit";
const DONE_NOTICE = "vcs.sortAndCommit.done";
const MOVED_NOTICE = "vcs.sortAndCommit.moved";
const LOST_NOTICE = "vcs.sortAndCommit.lost";

// ---------------------------------------------------------------------------
// Which files, and where

type Choice = { repo: string; paths: string[]; count: number } | { why: string };

/** Why the commits can't be made in `repo` now: they go only where the branch widget says it is. */
function whereWrong(repo: string): string | null {
  const { operations } = useVcs.getState();
  if (operations[repo]) return "Finish or abort the merge or rebase first";
  const active = activeRepository();
  if (!active || !samePath(active, repo)) return "The title bar shows another repository than the one of these files";
  return null;
}

function choose(): Choice {
  const { available, status } = useVcs.getState();
  const { operation, amend } = useCommit.getState();
  if (!available) return { why: "There are no changes to commit" };
  if (operation) return { why: "Another commit is being made" };
  // The author in the options is then the one of the amended commit.
  if (amend) return { why: "Amend is on, and this makes new commits. Turn it off first" };
  const plan = currentPlan();
  const ticked = plan.included;
  const files = ticked.length ? ticked : status.filter((f) => groupOf(f));
  if (!files.length) return { why: "There are no changes to commit" };
  const repos = [...new Set(files.map((f) => repoOf(f.path)))];
  if (repos.length > 1) return { why: "These files are in more than one repository. Choose those of one" };
  const repo = repos[0];
  if (!repo || vcsKindOf(repo) !== "git") return { why: "These files are in no Git repository" };
  const wrong = whereWrong(repo);
  if (wrong) return { why: wrong };
  if (files.some((f) => groupOf(f) === "conflicts")) return { why: "Resolve the merge conflicts first" };
  const whole = new Set(plan.stage);
  const inPart = (f: FileStatus) => isPartiallyStaged(f) && !whole.has(stripSlash(f.path));
  if (ticked.length && (plan.partial.length || ticked.some(inPart)))
    return { why: "Only a part of a file is chosen. Choose the whole file, or use Commit for the part" };
  const paths = files.flatMap((f) => {
    const from = f.staged === "renamed" ? renamedFromPath(f) : null;
    return from ? [stripSlash(f.path), from] : [stripSlash(f.path)];
  });
  return { repo, paths, count: files.length };
}

const activePath = () => maybeEditorService()?.activeInput?.()?.path ?? null;

/** All that `choose` reads: typing the commit message changes none of it. */
function chosenFrom(): unknown[] {
  const v = useVcs.getState();
  const c = useCommit.getState();
  return [
    ...[v.available, v.status, v.root, v.roots, v.unavailableRoots, v.kinds, v.operations, v.repo, v.place],
    ...[c.operation, c.amend, c.groupByRepo, c.dialogList],
    ...[c.checks, c.excludedStagedRepos, c.excludedHunks, c.excludedHunkLines],
    ...[useChangelists.getState().state, useWorkPlaces.getState(), activePath()],
    ...[useProject.getState().project, useProject.getState().settings],
  ];
}

let known: { from: unknown[]; choice: Choice } | null = null;

/** The ticked files, else all of them; or why they can't be sorted now. */
function choice(): Choice {
  const from = chosenFrom();
  if (known?.from.every((value, i) => Object.is(value, from[i]))) return known.choice;
  known = { from, choice: choose() };
  return known.choice;
}

function onChoice(changed: () => void): () => void {
  const offs = [
    useVcs.subscribe(changed),
    useCommit.subscribe(changed),
    useChangelists.subscribe(changed),
    useWorkPlaces.subscribe(changed),
    useProject.subscribe(changed),
    onWorkflowSettingsChange((s) => s.vcs, changed),
    maybeEditorService()?.onActiveInputChange?.(changed),
  ];
  return () => offs.forEach((off) => off?.());
}

/** Why Sort and Commit is off, in English; null while it is on. */
function whyNot(): string | null {
  const now = choice();
  return "why" in now ? now.why : null;
}

export const useWhyNot = () => useSyncExternalStore(onChoice, whyNot);

export function useWhereWrong(repo: string | null): string | null {
  return useSyncExternalStore(onChoice, () => (repo ? whereWrong(repo) : null));
}

// ---------------------------------------------------------------------------
// The plan as the person left it

export interface Edit {
  plan: OwnCommitPlan;
  /** As it was before the person changed it. */
  read: OwnCommitPlan;
  /** Why a file that was put in had been left out. */
  was: Readonly<Record<string, LeftFile>>;
  /** The commit a file was in first. */
  home: Readonly<Record<string, string>>;
  /** The files in the order they came. */
  order: readonly string[];
}

export function editOf(plan: OwnCommitPlan): Edit {
  const home = plan.commits.flatMap((c) => c.files.map((f) => [f.path, c.id] as const));
  return {
    plan,
    read: plan,
    was: {},
    home: Object.fromEntries(home),
    order: [...plan.commits.flatMap((c) => c.files), ...plan.left.map((l) => l.file)].map((f) => f.path),
  };
}

/** Those with files. One without stays, so what was in it can come back. */
export const shownCommits = (plan: OwnCommitPlan) => plan.commits.filter((c) => c.files.length > 0);

export const holdsSecret = (left: LeftFile | undefined) =>
  !!left && (left.reason === "secret" || left.secrets.length > 0);

export const leftFile = (plan: OwnCommitPlan, path: string) => plan.left.find((l) => l.file.path === path);

export const commitOf = (plan: OwnCommitPlan, path: string) =>
  plan.commits.find((c) => c.files.some((f) => f.path === path));

const inOrder = <T>(edit: Edit, items: readonly T[], path: (item: T) => string): T[] =>
  [...items].sort((a, b) => edit.order.indexOf(path(a)) - edit.order.indexOf(path(b)));

const without = (commits: readonly PlannedCommit[], path: string): PlannedCommit[] =>
  commits.map((c) => ({ ...c, files: c.files.filter((f) => f.path !== path) }));

export function leaveOut(edit: Edit, path: string): Edit {
  const file = commitOf(edit.plan, path)?.files.find((f) => f.path === path);
  if (!file) return edit;
  const left: LeftFile = edit.was[path] ?? {
    file,
    reason: "yours",
    why: "You left it out",
    by: null,
    secrets: [],
    decision: "leftOut",
    canDiscard: false,
    movedTo: null,
  };
  return {
    ...edit,
    plan: {
      ...edit.plan,
      commits: without(edit.plan.commits, path),
      left: inOrder(edit, [...edit.plan.left, left], (l) => l.file.path),
    },
  };
}

/** A name for a commit of one file. It is written into the history, so it is not translated. */
function subjectFor(file: SheetFile): string {
  const verb = file.state === "added" ? "Add" : file.state === "deleted" ? "Remove" : "Change";
  return `${verb} ${baseName(file.path)}`;
}

/**
 * Puts a file into the commit `to`: without it, where it was first, else into the first one, else into a new one.
 * One with a secret goes in only with `sure`: the person saw its change and says it holds none.
 */
export function putInto(edit: Edit, path: string, to?: string, sure = false): Edit {
  const { plan } = edit;
  const left = leftFile(plan, path);
  const file = left?.file ?? commitOf(plan, path)?.files.find((f) => f.path === path);
  if (!file || (!sure && holdsSecret(left))) return edit;
  const id = to ?? edit.home[path] ?? shownCommits(plan)[0]?.id ?? `new:${path}`;
  const commits = without(plan.commits, path);
  if (!commits.some((c) => c.id === id)) commits.push({ id, subject: subjectFor(file), body: null, files: [] });
  return {
    ...edit,
    was: left ? { ...edit.was, [path]: left } : edit.was,
    plan: {
      ...plan,
      commits: commits.map((c) =>
        c.id === id ? { ...c, files: inOrder(edit, [...c.files, file], (f) => f.path) } : c,
      ),
      left: plan.left.filter((l) => l !== left),
    },
  };
}

/** An empty subject changes nothing. */
export function sayInstead(edit: Edit, id: string, subject: string, body: string | null): Edit {
  const said = subject.replace(/\s+/g, " ").trim();
  const rest = body?.replace(/\r\n?/g, "\n").trim() || null;
  const now = edit.plan.commits.find((c) => c.id === id);
  if (!said || !now || (now.subject === said && now.body === rest)) return edit;
  const commits = edit.plan.commits.map((c) => (c === now ? { ...c, subject: said, body: rest } : c));
  return { ...edit, plan: { ...edit.plan, commits } };
}

/** All that is in `left` was in `seen` when the person said that it is no secret. */
const wasSeen = (left: LeftFile, seen: LeftFile | undefined) =>
  !!seen && holdsSecret(seen) && left.secrets.every((s) => seen.secrets.some((o) => o.print === s.print));

/**
 * `plan`, which was read anew, arranged as in `old`: its commits, messages, moves, order and what is left out.
 * `whole` is false when a file or a message of the person could not stay as it was. With `resort` only what the
 * person moved or named stays, and the rest is sorted as in `plan`.
 */
export function keepEdits(old: Edit, plan: OwnCommitPlan, resort = false): { edit: Edit; whole: boolean } {
  const all = [...plan.commits.flatMap((c) => c.files), ...plan.left.map((l) => l.file)];
  const files = new Map(all.map((f) => [f.path, f]));
  const placed = new Set<string>();
  const was: Record<string, LeftFile> = {};
  let whole = true;

  const named = (commit: PlannedCommit) => {
    const first = old.read.commits.find((c) => c.id === commit.id);
    return !first || first.subject !== commit.subject || first.body !== commit.body;
  };
  const stays = (path: string) => {
    const now = commitOf(old.plan, path);
    return !resort || now?.id !== commitOf(old.read, path)?.id || (!!now && named(now));
  };

  const commits = old.plan.commits.map((commit): PlannedCommit => {
    const theirs = commit.files.filter((f) => stays(f.path));
    const stay = theirs.flatMap(({ path }) => {
      const file = files.get(path);
      if (!file) return [];
      const left = leftFile(plan, path);
      const before = old.was[path];
      if (left && holdsSecret(left) && !wasSeen(left, before)) {
        whole = false;
        return [];
      }
      placed.add(path);
      if (left) was[path] = left;
      else if (before && !holdsSecret(before)) was[path] = { ...before, file };
      return [file];
    });
    if (theirs.length && !stay.length && named(commit)) whole = false;
    return { ...commit, files: stay };
  });

  const left = old.plan.left.flatMap((before): LeftFile[] => {
    const { path } = before.file;
    const file = files.get(path);
    const now = leftFile(plan, path);
    // What only stayed out for its secret goes where it is now.
    if (!file || !stays(path) || (!now && holdsSecret(before))) return [];
    placed.add(path);
    const byPerson = before.decision === "leftOut" && !holdsSecret(now);
    return [now && !byPerson ? now : { ...before, file }];
  });
  left.push(...plan.left.filter((l) => !placed.has(l.file.path)));

  const loose = new Set(all.map((f) => f.path).filter((path) => !placed.has(path)));
  const added: PlannedCommit[] = [];
  // A commit that nothing is left of does not come back with a file.
  const there = ([path, id]: [string, string]) =>
    placed.has(path) && (!resort || commits.some((c) => c.id === id && c.files.length));
  const home = Object.fromEntries(Object.entries(old.home).filter(there));
  for (const commit of plan.commits) {
    const more = commit.files.filter((f) => loose.has(f.path));
    if (!more.length) continue;
    const id = `${plan.id}:${commit.id}`;
    added.push({ ...commit, id, files: more });
    for (const file of more) home[file.path] = id;
  }

  const known = old.order.filter((path) => files.has(path));
  const order = [...known, ...editOf(plan).order.filter((path) => !known.includes(path))];
  const edit: Edit = { plan, read: plan, was, home, order };
  edit.plan = {
    ...plan,
    commits: [...commits, ...added],
    left: inOrder(edit, left, (l) => l.file.path),
    fallback: resort ? plan.fallback : old.plan.fallback,
  };
  // What was sorted anew counts from here on as it is now.
  const first = old.read.commits.map((c) => ({ ...c, files: c.files.filter((f) => !loose.has(f.path)) }));
  edit.read = old.plan === old.read ? edit.plan : { ...old.read, commits: [...first, ...added] };
  return { edit, whole };
}

/** Why `path` is or was left out: what was found in it stays hidden wherever it goes. */
const reasonFor = ({ plan, was }: Edit, path: string) => leftFile(plan, path) ?? was[path];

/** The plan as it is made. A file that holds no secret after all is on both lists, with what the person looked at. */
export function toMake(edit: Edit, commits: PlannedCommit[]): OwnCommitPlan {
  const { plan, was } = edit;
  const said = commits
    .flatMap((c) => c.files)
    .flatMap(({ path }): LeftFile[] => {
      const left = was[path];
      return left && holdsSecret(left) ? [{ ...left, decision: "included" }] : [];
    });
  return { ...plan, commits, left: [...plan.left, ...said] };
}

const SIGNED = "Signed-off-by: ";

/** `body` with a last line that signs the commit off, like `git commit --signoff`. */
export function signedOff(body: string | null, person: string): string {
  const line = SIGNED + person;
  const text = body?.trimEnd() ?? "";
  if (text.split("\n").includes(line)) return text;
  if (!text) return line;
  const last = text.split(/\n\s*\n/).pop()!;
  const trailers = last.split("\n").every((l) => /^[A-Za-z][A-Za-z-]*: \S/.test(l));
  return `${text}${trailers ? "\n" : "\n\n"}${line}`;
}

// ---------------------------------------------------------------------------
// What is going on

interface Failure {
  text: string;
  /** What Git or a hook wrote. */
  output: string | null;
  /** The files could not be read again: the plan from before is still there. */
  reading?: boolean;
  /** Reading again shows what to do about it. */
  again?: boolean;
}

interface Sorting {
  step: "closed" | "reading" | "plan";
  project: string | null;
  repo: string | null;
  paths: readonly string[];
  /** Files that are read. */
  count: number;
  edit: Edit | null;
  creating: boolean;
  /** The branch or the files are not those that were read. */
  stale: boolean;
  failure: Failure | null;
  selected: string | null;
  /** The commit whose message is being written. */
  editing: string | null;
  /** The change of the selected file, for a view that shows it beside the list. */
  shown: DiffData | null;
  /** The plan, or the button, just came and takes the keyboard. */
  arrived: boolean;
  /** The line above the diff was answered and is gone: the keyboard goes to the file in the list. */
  answered: boolean;
}

const CLOSED: Sorting = {
  step: "closed",
  project: null,
  repo: null,
  paths: [],
  count: 0,
  edit: null,
  creating: false,
  stale: false,
  failure: null,
  selected: null,
  editing: null,
  shown: null,
  arrived: false,
  answered: false,
};

export const useSorting = create<Sorting>(() => CLOSED);

/** Goes up whenever what is running no longer matters. */
let turn = 0;
let running: RequestId | null = null;
/** Cancel was pressed while the commits are made, also before the host was asked. */
let stopping = false;

const projectRoot = () => useProject.getState().project?.root ?? null;

function stopRunning() {
  if (running !== null) void commands.cancelRequest(running).catch(() => {});
}

function failureOf(error: unknown): Failure | null {
  if (isCancelled(error)) return null;
  const [text = "", ...rest] = stripAnsi(errorMessage(error)).trim().split("\n");
  return { text: txTemplate(text), output: rest.join("\n").trim() || null };
}

type Refusal = Exclude<CommitRefusal, "changedSincePlan">;

/** Why no commit was made and what to do, for what the host refuses itself. `again`: reading again shows it. */
const REFUSALS: Record<Refusal, (file: string) => Pick<Failure, "text" | "again">> = {
  // "Not a Secret" counts for one file, and for what was found in it then.
  secretUnanswered: (file) => ({
    text: tx`${file} holds a secret without an answer. Read again, then leave it out or mark it “Not a Secret” too.`,
    again: true,
  }),
  secretAdded: (file) => ({
    text: tx`A Git hook put a secret into ${file}. Take it out of the file or the hook, then read again.`,
    again: true,
  }),
  secretInMessage: () => ({ text: tx("The message of a commit holds a secret. Edit the message and take it out.") }),
  secretInAuthor: () => ({ text: tx("The author or the date holds a secret. Change it in the commit options.") }),
  nothingToCommit: () => ({ text: tx("No file is in a commit. Include at least one.") }),
  twoRepositories: () => ({
    text: tx("Two repositories of this project are at the same commit. Use the Commit button instead."),
  }),
};

/** What to show after the commits were not made; `"stale"` when the plan is not that of the files any more. */
function refusalOf(error: unknown): Failure | "stale" | null {
  const data = error instanceof IpcError && error.data?.type === "commitRefused" ? error.data : null;
  if (data?.why === "changedSincePlan" || isErrorKind(error, "outOfSync")) return "stale";
  return data ? { ...REFUSALS[data.why](data.file ?? ""), output: null } : failureOf(error);
}

/** A notice that offers to take a move back is there. */
let moved = false;

function forgetMoved() {
  if (moved) notifications().expire?.(MOVED_NOTICE);
  moved = false;
}

type Kept = Pick<Sorting, "project" | "repo" | "paths" | "count" | "selected" | "stale"> & { edit: Edit };

/** The plan that is read again, with the person's edits. It comes back when that is cancelled or fails. */
let kept: Kept | null = null;

function close(more: Partial<Sorting> = {}) {
  turn++;
  kept = null;
  forgetMoved();
  stopRunning();
  useSorting.setState({ ...CLOSED, ...more });
}

/** Back to the plan that was being read again. */
function comeBack(failure: Failure | null) {
  const back = kept;
  close(
    back
      ? { ...back, step: "plan", failure: failure && { ...failure, reading: true }, arrived: true }
      : { failure, arrived: true },
  );
}

/** The files of a choice made before that still have changes; all of them when none has. */
function stillChanged<T extends { paths: readonly string[]; count: number }>(chosen: T): T {
  const files = useVcs.getState().status.filter((f) => chosen.paths.includes(stripSlash(f.path)));
  const there = new Set(files.flatMap((f) => [stripSlash(f.path), renamedFromPath(f)]));
  const paths = chosen.paths.filter((path) => there.has(path));
  return paths.length ? { ...chosen, paths, count: files.length } : chosen;
}

/** The file to show of a plan that was read again: the same one, or the next to it. */
function selectedIn(edit: Edit, before: Kept): string | null {
  const { plan } = before.edit;
  const all = [...shownCommits(plan).flatMap((c) => c.files), ...plan.left.map((l) => l.file)].map((f) => f.path);
  const at = all.indexOf(before.selected ?? "");
  const near = [...all.slice(Math.max(at, 0)), ...all.slice(0, Math.max(at, 0)).reverse()];
  return near.find((path) => edit.order.includes(path)) ?? edit.order[0] ?? null;
}

/** Reads the chosen files: `again` is a choice made before, `keep` the plan whose edits stay (see `keepEdits`). */
async function read(
  again?: { repo: string; paths: readonly string[]; count: number },
  keep: Kept | null = null,
  resort = false,
) {
  const first = again ?? choice();
  if ("why" in first) return;
  const mine = ++turn;
  kept = keep;
  forgetMoved();
  useSorting.setState({ ...CLOSED, step: "reading", project: projectRoot(), ...first, arrived: true });
  try {
    await saveAll();
    await refreshNow();
    if (mine !== turn) return;
    // What was only in the editor may be a change since.
    const chosen = again ? stillChanged(again) : choice();
    if ("why" in chosen) {
      close({ failure: { text: tx(chosen.why), output: null }, arrived: true });
      return;
    }
    useSorting.setState({ ...chosen });
    const request = nextRequestId();
    running = request;
    const plan = await call(commands.factoryCommitPlan([...chosen.paths], request)).finally(() => {
      if (running === request) running = null;
    });
    if (mine !== turn) return;
    kept = null;
    const { edit, whole } = keep ? keepEdits(keep.edit, plan, resort) : { edit: editOf(plan), whole: true };
    const selected = keep ? selectedIn(edit, keep) : (edit.order[0] ?? null);
    useSorting.setState({ step: "plan", edit, selected, arrived: true });
    if (!whole)
      notify({ key: LOST_NOTICE, level: "info", title: tx("Some of your edits to the plan could not be kept.") });
  } catch (error) {
    if (mine === turn) comeBack(failureOf(error));
  }
}

/** Starts to read, unless it already goes on. */
export function sortChanges() {
  if (useSorting.getState().step === "closed") void read();
}

function planToKeep(): Kept | null {
  const { edit, project, repo, paths, count, selected, stale } = useSorting.getState();
  return edit && { edit, project, repo, paths, count, selected, stale };
}

/** What the person edited stays. The rest of a plan nobody sorted is sorted anew. */
export function readAgain() {
  const { step, creating, edit, repo, paths, count } = useSorting.getState();
  if (step !== "plan" || creating || !repo || !edit) return;
  void read({ repo, paths, count }, edit.plan === edit.read ? null : planToKeep(), !!edit.plan.fallback);
}

/** After Rollback or Delete of the file at `path`: the rest of the plan stays as the person left it. */
export async function afterDiscard(path: string) {
  await refreshNow();
  const { step, creating, stale, edit, repo, paths, count } = useSorting.getState();
  if (step !== "plan" || creating || !repo || !edit) return;
  const { status } = useVcs.getState();
  // The question was answered with Cancel.
  if (!stale && status.some((f) => samePath(stripSlash(f.path), path))) return;
  const only = [...edit.plan.commits.flatMap((c) => c.files), ...edit.plan.left.map((l) => l.file)];
  if (only.every((f) => samePath(repositoryPath(repo, f.path), path))) close({ arrived: true });
  else {
    // The plan names a file that is gone.
    useSorting.setState({ stale: true });
    await read({ repo, paths, count }, planToKeep());
  }
}

/** Stops what runs: commits that are being made are taken back, and the plan stays. */
export function cancelSorting() {
  const { step, creating } = useSorting.getState();
  if (creating) {
    stopping = true;
    stopRunning();
  } else if (step === "reading") comeBack(null);
  else if (step !== "closed") close({ arrived: true });
}

export function editPlan(change: (edit: Edit) => Edit) {
  const { edit, creating } = useSorting.getState();
  if (edit && !creating) useSorting.setState({ edit: change(edit) });
}

/** In or out. A file that is the first of a new commit asks for its message at once. */
export function toggleFile(path: string) {
  const { edit } = useSorting.getState();
  if (!edit) return;
  if (commitOf(edit.plan, path)) editPlan((e) => leaveOut(e, path));
  else takeIn(path);
}

function takeIn(path: string, sure = false) {
  const { edit } = useSorting.getState();
  if (!edit) return;
  editPlan((e) => putInto(e, path, undefined, sure));
  const id = commitOf(useSorting.getState().edit!.plan, path)?.id;
  if (id?.startsWith("new:") && !edit.plan.commits.some((c) => c.id === id)) useSorting.setState({ editing: id });
}

/** Include and Not a Secret above the diff: the file stays in sight, and Undo leaves it out again. */
export function includeShown(path: string, sure: boolean) {
  const { edit: before, creating } = useSorting.getState();
  if (!before || creating) return;
  takeIn(path, sure);
  const { edit, editing } = useSorting.getState();
  const into = edit && commitOf(edit.plan, path);
  if (!into) return;
  void showFile(path);
  // A new commit asks for its message, and that field has the keyboard.
  if (editing !== into.id) useSorting.setState({ answered: true });
  const name = baseName(path);
  moved = true;
  notify({
    key: MOVED_NOTICE,
    level: "info",
    title:
      before.home[path] === into.id ? tx`${name} is in its commit again.` : tx`${name} goes into “${into.subject}”.`,
    actions: [
      {
        label: "Undo",
        undo: true,
        run: () => {
          // The same plan, not one that was read since.
          if (useSorting.getState().edit?.order === before.order) editPlan((e) => leaveOut(e, path));
        },
      },
    ],
  });
}

// ---------------------------------------------------------------------------
// Making the commits, and taking them back

interface Made {
  commits: string[];
  before: Pick<Sorting, "project" | "repo" | "paths" | "count" | "edit" | "selected">;
  checks: ReadonlyMap<string, CheckState>;
  stop: () => void;
}

let made: Made | null = null;

function forgetMade() {
  if (!made) return;
  made.stop();
  made = null;
  notifications().expire?.(DONE_NOTICE);
}

/** Undo is there until the commits are pushed or are not the last ones any more. */
function watchMade(repo: string, commits: readonly string[]): () => void {
  const last = commits[commits.length - 1];
  const pushed = (branch: BranchInfo | null) => !!branch?.upstream && branch.ahead < commits.length;
  let on = true;
  const off = useVcs.subscribe((s, before) => {
    const head = s.heads[repo]?.headCommit;
    if (s.heads !== before.heads && head && head !== last) return forgetMade();
    if (s.branch !== before.branch && s.branchRoot === repo && pushed(s.branch)) return forgetMade();
    if (before.remoteBusy && !s.remoteBusy)
      void call(commands.vcsBranchInfo(repo)).then(
        (branch) => {
          if (on && pushed(branch)) forgetMade();
        },
        () => {},
      );
  });
  return () => {
    on = false;
    off();
  };
}

const absolute = (repo: string, files: readonly SheetFile[]) =>
  files.flatMap((f) => [f.path, ...(f.from ? [f.from] : [])]).map((path) => repositoryPath(repo, path));

export async function createCommits() {
  const { step, edit, repo, creating, stale, project, paths, count, selected } = useSorting.getState();
  if (step !== "plan" || !edit || !repo || creating || stale) return;
  if (whereWrong(repo) || useCommit.getState().operation || !shownCommits(edit.plan).length) return;
  const mine = turn;
  const { author, authorDate, runHooks, signOff } = useCommit.getState();
  stopping = false;
  useSorting.setState({ creating: true, failure: null, editing: null });
  useCommit.setState({ operation: "commit" });
  let commits = shownCommits(edit.plan);
  const committed = absolute(
    repo,
    commits.flatMap((c) => c.files),
  );
  try {
    if (!(await ensureCommitIdentity([repo], false))) return;
    if (signOff) {
      const { name, email } = await readConfiguredGitIdentity(repo);
      if (name && email) commits = commits.map((c) => ({ ...c, body: signedOff(c.body, `${name} <${email}>`) }));
    }
    await saveAll();
    const wrong = whereWrong(repo);
    if (stopping || mine !== turn || projectRoot() !== project) return;
    if (wrong) {
      useSorting.setState({ failure: { text: tx(wrong), output: null } });
      return;
    }
    const request = nextRequestId();
    running = request;
    const plan = { ...toMake(edit, commits), author: author.trim() || null, authorDate, runHooks };
    const done = await call(commands.factoryCommitCreate(plan, request)).finally(() => {
      if (running === request) running = null;
    });
    if (projectRoot() !== project) return;
    const ticks = useCommit.getState().checks;
    const gone = (path: string) => committed.includes(stripSlash(path));
    useCommit.setState({ checks: new Map([...ticks].filter(([path]) => !gone(path))) });
    close({ arrived: true });
    await refreshNow();
    void closeCommittedDiffs(committed);
    if (projectRoot() !== project) return;
    forgetMade();
    made = {
      commits: done.commits,
      before: { project, repo, paths, count, edit, selected },
      checks: new Map([...ticks].filter(([path]) => gone(path))),
      stop: watchMade(repo, done.commits),
    };
    notify({
      key: DONE_NOTICE,
      level: "info",
      tone: "ok",
      title: t("vcs.sort.done", { count: done.commits.length, branch: done.branch }),
      body: done.note ? txTemplate(done.note) : undefined,
      actions: [{ label: "Undo", run: () => void undoCommits(), undo: true }],
    });
  } catch (error) {
    if (mine !== turn) return;
    const refusal = refusalOf(error);
    useSorting.setState(refusal === "stale" ? { stale: true } : { failure: refusal });
  } finally {
    useCommit.setState({ operation: null });
    if (mine === turn) useSorting.setState({ creating: false });
  }
}

async function undoCommits() {
  const taken = made;
  if (!taken || taken.before.project !== projectRoot()) return;
  if (useSorting.getState().creating || useCommit.getState().operation) {
    const body = tx("Another commit is being made");
    notify({ level: "warning", title: tx("Could not take the commits back"), body });
    return;
  }
  // HEAD moves now, and that is no reason to forget them.
  taken.stop();
  made = null;
  useCommit.setState({ operation: "commit" });
  try {
    await call(commands.factoryCommitUndo(taken.commits));
    notifications().expire?.(DONE_NOTICE);
    await refreshNow();
    if (taken.before.project !== projectRoot()) return;
    useCommit.setState((s) => ({ checks: new Map([...s.checks, ...taken.checks]) }));
    close({ ...taken.before, step: "plan", arrived: true });
    showLocalChanges("changes");
  } catch (error) {
    notifications().expire?.(DONE_NOTICE);
    notify({ level: "error", title: tx("Could not take the commits back"), body: failureOf(error)?.text });
  } finally {
    useCommit.setState({ operation: null });
  }
}

// ---------------------------------------------------------------------------
// The change of a file

const ABSENT = { type: "text", text: "", absent: true } as const;

async function diffOf(edit: Edit, repo: string, file: SheetFile): Promise<DiffData> {
  const { plan } = edit;
  const path = repositoryPath(repo, file.path);
  const source = file.from ? repositoryPath(repo, file.from) : path;
  const stat = { added: file.added, removed: file.removed };
  const added = file.state === "added";
  const deleted = file.state === "deleted";
  const reason = reasonFor(edit, file.path);
  if (!holdsSecret(reason)) {
    const before: DiffSide = added
      ? { ...ABSENT, label: "(does not exist)" }
      : { type: "rev", rev: "HEAD", label: plan.branch, path: file.from ? source : undefined };
    return { path, left: before, right: deleted ? { ...ABSENT, label: "(deleted)" } : { type: "worktree" }, stat };
  }
  // From the disk, as the host read it: the lines of the findings are those of the saved file.
  const [before, after] = await Promise.all([
    added ? null : call(commands.vcsFileAt(source, "HEAD")).catch(() => null),
    deleted ? null : call(commands.fsReadText(path)).catch(() => null),
  ]);
  const text = hideSecrets({ before, after }, reason!.secrets, !useSorting.getState().stale);
  return {
    path,
    left: added
      ? { ...ABSENT, label: "(does not exist)" }
      : { type: "text", text: text.before ?? "", label: plan.branch },
    right: deleted
      ? { ...ABSENT, label: "(deleted)" }
      : { type: "text", text: text.after ?? tx("This file can't be shown"), label: "Your version" },
    stat,
  };
}

let shows = 0;

/** Selects a file and shows its change. `keys`: the arrows went over it; `open`: it was asked for by itself. */
export async function showFile(path: string, by: "click" | "keys" | "open" = "click") {
  const { edit, repo, selected } = useSorting.getState();
  if (!edit || !repo) return;
  const mine = ++shows;
  useSorting.setState({ selected: path, ...(selected !== path && { shown: null }) });
  const { plan } = edit;
  const files = [...shownCommits(plan).flatMap((c) => c.files), ...plan.left.map((l) => l.file)];
  const all = await Promise.all(files.map((file) => diffOf(edit, repo, file)));
  if (mine !== shows || useSorting.getState().step !== "plan") return;
  const at = files.findIndex((f) => f.path === path);
  if (at < 0) return;
  const data = withChain(all, at);
  useSorting.setState({ shown: data });
  if (isModalCommit()) {
    if (by === "open" || (by === "click" && !useCommit.getState().diffPreview)) await openVcsDiff(data);
  } else if (by === "open" || workflowSettings().vcs.diffAsEditorTab) {
    await openVcsDiff(data, { preview: true, focus: by === "open" });
  }
}

/** F7 past the last change went on to another file, in a diff beside the list. */
export function showNeighbour(next: DiffData) {
  const path = next.path && planFileAt(next.path);
  shows++;
  useSorting.setState({ shown: next, ...(path && { selected: path }) });
}

type Shown = Pick<Sorting, "step" | "edit" | "repo">;

/** Finds the file whose own change `data` shows; null for every other diff. */
function fileOf(data: DiffData, { step, edit, repo }: Shown): ((file: SheetFile) => boolean) | null {
  if (step !== "plan" || !edit || !repo || data.context || data.embedded || data.middle) return null;
  const { left, right } = data;
  const before =
    left.type === "text" ? left.absent || left.label === edit.plan.branch : left.type === "rev" && left.rev === "HEAD";
  const after = right.type === "text" ? right.absent || right.label === "Your version" : right.type === "worktree";
  if (!before || !after) return null;
  return (file) => samePath(repositoryPath(repo, file.path), stripSlash(data.path));
}

/** The left-out file whose change `data` shows, for the line above it. */
export function leftOutIn(data: DiffData, state: Shown): LeftFile | null {
  const is = fileOf(data, state);
  return (is && state.edit!.plan.left.find((l) => is(l.file))) ?? null;
}

/** Where the file `data` shows is in the plan: "Left out, 1/3 files". */
export function counterIn(data: DiffData, state: Shown): string | undefined {
  const is = fileOf(data, state);
  if (!is) return undefined;
  const { plan } = state.edit!;
  const commits = shownCommits(plan).flatMap((c) => c.files);
  const at = commits.findIndex(is);
  if (at >= 0) return t("vcs.sort.commitAt", { at: at + 1, count: commits.length });
  const left = plan.left.findIndex((l) => is(l.file));
  return left < 0 ? undefined : t("vcs.sort.leftOutAt", { at: left + 1, count: plan.left.length });
}

/** The file of the plan at an absolute path. */
export function planFileAt(path: string): string | null {
  const { edit, repo } = useSorting.getState();
  if (!edit || !repo) return null;
  return edit.order.find((file) => samePath(repositoryPath(repo, file), stripSlash(path))) ?? null;
}

// ---------------------------------------------------------------------------

/** Marks a plan whose branch or files changed, and closes one of another project. */
function watchPlan(): () => void {
  const offs = [
    onIdeEvent("fsChanged", (e) => {
      const { step, repo, edit, creating, stale } = useSorting.getState();
      if (step !== "plan" || !repo || !edit || creating || stale) return;
      const files = [...edit.plan.commits.flatMap((c) => c.files), ...edit.plan.left.map((l) => l.file)];
      const paths = absolute(repo, files);
      const changed = new Set([...e.created, ...e.modified].map(stripSlash));
      const removed = e.removed.map(stripSlash);
      if (paths.some((path) => changed.has(path) || removed.some((gone) => isSameOrInside(path, gone))))
        useSorting.setState({ stale: true });
    }),
    useVcs.subscribe(({ heads }, before) => {
      const { step, repo, edit, creating, stale } = useSorting.getState();
      if (heads === before.heads || step !== "plan" || !repo || !edit || creating || stale) return;
      const head = heads[repo];
      if (head && (head.head !== edit.plan.branch || head.headCommit !== edit.plan.head))
        useSorting.setState({ stale: true });
    }),
    useProject.subscribe((s, before) => {
      if (s.project?.root === before.project?.root) return;
      forgetMade();
      close();
    }),
  ];
  return () => {
    offs.forEach((off) => off());
    forgetMade();
    close();
  };
}

/** The action is there while the project has a factory. */
export function trackSortAndCommit(): () => void {
  let dispose: (() => void) | null = null;
  const sync = () => {
    const { factory } = useWorkPlaces.getState();
    if (factory && !dispose) {
      const offs = [
        watchPlan(),
        registerActions([
          {
            id: SORT_AND_COMMIT,
            title: "Sort and Commit…",
            description: "The Committer groups the files, writes the messages and shows them to you first",
            category: "Git",
            icon: "role-committer",
            keywords: ["committer", "group", "split", "message"],
            when: "vcsAvailable",
            enabled: () => useSorting.getState().step !== "closed" || !whyNot(),
            run: () => {
              showLocalChanges("changes");
              sortChanges();
            },
          },
        ]),
      ];
      dispose = () => offs.forEach((off) => off());
    } else if (!factory && dispose) {
      dispose();
      dispose = null;
    }
  };
  sync();
  const off = useWorkPlaces.subscribe(sync);
  return () => {
    off();
    dispose?.();
    dispose = null;
  };
}
