/**
 * Before launch tasks (IDEA's "Before launch" list): run in order before a
 * configuration starts; the first failure aborts the launch.
 */
import { samePath, useProject } from "@/platform/project";
import { buildToolLaunchConfig } from "@/platform/buildModel";
import { isCMakeBuild } from "./cmake";
import { dotnetProjectFile } from "./dotnetTypes";
import { useBuildPresentation } from "@/platform/projectPresentation";
import { buildTask } from "./buildTask";
import { moduleTaskError } from "./configs";
import { tx, txTemplate } from "@/platform/i18n";
import { call, commands, type BeforeLaunchTask, type RunConfig } from "@/platform/ipc";
import { workflowSettings } from "@/platform/workflowSettings";
import { notifications, toolWindowService, useContributions } from "@/workbench/contributions";
import { externalToolConfig } from "./externalTools";
import { toolWindowTitle } from "@/workbench/toolwindows/title";
import { runConfigurationToCompletion } from "./configurationChecks";
import { buildAt, buildCMakeAt, buildsFirst, pathIn, pathOutOf, placeName, type Place } from "./places";
import { usePendingLaunches } from "./processes";
import { startRun, useRun } from "./store";
import { buildTomcatArtifact, TOMCAT_BUILD_TASK } from "./tomcat";

export const BUILD_ACTION = "build.buildProject";

/**
 * The workspace member root a configuration belongs to: the innermost attached
 * project folder that contains the configuration's module (or working
 * directory). Null when the project has no workspace, the configuration has no
 * location of its own, or the location is outside every attached project.
 */
export function configBuildRoot(config: RunConfig, project = useProject.getState().project): string | null {
  if (!project?.workspace) return null;
  const base = config.module ?? config.cwd ?? "";
  if (!base) return null;
  const absolute = /^(?:[A-Za-z]:[\\/]|\/)/.test(base) ? base : `${project.root}/${base}`;
  const root = project.workspace.projects
    .filter((r) => absolute === r || absolute.startsWith(`${r}/`))
    .sort((a, b) => b.length - a.length)[0];
  return root ?? null;
}

export type BeforeLaunchKind =
  | "run"
  | "build"
  | "buildModule"
  | "buildArtifacts"
  | typeof TOMCAT_BUILD_TASK
  | "maven"
  | "gradle"
  | "tool"
  | "command"
  | "toolWindow"
  | "dotnetBuild";

export const TASK_LABELS: Record<BeforeLaunchKind, string> = {
  run: "Run Another Configuration",
  build: "Build Project",
  buildModule: "Build Module",
  buildArtifacts: "Build Artifacts",
  [TOMCAT_BUILD_TASK]: "Build",
  maven: "Run Maven Goal",
  gradle: "Run Gradle Task",
  dotnetBuild: "Build .NET project",
  tool: "Run External Tool",
  command: "Run Shell Command",
  toolWindow: "Activate Tool Window",
};

/** One line for the task list, e.g. `Run 'migrate'`. */
export function taskLabel(task: BeforeLaunchTask, configs: readonly RunConfig[] = useRun.getState().configs): string {
  const target = task.target ?? "";
  switch (task.kind) {
    case "run":
      return `Run '${configs.find((c) => c.id === target)?.name ?? target}'`;
    case "build":
      return configs.find((c) => c.id === target)?.name ?? "Build Project";
    case "buildModule":
      return target ? `Build Module '${target}'` : "Build Module";
    case "buildArtifacts":
      return "Build Artifacts";
    case TOMCAT_BUILD_TASK:
      return TASK_LABELS[TOMCAT_BUILD_TASK];
    case "maven":
    case "gradle":
      return target ? `${tx(TASK_LABELS[task.kind])}: ${target}` : tx(TASK_LABELS[task.kind]);
    case "dotnetBuild":
      return "Build .NET project";
    case "tool":
      return `External tool '${workflowSettings().externalTools.find((t) => t.id === target)?.name ?? target}'`;
    case "command":
      return target ? `Run '${target}'` : "Run shell command";
    case "toolWindow": {
      const tw = useContributions.getState().toolWindows.get(target);
      return `Activate '${tw ? toolWindowTitle(tw) : target}' tool window`;
    }
    default:
      return task.kind;
  }
}

/** Runs `config` to completion: true when it exited with code 0. */
async function runToEnd(
  config: RunConfig,
  chain: readonly string[],
  show?: boolean,
  signal?: AbortSignal,
  place: Place = null,
): Promise<boolean> {
  if (signal) {
    const results = await runConfigurationToCompletion(config, signal, chain);
    return results.every((result) => result.exitCode === 0 && !result.failedTests);
  }
  let done!: (ok: boolean) => void;
  const exited = new Promise<boolean>((resolve) => (done = resolve));
  const session = await startRun(config, undefined, undefined, {
    chain,
    show,
    noDevice: true,
    ...(place === null ? {} : { place }),
    onExit: (code, stopped) => done(code === 0 && !stopped),
  });
  if (!session || session.status === "failed") return false;
  return exited;
}

async function runTask(
  task: BeforeLaunchTask,
  config: RunConfig,
  chain: readonly string[],
  show?: boolean,
  signal?: AbortSignal,
  place: Place = null,
): Promise<string | null> {
  const target = task.target ?? "";
  const at = buildAt(place);
  switch (task.kind) {
    case "dotnetBuild": {
      // In the Build tool window, like Build Project: its messages link to the sources.
      const project = dotnetProjectFile(config);
      if (!project) return "Select a .NET project";
      return buildTask("build.buildModule", {
        target: pathIn(place, project),
        activate: false,
        wait: true,
        ...at,
      });
    }
    case "build": {
      if (target) return buildCMakeAt(place, target, show === true);
      // A configuration saved in one workspace member must not build the others
      // (#8722): the whole-window Build Project runs every member's build, so
      // another member's Maven errors abort a launch that never compiled them.
      // Scope the task to the configuration's own member; only a configuration
      // without a module or cwd (the open project itself) builds the window.
      // One that is debugged in a worktree names its folders there already.
      const home = (path: string | null | undefined) => (path ? pathOutOf(place, path) : path);
      const owner = configBuildRoot({ ...config, module: home(config.module), cwd: home(config.cwd) ?? null });
      const error = await buildTask(
        owner ? "build.buildModule" : BUILD_ACTION,
        owner ? { target: pathIn(place, owner), activate: false, wait: true, ...at } : { activate: false, ...at },
      );
      if (error) return error;
      return null;
    }
    case "buildModule": {
      const error = moduleTaskError(config, target);
      if (error) return error;
      const root = useProject.getState().project?.root;
      if (!root) return "Build did not start";
      const relative = target.startsWith(root + "/") ? target.slice(root.length + 1) : target;
      if (!useBuildPresentation.getState().modules.has(relative)) return `Module '${target}' no longer exists`;
      const path = /^(?:[A-Za-z]:[\\/]|\/)/.test(target) ? target : `${root}/${target}`;
      return buildTask("build.buildModule", { target: pathIn(place, path), activate: false, wait: true, ...at });
    }
    case "buildArtifacts":
      return buildTask("build.buildArtifacts", { activate: false, wait: true, ...at });
    case TOMCAT_BUILD_TASK:
      await buildTomcatArtifact(config);
      return null;
    case "maven":
    case "gradle": {
      const run = task.projectDir ? buildToolLaunchConfig(task.kind, target, task.projectDir) : null;
      if (!run) return tx("The build tool project is unavailable or the command line is empty");
      return (await runToEnd({ ...run, id: `${run.id}:before:${config.id}` }, chain, show, signal, place))
        ? null
        : tx`Build tool task '${target}' failed`;
    }
    case "run": {
      if (chain.includes(target)) return "The before launch tasks run in a cycle";
      const other = useRun.getState().configs.find((c) => c.id === target);
      if (!other) return `Configuration '${target}' no longer exists`;
      if (isCMakeBuild(other)) return buildCMakeAt(place, other.id, show === true);
      return (await runToEnd(other, chain, show, signal, place)) ? null : `'${other.name}' failed`;
    }
    case "tool": {
      const tool = workflowSettings().externalTools.find((t) => t.id === target);
      if (!tool) return `External tool '${target}' no longer exists`;
      const run = await externalToolConfig(tool);
      if (!run) return `'${tool.name}' was not run`;
      return (await runToEnd({ ...run, id: `${run.id}:before:${config.id}` }, chain, show, signal))
        ? null
        : `'${tool.name}' failed`;
    }
    case "command": {
      if (!target.trim()) return "No command";
      const run: RunConfig = {
        id: `before-launch:${config.id}:${target}`,
        name: target,
        kind: "shell",
        command: target,
        args: [],
        cwd: config.cwd,
        env: {},
        detected: true,
        isTest: false,
        debugAdapter: null,
      };
      return (await runToEnd(run, chain, show, signal, place)) ? null : `'${target}' failed`;
    }
    case "toolWindow": {
      if (!useContributions.getState().toolWindows.has(target)) return `Tool window '${target}' is not available`;
      if (!signal) toolWindowService().show(target, true);
      return null;
    }
    default:
      return `Unknown before launch task '${task.kind}'`;
  }
}

/** The folder of what `config` compiles, from the project's root. */
function compiledFolder(config: RunConfig, place: Place): string {
  const root = useProject.getState().project?.root ?? "";
  const project = dotnetProjectFile(config);
  const folder = pathOutOf(place, project ? project.replace(/[\\/][^\\/]*$/, "") : (config.cwd ?? ""));
  if (!folder || samePath(folder, root)) return "";
  return folder.startsWith(`${root}/`) ? folder.slice(root.length + 1) : folder;
}

/** "Build Before Every Run": builds where `config` starts, unless nothing changed there since a build that passed. */
async function buildFirst(config: RunConfig, place: Place): Promise<string | null> {
  const root = place ?? useProject.getState().project?.root;
  if (!root) return null;
  // An older host keeps no record of builds: then each run builds.
  const marks = await call(commands.buildMarks()).catch(() => null);
  const mark = Array.isArray(marks) ? marks.find((m) => samePath(m.root, root)) : undefined;
  if (mark?.running) {
    const where = placeName(place);
    return tx`A build runs in ${where}. Run it when that is done.`;
  }
  if (mark?.result === "passed" && !mark.changedSince) return null;
  const at = buildAt(place);
  const folder = compiledFolder(config, place);
  // A folder that was built as a whole is one build; else only what this configuration compiles is.
  if (!folder || mark?.known) return buildTask(BUILD_ACTION, { activate: false, ...at });
  const target = /^(?:[A-Za-z]:[\\/]|\/)/.test(folder) ? folder : `${root}/${folder}`;
  return buildTask("build.buildModule", { target, activate: false, wait: true, ...at });
}

async function buildsAndGoesOn(config: RunConfig, place: Place): Promise<boolean> {
  const entry = { configId: config.id, debug: false, place, builds: true };
  usePendingLaunches.setState((s) => ({ pending: [...s.pending, entry] }));
  try {
    const error = await buildFirst(config, place).catch((e: unknown) => (e instanceof Error ? e.message : String(e)));
    if (!error) return true;
    // Whoever stopped the build knows.
    if (error !== "Build cancelled") notStarted(config, txTemplate(error), error === "Build failed" ? "error" : "info");
    return false;
  } finally {
    usePendingLaunches.setState((s) => ({ pending: s.pending.filter((l) => l !== entry) }));
  }
}

function notStarted(config: RunConfig, body: string, level: "error" | "info" = "error") {
  notifications().notify({
    group: "run",
    level,
    title: `'${config.name}' was not started`,
    body,
    key: `run-before-launch-${config.id}`,
  });
}

/** The installed runner: every task in order; a failure is reported and aborts. */
export async function runBeforeLaunch(
  config: RunConfig,
  chain: readonly string[],
  show?: boolean,
  signal?: AbortSignal,
  place: Place = null,
): Promise<boolean> {
  if (!signal && buildsFirst(config)) return buildsAndGoesOn(config, place);
  for (const task of config.beforeLaunch ?? []) {
    signal?.throwIfAborted();
    let error: string | null;
    try {
      // oxlint-disable-next-line no-await-in-loop -- tasks run in order; the first failure aborts the launch and cancellation is checked between tasks
      error = await runTask(task, config, chain, show, signal, place);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    signal?.throwIfAborted();
    if (error) {
      notStarted(config, `${tx("Before launch")}: ${txTemplate(taskLabel(task))}: ${txTemplate(error)}`);
      return false;
    }
  }
  return true;
}
