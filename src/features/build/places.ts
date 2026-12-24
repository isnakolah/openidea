/**
 * How the last build of each folder went: the project's own and those of its worktrees. The host keeps
 * the record (`build_marks`), whoever built. What this window builds is laid over it at once, so the
 * hammer never waits for an answer. The words for it are here too.
 */
import { create } from "zustand";
import { useContextKeys } from "@/platform/context";
import { dateFormatOptions, formatClock, formatDay } from "@/platform/dateFormat";
import { t, tx } from "@/platform/i18n";
import {
  call,
  commands,
  isTauri,
  onIdeEvent,
  type BuildMark,
  type BuildMessage,
  type BuildResultKind,
  type FileEntry,
  type RunOwner,
} from "@/platform/ipc";
import { isAbsolutePath, isSameOrInside } from "@/platform/paths";
import { basename, pathKey, samePath, useProject } from "@/platform/project";
import { detectProjectTypes, hasDotnetMarker } from "@/ui/projectType";
import { placeOfRoot, useWorkPlaces, type PlaceState, type WorkPlace } from "@/workbench/contributions";
import type { BuildStatus } from "./model";

// ---------------------------------------------------------------------------
// Where a build goes

/** `useWorkPlace` outside a component. */
export function workPlaceNow(): WorkPlace | null {
  const { project } = useProject.getState();
  if (!project) return null;
  const itself = placeOfRoot(project.root);
  const { kept, tab, places } = useWorkPlaces.getState();
  if (kept === "project") return itself;
  const found = places.find((p) => p.id === kept) ?? places.find((p) => p.id === tab);
  // Places of the project before this one are not its own.
  return found && placeOfRoot(found.root) ? found : itself;
}

/** The worktree `path` is in, or `null` for the project's own folder. */
export function worktreeOfPath(path: string): string | null {
  const inside = useWorkPlaces
    .getState()
    .places.filter((p) => !p.isProject && isSameOrInside(pathKey(path), pathKey(p.root)) && placeOfRoot(p.root))
    .sort((a, b) => b.root.length - a.root.length);
  return inside[0]?.root ?? null;
}

// ---------------------------------------------------------------------------
// The marks

export const useBuildMarks = create<{ marks: readonly BuildMark[] }>(() => ({ marks: [] }));

export const YOU: RunOwner = { kind: "you", name: "", role: null, task: null, startedBy: null, taken: false };

/** Problems kept of one build at most, as the host does. */
const MAX_PROBLEMS = 20;

const unknown = (root: string): BuildMark => ({
  root,
  running: false,
  share: null,
  result: null,
  endedMs: null,
  by: null,
  problems: [],
  more: 0,
  changedSince: null,
  known: false,
});

/** A build of this window, shown until the host has it in its record. */
interface Own {
  mark: BuildMark;
  before: BuildMark | null;
  ended: boolean;
  /** The host's next answer is right about it. It does not know the build of a launch. */
  recorded: boolean;
  /** The end of the last build the host knew when this one began. */
  against: number | null;
}

/** By the `pathKey` of the folder. */
const own = new Map<string, Own>();
/** The host's last answer; `null` before the first. */
let fromHost: readonly BuildMark[] | null = null;
/** The latest question to the host; an earlier answer is dropped. */
let turn = 0;

const readHost = () => call(commands.buildMarks());
let read: () => Promise<BuildMark[]> = readHost;

/** Replaced in tests. */
export function setMarksReader(reader: (() => Promise<BuildMark[]>) | null) {
  read = reader ?? readHost;
}

const find = (marks: readonly BuildMark[], root: string) => marks.find((m) => samePath(m.root, root)) ?? null;

export const markOf = (root: string): BuildMark | null => find(useBuildMarks.getState().marks, root);

export function useBuildMark(root: string | null): BuildMark | null {
  return useBuildMarks((s) => (root === null ? null : find(s.marks, root)));
}

function show() {
  const known = fromHost ?? useBuildMarks.getState().marks;
  const marks = known.filter((m) => ![...own.keys()].some((root) => samePath(root, m.root)));
  for (const { mark } of own.values()) marks.push(mark);
  if (JSON.stringify(marks) !== JSON.stringify(useBuildMarks.getState().marks)) useBuildMarks.setState({ marks });
}

/** Asks the host again. Also makes it look whether a file changed in a worktree, which nobody watches. */
export async function refreshMarks(): Promise<void> {
  if (!useProject.getState().project) return;
  const asked = ++turn;
  let marks: BuildMark[];
  try {
    marks = await read();
  } catch {
    // A host from before there was a record: what this window built is all there is to know.
    return;
  }
  if (asked !== turn || !Array.isArray(marks)) return;
  fromHost = marks;
  for (const [root, { ended, recorded, against }] of own) {
    const host = find(marks, root);
    const newer = !!host && (host.running || (host.endedMs ?? null) !== against);
    if (ended && (recorded || newer)) own.delete(root);
  }
  show();
}

/** This window builds `root` now. */
export function beginMark(root: string, recorded: boolean) {
  own.set(pathKey(root), {
    mark: { ...unknown(root), running: true, by: YOU, known: true },
    before: markOf(root),
    ended: false,
    recorded,
    against: find(fromHost ?? [], root)?.endedMs ?? null,
  });
  show();
}

/** How far it is, 0 to 1, where its tool says so. */
export function shareMark(root: string, share: number | null) {
  const build = own.get(pathKey(root));
  if (!build || build.ended || share === null || build.mark.share === share) return;
  build.mark = { ...build.mark, share };
  show();
}

/**
 * The build of `root` is over. One of a single module says something about the whole folder only
 * when it fails; otherwise what was known before stands again.
 */
export function endMark(root: string, result: BuildResultKind, messages: readonly BuildMessage[], whole: boolean) {
  const build = own.get(pathKey(root));
  if (!build || build.ended) return;
  build.ended = true;
  if (!whole && result !== "failed") {
    build.mark = build.before ?? unknown(root);
    build.recorded = true;
  } else {
    const errors = messages.filter((m) => m.severity === "error");
    const failed = result === "failed" ? errors : [];
    build.mark = {
      ...build.mark,
      running: false,
      share: null,
      result,
      endedMs: Date.now(),
      problems: failed.slice(0, MAX_PROBLEMS).map((m) => ({
        file: m.path && inRoot(m.path, root),
        line: m.range?.start.line ?? null,
        column: m.range?.start.col ?? null,
        message: m.text,
      })),
      more: Math.max(0, failed.length - MAX_PROBLEMS),
    };
  }
  show();
  void refreshMarks();
}

const inRoot = (path: string, root: string) =>
  pathKey(path).startsWith(`${pathKey(root)}/`) ? path.slice(root.length + 1) : path;

export function resetMarks() {
  own.clear();
  fromHost = null;
  turn++;
  if (useBuildMarks.getState().marks.length) useBuildMarks.setState({ marks: [] });
}

/** The errors of a build: those that are kept and those that are only counted. */
const errorCount = (mark: BuildMark): number => mark.problems.length + mark.more;

/** The file of a problem, in the folder that was built. */
export const problemPath = (root: string, file: string) => (isAbsolutePath(file) ? file : `${root}/${file}`);

/** While others build, their progress is asked for: it sends no event of its own. */
const WHILE_BUILDING_MS = 2_000;
/** Nobody watches the files of a worktree: whether they changed is asked for while it is shown. */
const IN_WORKTREE_MS = 10_000;

/** Keeps the marks current. */
export function watchMarks(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  const plan = () => {
    clearTimeout(timer);
    if (over) return;
    const theirs = useBuildMarks.getState().marks.some((m) => m.running && !own.has(pathKey(m.root)));
    const place = workPlaceNow();
    const every = theirs ? WHILE_BUILDING_MS : place && !place.isProject ? IN_WORKTREE_MS : 0;
    if (every) timer = setTimeout(() => void (document.hidden ? plan() : refreshMarks().then(plan)), every);
  };
  const ask = () => void refreshMarks();
  let at = workPlaceNow()?.root;
  window.addEventListener("focus", ask);
  const offs = [
    onIdeEvent("buildsChanged", ask),
    useBuildMarks.subscribe(plan),
    useWorkPlaces.subscribe(() => {
      const root = workPlaceNow()?.root;
      if (root === at) return;
      at = root;
      ask();
      plan();
    }),
    useProject.subscribe((s, prev) => {
      if (s.project?.root === prev.project?.root) return;
      at = s.project?.root;
      resetMarks();
      ask();
      plan();
    }),
  ];
  ask();
  plan();
  return () => {
    over = true;
    clearTimeout(timer);
    window.removeEventListener("focus", ask);
    offs.forEach((off) => off());
    resetMarks();
  };
}

// ---------------------------------------------------------------------------
// Whether there is something to build

/** Per folder whether its own files name a build that `build_run` knows. */
const useBuildTools = create<{ roots: Readonly<Record<string, boolean>> }>(() => ({ roots: {} }));

const TOOLS = new Set(["maven", "gradle", "cargo", "go", "cmake"]);

/** `files`: the names in a folder. A `package.json` alone has nothing to compile. */
export function namesBuild(files: ReadonlySet<string>): boolean {
  const types: readonly string[] = detectProjectTypes(files);
  return (
    types.some((type) => TOOLS.has(type)) ||
    files.has("build.sbt") ||
    files.has("tsconfig.json") ||
    // The solution beside an Unreal project is generated and is not .NET.
    (hasDotnetMarker(files) && !types.includes("unreal"))
  );
}

function rootsToRead(): string[] {
  const { project } = useProject.getState();
  if (!project) return [];
  const place = workPlaceNow();
  const members = project.workspace?.projects ?? [project.root];
  return place && !place.isProject ? [...members, place.root] : members;
}

export function watchBuildTools(): () => void {
  if (!isTauri()) return () => {};
  const asked = new Set<string>();
  let project = useProject.getState().project?.root;
  const look = async (root: string) => {
    asked.add(root);
    const of = project;
    const entries = await call(commands.fsReadDir(root)).catch(() => [] as FileEntry[]);
    if (of !== project) return;
    const names = entries.filter((e) => (e.kind === "symlink" ? e.targetKind : e.kind) === "file").map((e) => e.name);
    const builds = namesBuild(new Set(names));
    if (useBuildTools.getState().roots[root] !== builds)
      useBuildTools.setState((s) => ({ roots: { ...s.roots, [root]: builds } }));
  };
  const lookAtNew = () => rootsToRead().forEach((root) => asked.has(root) || void look(root));
  const offs = [
    useProject.subscribe((s) => {
      if (s.project?.root !== project) {
        project = s.project?.root;
        asked.clear();
        useBuildTools.setState({ roots: {} });
      }
      lookAtNew();
    }),
    useWorkPlaces.subscribe(lookAtNew),
    onIdeEvent("fsChanged", (e) => {
      const changed = [...e.created, ...e.removed];
      for (const root of asked)
        if (changed.some((p) => p.startsWith(`${root}/`) && namesBuild(new Set([p.slice(root.length + 1)]))))
          void look(root);
    }),
  ];
  lookAtNew();
  return () => {
    offs.forEach((off) => off());
    useBuildTools.setState({ roots: {} });
  };
}

/** Whether Build has something to do in `place`. A worktree holds what the project holds, and may hold more. */
export function useBuildable(place: WorkPlace | null): boolean {
  const known = useContextKeys((c) =>
    ["run.cmakeBuild", "run.buildTarget", "build.maven", "build.gradle", "build.sbt"].some((key) => !!c[key]),
  );
  const mark = useBuildMark(place?.root ?? null);
  const project = useProject((s) => s.project);
  const found = useBuildTools(({ roots }) =>
    [project?.root, place?.root, ...(project?.workspace?.projects ?? [])].some((root) => !!root && !!roots[root]),
  );
  return !!place && (known || found || !!mark?.known);
}

// ---------------------------------------------------------------------------
// Words

const ROLE_NAME = /^(Lead|Builder|Committer|Tester|Designer|Architect|Reviewer|Specialist)( \d+)?$/;

/** "you", "the Builder", "Claude Code". */
function builtBy(by: RunOwner | null): string {
  if (!by || by.kind === "you") return tx("you");
  if (!by.name) return tx("an agent");
  if (!by.role) return by.name;
  const [, role, number = ""] = ROLE_NAME.exec(by.name) ?? [];
  const who = role ? tx(role) + number : by.name;
  return tx`the ${who}`;
}

/** "at 15:04", "on 22 Dec 2026 at 15:04". */
function builtWhen(ms: number): string {
  const options = dateFormatOptions();
  const date = new Date(ms);
  // Always as on a clock with 24 hours, unless the settings ask for another.
  const time = formatClock(date, {
    ...options,
    overrideSystem: true,
    use24Hour: !options.overrideSystem || options.use24Hour,
  });
  if (date.toDateString() === new Date().toDateString()) return tx`at ${time}`;
  const day = formatDay(date, options);
  return tx`on ${day} at ${time}`;
}

function beingBuilt(who: string, share: number | null): string {
  if (share === null) return tx`Being built by ${who}`;
  // 0.57 * 100 is a little less than 57.
  const percent = Math.floor(share * 100 + 1e-6);
  return tx`Being built by ${who}, ${percent}%`;
}

/** What is known about the last build of a folder, in one sentence: the arrow's tooltip and the head of its menu. */
export function buildSentence(mark: BuildMark | null): string {
  if (!mark?.known) return tx("Not built. Nobody has built it here yet");
  const who = builtBy(mark.by);
  if (mark.running) return beingBuilt(who, mark.share);
  const { result, endedMs, changedSince } = mark;
  if (result === null || result === "stopped" || endedMs === null) return tx("Not built. The last build was stopped");
  const when = builtWhen(endedMs);
  if (result === "failed") {
    const count = errorCount(mark);
    return count ? t("build.errors.built", { count, when, who }) : tx`Failed ${when}, built by ${who}`;
  }
  // Only here: the errors of a failed build stay in sight while they are being fixed.
  if (changedSince) return tx`Not built. ${changedSince} changed after the last build`;
  return tx`Up to date, built ${when} by ${who}`;
}

/** The same for the window's header, where the place stands before it. */
export function windowSentence(build: {
  status: BuildStatus;
  endedMs: number | null;
  by: RunOwner | null;
  share: number | null;
}): string | null {
  const who = builtBy(build.by);
  if (build.status === "running") return beingBuilt(who, build.share);
  if (build.status === "cancelled") return tx("Stopped");
  if (build.endedMs === null) return null;
  const when = builtWhen(build.endedMs);
  return build.status === "failed" ? tx`Failed ${when}, built by ${who}` : tx`Built ${when} by ${who}`;
}

/** The sign on the hammer: what the last build says about the files as they are now. */
export function buildSign(mark: BuildMark | null): "passed" | "failed" | "none" {
  if (!mark?.known || mark.running) return "none";
  if (mark.result === "failed") return "failed";
  return mark.result === "passed" && !mark.changedSince ? "passed" : "none";
}

/** For the menu of places: "building", "2 errors", "build failed". */
export function placeBuildState(root: string): PlaceState | null {
  const mark = markOf(root);
  if (!mark?.known) return null;
  if (mark.running) return { text: tx("building"), tone: "info" };
  if (mark.result !== "failed") return null;
  const count = errorCount(mark);
  return { text: count ? t("build.errors.count", { count }) : tx("build failed"), tone: "danger" };
}

/** What a build is said to be in: "CRT-733", "orders". */
export const refOf = (root: string): string => placeOfRoot(root)?.ref ?? basename(root);
