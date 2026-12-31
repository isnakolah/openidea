/**
 * Build › Build Project state: one build at a time in each folder, run by the backend
 * (`build_run`) with its output streamed into the Build tool window, progress
 * as a cancellable background task and a notification when it finishes.
 * Compiler messages reach the Problems view and editors as `build`
 * diagnostics, published (and cleared on the next build) by the backend.
 *
 * Build tool window open/focus follows Settings › Compiler (`build.openToolWindow` /
 * `build.focusToolWindow`). Before-launch builds pass `activate: false` and stay
 * hidden until a failure. A failed build also selects the first error and opens it.
 *
 * The window shows one folder (`useBuildRun`): the project's, or the worktree Build works in. What
 * was built elsewhere waits in `parked` until that place is shown again.
 */
import { create } from "zustand";
import { Channel } from "@tauri-apps/api/core";
import { executeAction } from "@/platform/actions";
import { goSdkRecovery } from "@/platform/buildToolRecovery";
import { getContext, setContext } from "@/platform/context";
import { tx } from "@/platform/i18n";
import {
  call,
  commands,
  IpcError,
  isCancelled,
  nextRequestId,
  type BuildEvent,
  type BuildKind,
  type BuildMark,
  type BuildMessage,
  type BuildResult,
  type BuildSystem,
  type DotnetCommand,
  type RequestId,
  type RunOwner,
} from "@/platform/ipc";
import { pathKey, relativeDir, samePath, useProject } from "@/platform/project";
import { workflowSettings, type BuildToolWindowWhen } from "@/platform/workflowSettings";
import {
  maybeEditorService,
  notifications,
  notifyBuildCompleted,
  runBuildStep,
  toolWindowService,
  useWorkPlaces,
  type BuildStep,
} from "@/workbench/contributions";
import { cancelTask, removeTask, upsertTask, useTasks } from "@/workbench/tasks";
import {
  appendConsoleLines,
  finishSummary,
  firstError,
  linesFromOutputText,
  messageFiles,
  type BuildStatus,
  type ConsoleLine,
} from "./model";
import { YOU, beginMark, endMark, markOf, problemPath, refOf, shareMark, workPlaceNow } from "./places";

function whenMatches(when: BuildToolWindowWhen, reason: "start" | "error"): boolean {
  return when === "always" || (when === "onError" && reason === "error");
}

/**
 * Opens/focuses Build according to settings. `requested` is the caller's
 * `activate` flag: false keeps before-launch builds hidden at start. A build of another place
 * than the one shown stays out of the way.
 */
function showBuildWindow(reason: "start" | "error", requested: boolean, root: string) {
  if (!isShown(root)) return;
  // A build's output replaces the Sync tab, as in IDEA.
  useBuildTab.setState({ tab: "build" });
  if (reason === "start" && !requested) return;
  const { openToolWindow, focusToolWindow } = workflowSettings().build;
  if (!whenMatches(openToolWindow, reason)) return;
  try {
    toolWindowService().show("build", whenMatches(focusToolWindow, reason));
  } catch {
    // No workbench (tests / settings window).
  }
}

/** The Build tool window's tab: the last build, or the last Gradle sync. */
export const useBuildTab = create<{ tab: "build" | "sync" }>(() => ({ tab: "build" }));

export const BUILD_TASK_ID = "build:compile";
export const BUILD_RUNNING = "build.running";
/** The folders this window builds now, shown or not: their `pathKey`s, a line each. */
const BUILD_RUNNING_IN = "build.runningIn";
/** Outcome of the last build (`success` | `failed` | `cancelled`), e.g. for Run's "Build" before launch task. */
export const BUILD_LAST_STATUS = "build.lastStatus";

/** How builds reach the backend; replaced in tests. */
export interface BuildBackend {
  run(
    kind: BuildKind,
    file: string | null,
    request: RequestId,
    clear: string[],
    onEvent: (e: BuildEvent) => void,
    cmake: string | null,
    place: string | null,
  ): Promise<BuildResult>;
  compileFile(
    file: string,
    request: RequestId,
    clear: string[],
    onEvent: (e: BuildEvent) => void,
  ): Promise<BuildResult>;
  dotnetFormat(
    file: string,
    verify: boolean,
    request: RequestId,
    clear: string[],
    onEvent: (e: BuildEvent) => void,
  ): Promise<BuildResult>;
  dotnetPublish(
    file: string,
    options: string[],
    request: RequestId,
    clear: string[],
    onEvent: (e: BuildEvent) => void,
  ): Promise<BuildResult>;
  dotnetEf(
    file: string,
    startup: string,
    framework: string,
    args: string[],
    request: RequestId,
    clear: string[],
    onEvent: (e: BuildEvent) => void,
  ): Promise<BuildResult>;
  dotnetT4(file: string, request: RequestId, clear: string[], onEvent: (e: BuildEvent) => void): Promise<BuildResult>;
  dotnetCommand(
    file: string,
    command: DotnetCommand,
    options: string[],
    request: RequestId,
    clear: string[],
    onEvent: (e: BuildEvent) => void,
  ): Promise<BuildResult>;
  cancel(request: RequestId): void;
}

const tauriBackend: BuildBackend = {
  run(kind, file, request, clear, onEvent, cmake, place) {
    const channel = new Channel<BuildEvent>();
    channel.onmessage = onEvent;
    return call(commands.buildRun(kind, file, cmake, place, request, clear, channel));
  },
  compileFile(file, request, clear, onEvent) {
    const channel = new Channel<BuildEvent>();
    channel.onmessage = onEvent;
    return call(commands.buildCompileFile(file, request, clear, channel));
  },
  dotnetFormat(file, verify, request, clear, onEvent) {
    const channel = new Channel<BuildEvent>();
    channel.onmessage = onEvent;
    return call(commands.buildDotnetFormat(file, verify, request, clear, channel));
  },
  dotnetPublish(file, options, request, clear, onEvent) {
    const channel = new Channel<BuildEvent>();
    channel.onmessage = onEvent;
    return call(commands.buildDotnetPublish(file, options, request, clear, channel));
  },
  dotnetEf(file, startup, framework, args, request, clear, onEvent) {
    const channel = new Channel<BuildEvent>();
    channel.onmessage = onEvent;
    return call(commands.buildDotnetEf(file, startup, framework, args, request, clear, channel));
  },
  dotnetT4(file, request, clear, onEvent) {
    const channel = new Channel<BuildEvent>();
    channel.onmessage = onEvent;
    return call(commands.buildDotnetT4(file, request, clear, channel));
  },
  dotnetCommand(file, command, options, request, clear, onEvent) {
    const channel = new Channel<BuildEvent>();
    channel.onmessage = onEvent;
    return call(commands.buildDotnetCommand(file, command, options, request, clear, channel));
  },
  cancel(request) {
    void commands.cancelRequest(request);
  },
};

let backend: BuildBackend = tauriBackend;

export function setBuildBackend(b: BuildBackend | null) {
  backend = b ?? tauriBackend;
}

export interface BuildState {
  /** The folder that is built; `null` while nothing was. */
  root: string | null;
  /** That folder when it is a worktree of the project, `null` for the project's own. */
  place: string | null;
  request: RequestId | null;
  kind: BuildKind | null;
  /** Module file or folder of a Build Module, `null` for the project. */
  file: string | null;
  /** CMake build configuration ID when building a CMake target. */
  cmake: string | null;
  /** Set when the window shows `dotnet format` of `file`: whether it only verifies. */
  formatVerify: boolean | null;
  /** Set when the window shows `dotnet publish` of `file`: what followed the project, for Rerun. */
  publishOptions: string[] | null;
  /** Set when the window shows `dotnet build` / `clean` / `restore` of `file`, for Rerun. */
  dotnetCommand: { command: DotnetCommand; options: string[] } | null;
  /** The EF Core action a rerun invokes again, so it asks again before changing anything. */
  rerunAction: string | null;
  title: string;
  system: BuildSystem | null;
  status: BuildStatus | null;
  message: string | null;
  durationMs: number | null;
  /** How far it is, 0 to 1, when its tool says so. */
  share: number | null;
  endedMs: number | null;
  by: RunOwner | null;
  /** Shown from the record of builds: somebody else built, or it was before this window opened. */
  recorded: boolean;
  /** Errors of a recorded build that are only counted. */
  more: number;
  messages: BuildMessage[];
  lines: ConsoleLine[];
  /** Lines dropped from the front by `MAX_CONSOLE_LINES`. */
  dropped: number;
  /** Files with diagnostics from the last build. */
  files: string[];
  /** Key of the selected tree node (a message node shows its detail beside the tree). */
  selected: string | null;
  /** Directory of the running step (console lines after it resolve paths against it). */
  stepCwd: string | null;
}

export const INITIAL: BuildState = {
  root: null,
  place: null,
  request: null,
  kind: null,
  file: null,
  cmake: null,
  formatVerify: null,
  publishOptions: null,
  dotnetCommand: null,
  rerunAction: null,
  title: "",
  system: null,
  status: null,
  message: null,
  durationMs: null,
  share: null,
  endedMs: null,
  by: null,
  recorded: false,
  more: 0,
  messages: [],
  lines: [],
  dropped: 0,
  files: [],
  selected: null,
  stepCwd: null,
};

export const useBuildRun = create<BuildState>(() => INITIAL);

/** The builds of the places that are not shown, by the `pathKey` of their folder. */
const parked = new Map<string, BuildState>();
/** Finished builds kept there at most; the output of each may be long. */
const MAX_PARKED = 8;

const projectRoot = () => useProject.getState().project?.root ?? "";
/** The folder Build works in now. */
const workRoot = () => workPlaceNow()?.root ?? projectRoot();
/** `root` when it is a worktree of the project. */
const placeOf = (root: string) => (samePath(root, projectRoot()) ? null : root);

/** Until something was built, the window is the project's. */
const shownRoot = () => useBuildRun.getState().root ?? projectRoot();
const isShown = (root: string) => samePath(shownRoot(), root);

const read = (root: string): BuildState =>
  isShown(root) ? useBuildRun.getState() : (parked.get(pathKey(root)) ?? { ...INITIAL, root, place: placeOf(root) });

function write(root: string, patch: Partial<BuildState>) {
  if (isShown(root)) useBuildRun.setState(patch);
  else parked.set(pathKey(root), { ...read(root), ...patch });
}

/** Shows the last build of `root` in the window; the one shown until now is kept. */
export function showBuildOf(root: string) {
  if (isShown(root)) return;
  const shown = useBuildRun.getState();
  if (shown.status !== null) {
    parked.set(pathKey(shownRoot()), shown);
    const finished = [...parked].filter(([, s]) => s.request === null);
    for (const [old] of finished.slice(0, Math.max(0, finished.length - MAX_PARKED))) parked.delete(old);
  }
  const next = read(root);
  parked.delete(pathKey(root));
  useBuildRun.setState(next);
}

/** The place the window last went along with. */
let followed: string | null = null;

/** Whether Build can't start where it works now. */
function syncRunning() {
  setContext(BUILD_RUNNING, isBuilding());
  const running = [useBuildRun.getState(), ...parked.values()].filter((s) => s.request !== null);
  setContext(BUILD_RUNNING_IN, running.map((s) => pathKey(s.root ?? projectRoot())).join("\n"));
}

const taskIdOf = (place: string | null) => (place === null ? BUILD_TASK_ID : `${BUILD_TASK_ID}:${pathKey(place)}`);

function statusOf({ running, result }: BuildMark): BuildStatus {
  if (running) return "running";
  return result === "passed" ? "success" : result === "failed" ? "failed" : "cancelled";
}

/** What the record says about a build this window did not make. There is no output, only the errors. */
function recordedBuild(mark: BuildMark): BuildState {
  const { root } = mark;
  const messages = mark.problems.map((p): BuildMessage => {
    const at = { line: p.line ?? 0, col: p.column ?? 0 };
    const path = p.file === null ? null : problemPath(root, p.file);
    return {
      severity: "error",
      text: p.message,
      path,
      range: path !== null && p.line !== null ? { start: at, end: at } : null,
      code: null,
    };
  });
  return {
    ...INITIAL,
    root,
    place: placeOf(root),
    kind: "build",
    title: tx("Build"),
    status: statusOf(mark),
    share: mark.share,
    endedMs: mark.endedMs,
    by: mark.by,
    recorded: true,
    more: mark.more,
    messages,
    lines: mark.running ? [] : [{ kind: "system", text: tx("The output of this build was not kept.") }],
  };
}

/** Shows what the record knows of the shown place, unless this window's own build there is newer. */
function showRecorded(root: string) {
  if (!isShown(root)) return;
  const mark = markOf(root);
  const s = useBuildRun.getState();
  if (!mark?.known || s.request !== null) return;
  if (s.status !== null && !s.recorded) {
    const theirs = mark.by !== null && mark.by.kind !== "you";
    // A followed build has its output, and lacks only who built and when.
    if (theirs && s.endedMs === null && s.status === statusOf(mark)) {
      if (mark.endedMs !== null || s.share !== mark.share)
        useBuildRun.setState({ by: mark.by, endedMs: mark.endedMs, share: mark.share });
      return;
    }
    if (!theirs || (!mark.running && (mark.endedMs ?? 0) <= (s.endedMs ?? 0))) return;
  }
  const next = recordedBuild(mark);
  if (s.recorded && s.status === next.status && s.endedMs === next.endedMs && s.share === next.share) return;
  useBuildRun.setState(next);
}

/**
 * The window goes along with the place Build works in, and with what others build there. Without a
 * factory there is one place, and the window keeps the person's own output.
 */
export function followPlace() {
  const root = workRoot();
  if (!root) return;
  if (useWorkPlaces.getState().factory) {
    if (followed === null || !samePath(followed, root)) showBuildOf(root);
    showRecorded(root);
  } else if (followed !== null && !samePath(followed, root)) showBuildOf(root);
  followed = root;
  syncRunning();
}

/** Build › Open Build Window: the last build of `root`, whoever made it. */
export function openBuildWindow(root: string) {
  showBuildOf(root);
  if (useBuildRun.getState().status === null) showRecorded(root);
  useBuildTab.setState({ tab: "build" });
  toolWindowService().show("build", true);
}

const TITLES: Record<BuildKind, string> = { build: "Build", rebuild: "Rebuild", artifacts: "Build Artifacts" };

/** Appends console output, counting the lines the cap drops from the front. */
function withOutput(s: BuildState, text: string, kind: ConsoleLine["kind"], cwd?: string) {
  const toAdd = linesFromOutputText(text, kind, cwd);
  const lines = appendConsoleLines(s.lines, toAdd);
  return { lines, dropped: s.dropped + s.lines.length + toAdd.length - lines.length };
}

/** Whether a queued event is applied during a flush (build may finish before output drains). */
type BuildEventFilter = (e: BuildEvent) => boolean;

/**
 * Applies a queued batch in one pass: console lines from every `output`/`step` are appended
 * once; every `message` is concatenated once; `started`/`progress` and `stepCwd` stay sequential.
 */
export function applyBuildEvents(
  s: BuildState,
  events: readonly BuildEvent[],
  accept: BuildEventFilter = () => true,
): BuildState {
  let state = s;
  const pendingLines: ConsoleLine[] = [];
  const pendingMessages: BuildMessage[] = [];

  for (const e of events) {
    if (!accept(e)) continue;
    switch (e.kind) {
      case "started":
        state = { ...state, title: e.title, system: e.system, stepCwd: null };
        break;
      case "step":
        state = { ...state, stepCwd: e.cwd };
        for (const line of linesFromOutputText(`${e.command}\n`, "system", e.cwd)) pendingLines.push(line);
        break;
      case "output":
        // One push per line: a large chunk spread as arguments exceeds WebKit's argument limit.
        for (const line of linesFromOutputText(e.text, e.stderr ? "err" : "out", state.stepCwd ?? undefined))
          pendingLines.push(line);
        break;
      case "message":
        pendingMessages.push(e.message);
        break;
      case "progress":
        state = { ...state, message: e.message, share: e.fraction ?? state.share };
        break;
    }
  }
  if (pendingLines.length) {
    const beforeLen = state.lines.length;
    const lines = appendConsoleLines(state.lines, pendingLines);
    state = { ...state, lines, dropped: state.dropped + beforeLen + pendingLines.length - lines.length };
  }
  if (pendingMessages.length) state = { ...state, messages: state.messages.concat(pendingMessages) };
  return state;
}

/** Applies one streamed event (pure; batched by the caller). */
export function applyBuildEvent(s: BuildState, e: BuildEvent): Partial<BuildState> {
  switch (e.kind) {
    case "started":
      return { title: e.title, system: e.system, stepCwd: null };
    case "step":
      return { stepCwd: e.cwd, ...withOutput(s, `${e.command}\n`, "system", e.cwd) };
    case "output":
      return withOutput(s, e.text, e.stderr ? "err" : "out", s.stepCwd ?? undefined);
    case "message":
      return { messages: [...s.messages, e.message] };
    case "progress":
      return { message: e.message, share: e.fraction ?? s.share };
  }
}

/** Whether this window builds `root`, or the place Build works in. */
export function isBuilding(root = workRoot()): boolean {
  const s = read(root);
  return s.status === "running" && s.request !== null;
}

/** The state of a build that starts in `root`, and what is said about it elsewhere. */
function beginBuild(
  root: string,
  activate: boolean,
  state: Partial<BuildState> & { request: RequestId; title: string },
  cancel = () => backend.cancel(state.request),
) {
  if (activate || samePath(root, workRoot())) showBuildOf(root);
  const place = placeOf(root);
  const { files } = read(root);
  write(root, { ...INITIAL, root, place, by: YOU, status: "running", files, ...state });
  setContext(BUILD_LAST_STATUS, null);
  syncRunning();
  showBuildWindow("start", activate, root);
  upsertTask({
    id: taskIdOf(place),
    title: state.title,
    message: state.message ?? null,
    fraction: null,
    done: false,
    cancel,
  });
}

/**
 * Builds the project (`file` null) or the module containing `file`; `place` is a worktree of the
 * project to build instead of its own folder. Saves all documents first; a second build of the same
 * folder while one runs is ignored (IDEA disables the actions).
 */
export async function startBuild(
  kind: BuildKind,
  file: string | null = null,
  activate = true,
  cmake: string | null = null,
  initialTitle: string | null = null,
  place: string | null = null,
): Promise<BuildResult | null> {
  if (!useProject.getState().project) return null;
  const root = place === null || placeOf(place) === null ? projectRoot() : place;
  if (isBuilding(root)) return null;
  const request = nextRequestId();
  const taskTitle = initialTitle?.trim() || TITLES[kind];
  const steps = new AbortController();
  const cancel = () => {
    steps.abort();
    backend.cancel(request);
  };
  beginBuild(root, activate, { request, kind, file, cmake, title: taskTitle, message: tx("Preparing build…") }, cancel);
  beginMark(root, true);
  return executeBuild(
    request,
    taskTitle,
    { root, kind, file, userInitiated: activate, counts: file === null ? "whole" : "part" },
    (files, onEvent) => backend.run(kind, file, request, files, onEvent, cmake, placeOf(root)),
    cancel,
    // A CMake target is not a build of the project; the goals run in the project's own folder, so not
    // around a worktree's build.
    cmake === null && placeOf(root) === null
      ? (when, onProgress) => runBuildStep({ when, kind, file, signal: steps.signal, onProgress })
      : undefined,
  );
}

/**
 * Compiles one file without building its module. Saves all documents first; a
 * second build while one runs is ignored (IDEA disables the actions).
 */
export async function startCompileFile(file: string, activate = true): Promise<BuildResult | null> {
  const root = projectRoot();
  if (!useProject.getState().project || isBuilding(root)) return null;
  const request = nextRequestId();
  const taskTitle = "Compile File";
  beginBuild(root, activate, { request, kind: null, file, title: taskTitle });
  return executeBuild(
    request,
    taskTitle,
    { root, kind: "compileFile", file, userInitiated: activate, counts: null },
    (files, onEvent) => backend.compileFile(file, request, files, onEvent),
  );
}

/** A `dotnet` command on one solution or project file, shown as a build. */
async function startDotnetTask(
  kind: DotnetTask,
  taskTitle: string,
  file: string,
  state: Pick<Partial<BuildState>, "formatVerify" | "publishOptions" | "dotnetCommand" | "rerunAction">,
  invoke: (request: RequestId, previous: string[], onEvent: (e: BuildEvent) => void) => Promise<BuildResult>,
): Promise<BuildResult | null> {
  const root = projectRoot();
  if (!useProject.getState().project || isBuilding(root)) return null;
  const request = nextRequestId();
  // Of these only a build says how the folder is; one of a project below it says so when it fails.
  const counts = kind !== "dotnetBuild" ? null : relativeDir(root, file) === "" ? "whole" : "part";
  beginBuild(root, true, { request, file, ...state, title: taskTitle });
  if (counts) beginMark(root, true);
  return executeBuild(request, taskTitle, { root, kind, file, userInitiated: true, counts }, (files, onEvent) =>
    invoke(request, files, onEvent),
  );
}

/** Run dotnet format on a solution or project. */
export function startDotnetFormat(file: string, verify: boolean): Promise<BuildResult | null> {
  return startDotnetTask("dotnetFormat", "dotnet format", file, { formatVerify: verify }, (request, files, onEvent) =>
    backend.dotnetFormat(file, verify, request, files, onEvent),
  );
}

/** Run dotnet publish on a project. */
export function startDotnetPublish(file: string, options: string[]): Promise<BuildResult | null> {
  return startDotnetTask(
    "dotnetPublish",
    "dotnet publish",
    file,
    { publishOptions: options },
    (request, files, onEvent) => backend.dotnetPublish(file, options, request, files, onEvent),
  );
}

/** Build `startup`, then run `dotnet ef <args>` on the migrations project `file`. */
export function startDotnetEf(
  file: string,
  startup: string,
  framework: string,
  args: string[],
  rerun: string,
): Promise<BuildResult | null> {
  return startDotnetTask("dotnetEf", "dotnet ef", file, { rerunAction: rerun }, (request, files, onEvent) =>
    backend.dotnetEf(file, startup, framework, args, request, files, onEvent),
  );
}

/** Render the T4 template `file` with `t4`; `rerun` is the action the Build window's rerun button runs. */
export function startDotnetT4(file: string, rerun: string): Promise<BuildResult | null> {
  return startDotnetTask("dotnetT4", "t4", file, { rerunAction: rerun }, (request, files, onEvent) =>
    backend.dotnetT4(file, request, files, onEvent),
  );
}

/** Run dotnet build, clean or restore on a solution or project. */
export function startDotnetCommand(
  file: string,
  command: DotnetCommand,
  options: string[],
): Promise<BuildResult | null> {
  return startDotnetTask(
    command === "build" ? "dotnetBuild" : command === "clean" ? "dotnetClean" : "dotnetRestore",
    `dotnet ${command}`,
    file,
    { dotnetCommand: { command, options } },
    (request, files, onEvent) => backend.dotnetCommand(file, command, options, request, files, onEvent),
  );
}

/** Notification titles of the dotnet tasks; `null` reports errors and warnings like a build. */
const DOTNET_SUMMARIES = {
  dotnetFormat: ["dotnet format completed", "dotnet format failed"],
  dotnetPublish: ["dotnet publish completed", "dotnet publish failed"],
  dotnetBuild: null,
  dotnetClean: ["dotnet clean completed", "dotnet clean failed"],
  dotnetRestore: ["dotnet restore completed", "dotnet restore failed"],
  dotnetEf: ["dotnet ef completed", "dotnet ef failed"],
  dotnetT4: ["t4 completed", "t4 failed"],
} as const;
type DotnetTask = keyof typeof DOTNET_SUMMARIES;
const isDotnetTask = (kind: string): kind is DotnetTask => kind in DOTNET_SUMMARIES;

/** The latest build of each folder, by its `pathKey`: its channel may still deliver output after its result (see `executeBuild`). */
const currentBuilds = new Map<string, RequestId>();

/** Streams one backend build into the Build tool window until it finishes. */
async function executeBuild(
  request: RequestId,
  taskTitle: string,
  meta: {
    root: string;
    kind: "compileFile" | DotnetTask | BuildKind;
    file: string | null;
    userInitiated: boolean;
    /** What it says about its folder: how all of it is, only that a part fails, or nothing. */
    counts: "whole" | "part" | null;
  },
  invoke: (previous: string[], onEvent: (e: BuildEvent) => void) => Promise<BuildResult>,
  cancel: () => void = () => backend.cancel(request),
  runStep?: (when: BuildStep["when"], onProgress: BuildStep["onProgress"]) => Promise<boolean> | undefined,
): Promise<BuildResult | null> {
  const { root } = meta;
  const place = placeOf(root);
  const taskId = taskIdOf(place);
  const ownsBuild = () => read(root).request === request;
  currentBuilds.set(pathKey(root), request);
  // Tauri delivers a channel message over 8 KiB through an async fetch and holds the later ones back
  // to keep their order, so output can still arrive after the command's result. It belongs to this
  // build until another build (or a launch build) takes the window; messages and progress are complete
  // in the result by then.
  const accepts = () => currentBuilds.get(pathKey(root)) === request;
  let finished = false;
  await maybeEditorService()
    ?.saveAll()
    .catch(() => undefined);
  if (!ownsBuild()) return null;

  let queue: BuildEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    const events = queue;
    queue = [];
    if (!accepts() || !events.length) return;
    const s = applyBuildEvents(read(root), events, (e) => !finished || e.kind === "output" || e.kind === "step");
    write(root, s);
    if (finished) return;
    if (meta.counts) shareMark(root, s.share);
    if (s.message)
      upsertTask({ id: taskId, title: taskTitle, message: s.message, fraction: s.share, done: false, cancel });
  };
  const onEvent = (e: BuildEvent) => {
    if (!accepts()) return;
    queue.push(e);
    timer ??= setTimeout(flush, 16);
  };

  const end = (status: BuildStatus) => {
    if (!meta.counts) return;
    const how = status === "success" ? "passed" : status === "failed" ? "failed" : "stopped";
    endMark(root, how, read(root).messages, meta.counts === "whole");
  };

  const step = (when: BuildStep["when"]) =>
    runStep?.(when, (message) => onEvent({ kind: "progress", message, fraction: null }))?.then((ok) => {
      if (!ok) throw new IpcError({ kind: "cancelled", message: "Build cancelled" });
    });

  let result: BuildResult | null = null;
  // Files that still have diagnostics if a step ends the build: the next build clears them.
  let diagnosed = read(root).files;
  try {
    const before = step("before");
    if (before) {
      await before;
      if (!ownsBuild()) return null;
    }
    const clear = diagnosed;
    diagnosed = [];
    const built = await invoke(clear, onEvent);
    if (!ownsBuild()) return null;
    if (built.success) {
      diagnosed = messageFiles(built.messages);
      await step("after");
      if (!ownsBuild()) return null;
    }
    result = built;
    flush();
    finished = true;
    const status: BuildStatus = result.success ? "success" : "failed";
    write(root, {
      status,
      title: result.title,
      system: result.system,
      messages: result.messages,
      durationMs: result.durationMs,
      files: messageFiles(result.messages),
      message: null,
      share: null,
      endedMs: Date.now(),
    });
    end(status);
    const fixed = isDotnetTask(meta.kind) ? DOTNET_SUMMARIES[meta.kind] : null;
    const summary = fixed ? fixed[result.success ? 0 : 1] : finishSummary(result);
    const offerOutput =
      !result.success || result.warnings > 0 || (meta.userInitiated && !getContext()["toolWindow.build.visible"]);
    notifications().notify({
      group: "run",
      level: result.success ? "info" : "error",
      title: summary,
      body: elsewhere(place),
      key: noticeKey(place),
      // A failure stays until it is handled; the status bar shows each error at its place.
      sticky: result.success ? false : undefined,
      // The result of a build the user started: nothing to turn off. A muted one stays muted.
      suppressGroupAction: !meta.userInitiated,
      actions: offerOutput ? [{ label: "Show Build", run: () => openBuildWindow(root) }] : undefined,
      problems: result.success ? undefined : buildProblems(result.messages),
    });
    if (result.success) {
      // Listeners (HotSwap, deployment, the Unit Tests window) work with the project's own output, not
      // a worktree's. The .NET tool window's other commands leave nothing for them; its Build does.
      if (place === null && (!isDotnetTask(meta.kind) || meta.kind === "dotnetBuild"))
        notifyBuildCompleted({
          kind: meta.kind === "dotnetBuild" ? "build" : meta.kind,
          file: meta.file,
          system: result.system,
          userInitiated: meta.userInitiated,
          outputDirs: result.outputDirs,
        });
    } else {
      showFailure(root);
    }
  } catch (e) {
    if (!ownsBuild()) return null;
    flush();
    finished = true;
    if (isCancelled(e)) {
      write(root, { status: "cancelled", files: diagnosed, message: null, share: null, endedMs: Date.now() });
      end("cancelled");
    } else {
      const recovery = goSdkRecovery(e);
      const text = recovery?.body ?? (e instanceof Error ? e.message : String(e));
      const s = read(root);
      write(root, {
        status: "failed",
        files: diagnosed,
        message: null,
        share: null,
        endedMs: Date.now(),
        ...withOutput(s, `${text}\n`, "err"),
        messages: [...s.messages, { severity: "error", text, path: null, range: null, code: null }],
      });
      end("failed");
      notifications().notify({
        group: "run",
        level: "error",
        title: "Build failed",
        body: text,
        actions: recovery?.actions,
        key: noticeKey(place),
      });
      showFailure(root);
    }
  } finally {
    clearTimeout(timer);
    if (ownsBuild()) {
      write(root, { request: null });
      setContext(
        BUILD_LAST_STATUS,
        result?.success ? "success" : read(root).status === "cancelled" ? "cancelled" : "failed",
      );
      syncRunning();
      upsertTask({ id: taskId, title: taskTitle, message: null, fraction: 1, done: true });
    }
  }
  return result;
}

/** Where it was built, for a notice about another folder than the project's own. */
function elsewhere(place: string | null): string | undefined {
  if (place === null) return undefined;
  const ref = refOf(place);
  return tx`In ${ref}`;
}

const noticeKey = (place: string | null) => (place === null ? "build-finished" : `build-finished:${pathKey(place)}`);

/** A failed build's errors with a place in code, for the status bar's news. */
function buildProblems(messages: readonly BuildMessage[]) {
  return messages.flatMap((m) =>
    m.severity === "error" && m.path && m.range
      ? [{ path: m.path, line: m.range.start.line, col: m.range.start.col, message: m.text, level: "error" as const }]
      : [],
  );
}

/** Follows the build of a Run / Debug launch: see {@link followLaunchBuild}. */
export interface LaunchBuildFollower {
  onEvent(e: BuildEvent): void;
  /** The launch's build is over (the launch itself may still fail later). */
  finish(status: BuildStatus): void;
}

/**
 * Follows the before-launch build of a Java launch (`javaResolveLaunch`), as IDEA shows it:
 * progress (the phase, the Maven module being built) as a cancellable status bar task, the
 * commands it runs in the launch's console (`report`), and, when no other build is running,
 * its whole output in the Build tool window, which opens per Settings › Compiler like any
 * before-launch build. Cancelling cancels `request`, which stops the build and the launch.
 * `builtIn`: the worktree it is built in, `null` for the project.
 */
export function followLaunchBuild(
  request: RequestId,
  title: string,
  report?: (text: string, kind?: "system" | "stderr") => void,
  builtIn: string | null = null,
): LaunchBuildFollower {
  const taskId = `launch-build:${request}`;
  const cancel = () => backend.cancel(request);
  const place = builtIn === null ? null : placeOf(builtIn);
  const root = place ?? projectRoot();
  let owned = false;
  let done = false;
  const ownsBuild = () => owned && read(root).request === request;
  let queue: BuildEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    const events = queue;
    queue = [];
    if (!ownsBuild() || !events.length) return;
    const s = applyBuildEvents(read(root), events);
    write(root, s);
    shareMark(root, s.share);
  };
  const take = () => {
    if (owned || isBuilding(root)) return;
    owned = true;
    currentBuilds.delete(pathKey(root));
    if (samePath(root, workRoot())) showBuildOf(root);
    const { files } = read(root);
    write(root, { ...INITIAL, root, place, by: YOU, request, kind: "build", title, status: "running", files });
    setContext(BUILD_LAST_STATUS, null);
    syncRunning();
    beginMark(root, false);
    showBuildWindow("start", false, root);
  };
  return {
    onEvent(e) {
      if (done) return;
      if (e.kind === "progress")
        upsertTask({ id: taskId, title, message: e.message, fraction: e.fraction, done: false, cancel });
      if (e.kind === "started") take();
      if (e.kind === "step") report?.(`${e.command}\n`, "system");
      if (!ownsBuild()) return;
      queue.push(e);
      timer ??= setTimeout(flush, 16);
    },
    finish(status) {
      if (done) return;
      done = true;
      upsertTask({ id: taskId, title, message: null, fraction: 1, done: true });
      if (!ownsBuild()) return;
      flush();
      const { messages } = read(root);
      write(root, { status, request: null, message: null, share: null, endedMs: Date.now() });
      setContext(BUILD_LAST_STATUS, status);
      syncRunning();
      // It builds what the launch needs, which may be one module.
      endMark(root, status === "success" ? "passed" : status === "failed" ? "failed" : "stopped", messages, false);
      if (status === "failed" && messages.length) showFailure(root);
    },
  };
}

/** Opens the source of a build message; `focus` moves focus to the editor (otherwise a preview). */
export function navigateToMessage(m: BuildMessage, focus: boolean) {
  if (!m.path) return;
  const start = m.range?.start;
  void maybeEditorService()
    ?.openFile(m.path, { selection: start ? { line: start.line, col: start.col } : undefined, focus, preview: !focus })
    .catch(() => undefined);
}

export function selectBuildNode(key: string | null) {
  if (useBuildRun.getState().selected !== key) useBuildRun.setState({ selected: key });
}

/**
 * A failed build may open/focus the tool window (per settings), then selects
 * the first error and navigates to it, as IDEA does by default.
 */
function showFailure(root: string) {
  if (!isShown(root)) return;
  showBuildWindow("error", true, root);
  const first = firstError(useBuildRun.getState().messages);
  if (!first) return;
  selectBuildNode(first.key);
  navigateToMessage(first.message, true);
}

/** Stops the build of `root`, or of the place Build works in. */
export function stopBuild(root = workRoot()) {
  const { request, place } = read(root);
  if (request === null) return;
  // Through the task, so its progress says "Cancelling…" until the build has stopped.
  const task = taskIdOf(place);
  if (useTasks.getState().tasks.some((t) => t.id === task && t.cancel)) cancelTask(task);
  else backend.cancel(request);
}

/** Runs the shown build again, in its own folder (the tool window's Build Again). */
export function rerunBuild() {
  const { kind, file, cmake, formatVerify, publishOptions, dotnetCommand, rerunAction, place } = useBuildRun.getState();
  if (rerunAction && file) {
    void executeAction(rerunAction, file);
    return Promise.resolve(null);
  }
  if (formatVerify !== null && file) return startDotnetFormat(file, formatVerify);
  if (publishOptions && file) return startDotnetPublish(file, publishOptions);
  if (dotnetCommand && file) return startDotnetCommand(file, dotnetCommand.command, dotnetCommand.options);
  if (!kind) return file ? startCompileFile(file) : startBuild("build", null, true, null, null, place);
  return startBuild(kind, file, true, cmake, null, place);
}

export function resetBuildRun() {
  currentBuilds.clear();
  for (const { root, place, request } of [useBuildRun.getState(), ...parked.values()]) {
    if (request !== null) stopBuild(root ?? projectRoot());
    removeTask(taskIdOf(place));
  }
  parked.clear();
  followed = null;
  setContext(BUILD_RUNNING, false);
  setContext(BUILD_RUNNING_IN, "");
  setContext(BUILD_LAST_STATUS, null);
  useBuildRun.setState(INITIAL);
}
