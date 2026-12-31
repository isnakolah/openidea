/**
 * Build menu (Build Project ⌘F9, Recompile '<file>.java' ⇧⌘F9, Build Module,
 * Rebuild Project, Build Artifacts) and the Build tool window. The backend picks
 * the build system of the project or module: Maven, Gradle, Cargo, Go,
 * TypeScript, CMake or javac.
 */
import { lazyComponent } from "@/ui";
import type { DotnetCommand } from "@/bindings";
import { getContext, type ContextKeys } from "@/platform/context";
import { registerActions } from "@/platform/actions";
import { showFollowedBuild, type FollowedBuild } from "./followedBuild";
import { tx } from "@/platform/i18n";
import { basename, useProject } from "@/platform/project";
import { isVirtualUri } from "@/platform/virtualDocs";
import {
  maybeEditorService,
  registerLaunchBuildFollower,
  registerMenuGroup,
  registerPlaceState,
  registerTitleItem,
  registerToolWindow,
  toolWindowService,
  useWorkPlaces,
} from "@/workbench/contributions";
import { BuildTitleItem } from "./BuildTitleItem";
import { placeBuildState, useBuildMarks, watchBuildTools, watchMarks, workPlaceNow, worktreeOfPath } from "./places";
import { revealSyncBuild, useBuildSync } from "@/platform/buildSync";
import {
  BUILD_RUNNING,
  followLaunchBuild,
  followPlace,
  isBuilding,
  resetBuildRun,
  startBuild,
  startCompileFile,
  startDotnetCommand,
  startDotnetEf,
  startDotnetT4,
  startDotnetFormat,
  startDotnetPublish,
  stopBuild,
  useBuildRun,
  useBuildTab,
} from "./store";

const BuildHeaderActions = lazyComponent(() => import("./BuildView").then((m) => m.BuildHeaderActions));
const BuildHeader = lazyComponent(() => import("./BuildView").then((m) => m.BuildHeader));
const BuildView = lazyComponent(() => import("./BuildView").then((m) => m.BuildView));

const WHEN = `projectOpen && !${BUILD_RUNNING}`;

function showSync(focus: boolean) {
  useBuildTab.setState({ tab: "sync" });
  try {
    toolWindowService().show("build", focus);
  } catch {
    // No workbench (tests / settings window).
  }
}

/** The folder a caller names: a worktree of the project, or the project's own. */
function givenPlace(arg: unknown): string | undefined {
  return typeof arg === "object" && arg !== null && "place" in arg && typeof arg.place === "string"
    ? arg.place
    : undefined;
}

/** Where Build works now, `null` for the project's own folder. */
function shownPlace(): string | null {
  const place = workPlaceNow();
  return place && !place.isProject ? place.root : null;
}

/** Two places may build at the same time, one place only once. */
function canBuild({ ctx, arg }: { ctx: ContextKeys; arg?: unknown }): boolean {
  const place = givenPlace(arg);
  return place === undefined ? !ctx[BUILD_RUNNING] : !isBuilding(place);
}

/** The module to build: the invoker's path (project view) or the active editor's file. */
function moduleTarget(arg: unknown): string | null {
  if (typeof arg === "string" && arg) return arg;
  if (typeof arg === "object" && arg !== null && "target" in arg && typeof arg.target === "string") return arg.target;
  return maybeEditorService()?.activePath() ?? null;
}

/** The local Java source file to compile: the invoker's path or the active editor's file. */
function javaFileTarget(arg: unknown, ctx: ContextKeys = getContext()): string | null {
  const path =
    typeof arg === "string" && arg
      ? arg
      : typeof arg === "object" && arg !== null && "target" in arg && typeof arg.target === "string"
        ? arg.target
        : (maybeEditorService()?.activePath() ?? (typeof ctx.editorPath === "string" ? ctx.editorPath : null));
  return path && !isVirtualUri(path) && /\.java$/i.test(path) ? path : null;
}

function useErrorBadge(): number | null {
  return useBuildRun((s) =>
    s.status === "failed" ? s.messages.filter((m) => m.severity === "error").length + s.more || null : null,
  );
}

export function activate(): () => void {
  const disposers = [
    registerLaunchBuildFollower(followLaunchBuild),
    registerToolWindow({
      id: "build",
      title: "Build",
      icon: "toolwindow-build",
      anchor: "bottom",
      stripe: "onUse",
      order: 6,
      component: BuildView,
      headerContent: BuildHeader,
      headerActions: BuildHeaderActions,
      actionsShown: true,
      useBadge: useErrorBadge,
    }),
    registerTitleItem({
      id: "build.project",
      title: "Build Project",
      icon: "build-project",
      align: "right",
      priority: -1,
      component: BuildTitleItem,
    }),
    registerActions([
      {
        // Follow reached a build the agent ran (a `FollowedBuild`).
        id: "build.followStep",
        title: "Show Followed Build",
        category: "Build",
        hidden: true,
        when: "projectOpen",
        run: ({ arg }) => showFollowedBuild(arg as FollowedBuild),
      },
      {
        id: "build.buildProject",
        title: "Build Project",
        description: "Compiles the project's sources and tests with its build system",
        category: "Build",
        icon: "build-project",
        when: "projectOpen",
        enabled: canBuild,
        keywords: ["compile", "make", "mvn", "gradle", "cargo", "tsc", "go build", "cmake"],
        // Awaitable: Run's "Build" before launch task waits for the result.
        run: async ({ arg }) => {
          const activate = !(typeof arg === "object" && arg !== null && "activate" in arg && arg.activate === false);
          const given = givenPlace(arg);
          const place = given ?? shownPlace();
          // The selected CMake configuration is one of the project's own folder.
          const cmake =
            arg == null
              ? place === null && getContext()["run.cmakeBuild"]
              : typeof arg === "object" && arg !== null && "cmake" in arg
                ? arg.cmake
                : null;
          const title =
            typeof arg === "object" && arg !== null && "title" in arg && typeof arg.title === "string"
              ? arg.title
              : null;
          const id = typeof cmake === "string" ? cmake : null;
          await startBuild("build", null, activate, id, title, id ? (given ?? null) : place);
        },
      },
      {
        id: "build.buildModule",
        title: "Build Module",
        description: "Compiles the module of the current file",
        category: "Build",
        when: "projectOpen",
        enabled: canBuild,
        keywords: ["recompile", "compile file", "make module"],
        run: ({ arg }) => {
          const options = typeof arg === "object" && arg !== null ? arg : {};
          const activate = !("activate" in options && options.activate === false);
          const target = moduleTarget(arg);
          const place = givenPlace(arg) ?? (target ? worktreeOfPath(target) : shownPlace());
          const build = startBuild("build", target, activate, null, null, place);
          if ("wait" in options && options.wait === true) return build.then(() => undefined);
        },
      },
      {
        id: "build.compileFile",
        title: "Recompile",
        description: "Compiles the current Java file with javac, without building its module",
        category: "Build",
        when: WHEN,
        enabled: ({ ctx, arg }) => javaFileTarget(arg, ctx) !== null,
        keywords: ["compile file", "javac", "single file"],
        run: ({ ctx, arg }) => {
          const options = typeof arg === "object" && arg !== null ? arg : {};
          const activate = !("activate" in options && options.activate === false);
          const file = javaFileTarget(arg, ctx);
          if (file) void startCompileFile(file, activate);
        },
      },
      {
        id: "build.rebuildProject",
        title: "Rebuild Project",
        description: "Cleans the build outputs, then builds the project",
        category: "Build",
        icon: "build-rebuild",
        when: "projectOpen",
        enabled: canBuild,
        keywords: ["clean", "compile"],
        run: ({ arg }) => {
          const place = givenPlace(arg) ?? shownPlace();
          const cmake = place === null && getContext()["run.cmakeBuild"];
          void startBuild("rebuild", null, true, typeof cmake === "string" ? cmake : null, null, place);
        },
      },
      {
        id: "build.buildArtifacts",
        title: "Build Artifacts",
        description: "Packages the current module's artifacts, or the whole project when no file is active",
        category: "Build",
        when: "projectOpen",
        enabled: canBuild,
        keywords: ["package", "assemble", "jar", "release", "module"],
        run: ({ arg }) => {
          const options = typeof arg === "object" && arg !== null ? arg : {};
          const activate = !("activate" in options && options.activate === false);
          const target = moduleTarget(arg);
          const place = givenPlace(arg) ?? (target ? worktreeOfPath(target) : shownPlace());
          const build = startBuild("artifacts", target, activate, null, null, place);
          if ("wait" in options && options.wait === true) return build.then(() => undefined);
        },
      },
      // The .NET feature picks the solution or project and runs this.
      {
        id: "build.dotnetFormat",
        title: "Run dotnet format",
        category: "Build",
        hidden: true,
        when: WHEN,
        run: ({ arg }) => {
          const a = arg as { file: string; verify?: boolean };
          void startDotnetFormat(a.file, a.verify === true);
        },
      },
      // The .NET feature's Publish dialog runs this.
      {
        id: "build.dotnetPublish",
        title: "Run dotnet publish",
        category: "Build",
        hidden: true,
        when: WHEN,
        run: ({ arg }) => {
          const a = arg as { file: string; options: string[] };
          void startDotnetPublish(a.file, a.options);
        },
      },
      // The .NET tool window's Build, Clean and Restore run this; `onDone` gets whether it succeeded.
      {
        id: "build.dotnetCommand",
        title: "Run dotnet build, clean or restore",
        category: "Build",
        hidden: true,
        when: WHEN,
        run: async ({ arg }) => {
          const a = arg as {
            file: string;
            command: DotnetCommand;
            options?: string[];
            onDone?: (success: boolean) => unknown;
          };
          const result = await startDotnetCommand(a.file, a.command, a.options ?? []);
          if (result) await a.onDone?.(result.success);
        },
      },
      // The .NET feature's EF Core actions run this; `onDone` gets whether it succeeded.
      {
        id: "build.dotnetEf",
        title: "Run dotnet ef",
        category: "Build",
        hidden: true,
        when: WHEN,
        run: async ({ arg }) => {
          const a = arg as {
            file: string;
            startup: string;
            framework: string;
            args: string[];
            rerun: string;
            onDone?: (success: boolean) => unknown;
          };
          const result = await startDotnetEf(a.file, a.startup, a.framework, a.args, a.rerun);
          if (result) await a.onDone?.(result.success);
        },
      },
      // The .NET feature's Run T4 Template action runs this; `onDone` gets whether it succeeded.
      {
        id: "build.dotnetT4",
        title: "Run t4",
        category: "Build",
        hidden: true,
        when: WHEN,
        run: async ({ arg }) => {
          const a = arg as { file: string; rerun: string; onDone?: (success: boolean) => unknown };
          const result = await startDotnetT4(a.file, a.rerun);
          if (result) await a.onDone?.(result.success);
        },
      },
      {
        id: "build.stop",
        title: "Stop Build",
        category: "Build",
        icon: "stop",
        when: "projectOpen",
        enabled: ({ ctx, arg }) => (givenPlace(arg) === undefined ? !!ctx[BUILD_RUNNING] : isBuilding(givenPlace(arg))),
        run: ({ arg }) => stopBuild(givenPlace(arg)),
      },
      {
        id: "build.showSync",
        title: "Show Sync in Build",
        description: "Shows the last Gradle sync, build by build, in the Build tool window",
        category: "Build",
        when: "projectOpen",
        run: ({ arg }) => {
          revealSyncBuild(typeof arg === "string" ? arg : undefined);
          showSync(true);
        },
      },
    ]),
    registerMenuGroup({
      id: "build.module",
      menus: ["projectView"],
      order: 40,
      items: (_menu, ctx) =>
        ctx.paths.length === 1 && useProject.getState().project
          ? [{ kind: "action", action: "build.buildModule", arg: ctx.paths[0] }]
          : [],
    }),
    // One Java file in the editor, its tab or the project view: compile it with
    // javac instead of building its module.
    registerMenuGroup({
      id: "build.compileFile",
      menus: ["editor", "editorTab", "projectView"],
      order: 40,
      items: (_menu, { paths, dirs }) => {
        const path = paths.length === 1 && !dirs?.[0] ? paths[0]! : null;
        if (!path || isVirtualUri(path) || !/\.java$/i.test(path) || !useProject.getState().project) return [];
        return [{ kind: "action", action: "build.compileFile", arg: path, label: tx`Recompile '${basename(path)}'` }];
      },
    }),
    useProject.subscribe((s, prev) => {
      if (s.project?.root !== prev.project?.root) resetBuildRun();
    }),
    watchMarks(),
    watchBuildTools(),
    useWorkPlaces.subscribe(followPlace),
    useBuildMarks.subscribe(followPlace),
    registerPlaceState({ read: placeBuildState, subscribe: (changed) => useBuildMarks.subscribe(changed), rank: 0 }),
    // A failed sync shows its Sync tab, as IDEA does; one that succeeds stays out of the way.
    useBuildSync.subscribe((s, prev) => {
      if (s.run?.status === "failed" && s.run.reveal && prev.run?.status === "running" && s.run.id === prev.run.id)
        showSync(false);
    }),
  ];
  return () => {
    disposers.reverse().forEach((d) => d());
    resetBuildRun();
  };
}
