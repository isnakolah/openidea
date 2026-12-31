/**
 * Run and Build in the place of the open tab: `/?factory=RunBoard` in the project, `/?factory=RunTask` in a
 * worktree, and the others with the menu of places, the Run dropdown, a run that was taken over, starts that
 * wait for memory, and builds that run and that failed.
 */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { BuildMark, FactorySnapshot, RunConfig, RunInfo, RunOwner, TaskDetail, Worktree } from "@/platform/ipc";
import { setInvokeRoute } from "@/platform/tauriCore";
import { AGENTS_WINDOW, notifications, toolWindowService, useDebugRunSessions } from "@/workbench/contributions";
import { setNow } from "../../shared/format";
import { loadTask } from "../../store";
import { fromIda, fromNoor, LATE, lateOrders, noteOnNow } from "../activity";
import { orders } from "../board";
import type { Scene, Scenes } from "../current";
import { besideLead } from "../lead";
import { inUse } from "../limits";
import { at } from "../people";
import { jiraAnswers, lateTicketAt, otherTickets } from "../story";
import { ROOT, treeOf } from "../task-files";
import { detailOf } from "../task-parts";

const NOW = "15:06";
const MINUTE = 60_000;

/** The folders of the tasks at work, by task; 0 is the project. */
const FOLDERS: Record<number, string> = {
  0: ROOT,
  43: treeOf("task-43"),
  44: treeOf("task-44"),
  45: treeOf("ORD-741"),
  48: treeOf("task-48"),
  49: treeOf("task-49"),
  50: treeOf("task-50"),
  52: treeOf("ORD-733"),
};
const BRANCHES: Record<number, string> = {
  0: "main",
  43: "feature/table-plan",
  44: "feature/zoom-on-phones",
  45: "feature/ORD-741-photo-menu",
  48: "feature/narrow-screen-fixes",
  49: "feature/waiting-list",
  50: "feature/card-deposits",
  52: LATE,
};
const folderOf = (task: number) => FOLDERS[task]!;

const YOU: RunOwner = { kind: "you", name: "", role: null, task: null, startedBy: null, taken: false };
const by = (name: "Tester" | "Builder" | "Reviewer", task: number): RunOwner => ({
  kind: "member",
  name,
  role: name.toLowerCase(),
  task,
  startedBy: null,
  taken: false,
});

const config = (id: string, name: string, over: Partial<RunConfig> = {}): RunConfig => ({
  id,
  name,
  kind: "dotnet",
  command: "dotnet",
  args: ["run"],
  cwd: ROOT,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: "netcoredbg",
  ...over,
});
const API = config("orders-api", "Orders API");
const WEB = config("shop-web", "Shop Web", { kind: "npm", command: "npm", args: ["run", "dev"], debugAdapter: null });
const TESTS = config("order-tests", "Order Tests", { kind: "dotnet-test", args: ["test"], isTest: true });
const BOTH = config("api-and-web", "Orders API and Shop Web", {
  kind: "compound",
  command: "",
  args: [],
  debugAdapter: null,
  compound: [API.id, WEB.id],
});

interface Runs {
  config: RunConfig;
  task: number;
  owner: RunOwner;
  minutes: number;
  port?: number;
  waits?: boolean;
  /** How many of its tests are done, of how many. */
  tests?: [done: number, total: number];
  /** It is over, with this exit code; `null`: it never started. */
  ended?: number | null;
}

const tester52: Runs = { config: API, task: 52, owner: by("Tester", 52), minutes: 12, port: 5002 };
const web45: Runs = { config: WEB, task: 45, owner: by("Tester", 45), minutes: 31, port: 5176 };
const tests48: Runs = { config: TESTS, task: 48, owner: by("Builder", 48), minutes: 1, tests: [14, 61] };
const usual = [tester52, web45, tests48];

/** A build that ended today at `time`, as the sentence about it leaves the day out. */
function built(task: number, time: string, owner: RunOwner, over: Partial<BuildMark> = {}): BuildMark {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return {
    root: folderOf(task),
    running: false,
    share: null,
    result: "passed",
    endedMs: new Date().setHours(hours, minutes, 0, 0),
    by: owner,
    problems: [],
    more: 0,
    changedSince: null,
    known: true,
    ...over,
  };
}

const goesOn = (task: number, owner: RunOwner, share: number): BuildMark =>
  built(task, NOW, owner, { running: true, share, result: null, endedMs: null });

const changed = built(0, "14:52", YOU, { changedSince: "Shop.cs" });

const failed49 = built(49, "15:04", by("Builder", 49), {
  result: "failed",
  problems: [
    { file: "src/Waiting/WaitingList.cs", line: 30, column: 18, message: "‘Queue’ has no member ‘First’" },
    {
      file: "src/Waiting/WaitingListController.cs",
      line: 17,
      column: 26,
      message: "Cannot convert ‘Guest’ to ‘GuestId’",
    },
  ],
});

/** The builds of all places; `main` is the project's. */
const builds = (main: BuildMark): BuildMark[] => [
  main,
  built(43, "14:12", by("Builder", 43)),
  goesOn(44, by("Builder", 44), 0.57),
  built(45, "14:20", by("Builder", 45)),
  built(48, "14:58", by("Builder", 48)),
  failed49,
  built(50, "14:41", by("Builder", 50)),
  built(52, "14:49", by("Builder", 52)),
];

/** The project's Git: its branch and those of the worktrees beside it. */
function serveWorktrees() {
  const trees = Object.entries(FOLDERS).map(([task, path]): Worktree => ({
    path,
    head: "a".repeat(40),
    branch: BRANCHES[Number(task)] ?? null,
    main: task === "0",
    locked: false,
    prunable: false,
  }));
  setInvokeRoute((command) => (command === "vcs_worktrees" ? Promise.resolve(trees) : null));
}

async function fillGit() {
  const { useVcs } = await import("@/features/vcs/store");
  useVcs.setState({
    available: true,
    root: ROOT,
    roots: [ROOT],
    repo: ROOT,
    branchRoot: ROOT,
    branch: { head: "main", headCommit: "a".repeat(40), upstream: null, ahead: 0, behind: 0, operation: null },
  });
}

/** What runs, as the host would have told this window. */
async function fillRuns(runs: readonly Runs[]) {
  const [{ fillSampleTests, useRun }, { useHostRuns }] = await Promise.all([
    import("@/features/run/store"),
    import("@/features/run/places"),
  ]);
  const now = Date.now();
  const started = (minutes: number) => now - minutes * MINUTE;
  // The second run of a configuration in one place needs a configuration that allows it.
  const isTwice = (id: string) => {
    const tasks = runs.filter((r) => r.config.id === id).map((r) => r.task);
    return new Set(tasks).size < tasks.length;
  };
  const idOf = ({ task, config: own }: Runs, i: number) =>
    `sample:${task}:${own.id}${runs.findIndex((r) => r.task === task && r.config.id === own.id) < i ? `:${i}` : ""}`;
  useRun.setState({
    configs: [API, WEB, BOTH, TESTS].map((c) => (isTwice(c.id) ? { ...c, allowParallel: true } : c)),
    loaded: true,
    loadError: null,
    selectedId: API.id,
    topId: null,
    topPlace: undefined,
    topRun: null,
    sessions: runs.map(({ config: own, task, owner, minutes, port, waits, ended }, i) => ({
      id: idOf(runs[i]!, i),
      runId: waits ? null : i + 1,
      config: { ...own, cwd: folderOf(task) },
      status: waits ? "starting" : ended === undefined ? "running" : ended === null ? "failed" : "finished",
      exitCode: ended ?? null,
      startedAt: started(minutes),
      endedAt: ended === undefined ? null : started(minutes) + 4000,
      stdinClosed: false,
      root: folderOf(task),
      owner,
      port,
    })),
  });
  runs.forEach((r, i) => r.tests && fillSampleTests(idOf(r, i), ...r.tests));
  useHostRuns.setState({
    runs: runs.map(({ config: own, task, owner, minutes, port, waits, ended }, i): RunInfo => ({
      id: i + 1,
      configId: own.id,
      name: own.name,
      pid: null,
      running: !waits && ended === undefined,
      pty: false,
      root: folderOf(task),
      startedMs: waits ? null : started(minutes),
      owner,
      port: port ?? null,
    })),
  });
}

async function fillBuilds(marks: BuildMark[]) {
  const { useBuildMarks } = await import("@/features/build/places");
  useBuildMarks.setState({ marks });
}

async function openChooser() {
  const { useRun } = await import("@/features/run/store");
  useRun.setState({ chooserOpen: true, chooserMode: "select" });
}

/** The tasks that work in a folder nobody on the team says. */
const tasksOf = (factory: FactorySnapshot): Record<number, TaskDetail> => {
  const cardOf = (id: number) => factory.cards.find((c) => c.id === id)!;
  const workspace = (task: number): TaskDetail["workspace"] => ({
    state: "ready",
    path: folderOf(task),
    branch: BRANCHES[task]!,
    note: null,
    running: null,
  });
  const late = lateOrders([noteOnNow, fromNoor, fromIda]);
  return {
    ...Object.fromEntries([43, 45, 49].map((id) => [id, detailOf(cardOf(id), { workspace: workspace(id) })])),
    52: { ...late, card: cardOf(52), decisions: factory.decisions.filter((d) => d.task === 52) },
  };
};

interface Shows {
  /** The task whose tab is open; the board without one. */
  task?: number;
  runs?: readonly Runs[];
  marks?: BuildMark[];
  over?: Partial<FactorySnapshot>;
  light?: boolean;
  width?: number;
  then?: () => void | Promise<void>;
}

function scene({ task, runs = usual, marks = builds(changed), over, light = false, width, then }: Shows): Scene {
  const factory = orders(over);
  const tasks = tasksOf(factory);
  setNow(at(NOW));
  serveWorktrees();
  return {
    factory,
    tasks,
    tickets: { "ORD-733": lateTicketAt("answered"), ...otherTickets() },
    answers: jiraAnswers,
    dark: !light,
    light,
    width,
    open: async () => {
      setNow(at(NOW));
      await fillGit();
      await fillRuns(runs);
      await executeAction("factory.board.open");
      // A folder that only the task's own record names is known once that was read.
      await Promise.all(Object.keys(tasks).map((id) => loadTask(Number(id))));
      if (task !== undefined) await executeAction("factory.task.open", { task });
      await fillBuilds(marks);
      toolWindowService().show(AGENTS_WINDOW, false);
      await then?.();
    },
  };
}

const waiting = (config: RunConfig, place: string, task: number | null, member: string | null, since: string) => ({
  id: `waits:${place}:${config.id}`,
  kind: config.isTest ? ("check" as const) : ("server" as const),
  task,
  member,
  what: null,
  reason: "memory" as const,
  text: "Memory is full: 4 of 4 GB is in use.",
  sinceMs: at(since),
  yours: member === null,
  config: config.name,
  place,
});

function full(): Partial<FactorySnapshot> {
  const { limits, usage } = inUse(orders(), true);
  const queue = [waiting(API, "orders", null, null, "15:06"), waiting(TESTS, "#45", 45, "Tester-1", "15:05")];
  return { limits, usage: { ...usage, queue } };
}

/** The Lead's window is shut in a narrow one. */
const shutLead = () => toolWindowService().hide(AGENTS_WINDOW);

const showPlaces = () => document.querySelector<HTMLElement>("[data-work-place]")?.click();

/** The console of a run the person has taken from the Tester. */
async function showTaken() {
  const { useRun } = await import("@/features/run/store");
  useRun.setState((s) => ({ activeSession: s.sessions[0]?.id ?? null }));
  toolWindowService().show("run", false);
  const who = tx("Tester");
  notifications().notify({ level: "info", title: tx`It is yours now. The ${who} leaves it alone.`, group: "run" });
}

/** The person's start in the project waits for the build before it. */
async function launch() {
  const { usePendingLaunches } = await import("@/features/run/processes");
  usePendingLaunches.setState({ pending: [{ configId: API.id, debug: false, builds: true }] });
}

const openBuild = async () => (await import("@/features/build/store")).openBuildWindow(folderOf(49));

/** Your debug session in the folder of #52 stands at a breakpoint. */
async function pause() {
  const { inPlace } = await import("@/features/run/places");
  const nothing = () => {};
  useDebugRunSessions.setState({
    sessions: [
      {
        id: 1,
        configId: API.id,
        name: API.name,
        startedAt: Date.now() - 3 * MINUTE,
        paused: true,
        config: inPlace(API, folderOf(52)),
        rerun: nothing,
        stop: nothing,
        resume: nothing,
        show: nothing,
      },
    ],
  });
}

/** What runs in the folder of #45 was picked in the list, while the tab of #52 is open. */
async function pickElsewhere() {
  const { putOnTop } = await import("@/features/run/top");
  putOnTop(WEB.id, { at: folderOf(45) });
}

const taken: Runs = {
  ...tester52,
  owner: { ...by("Tester", 52), kind: "you", name: "", startedBy: "Tester", taken: true },
};
const mine: Runs = { config: API, task: 0, owner: YOU, minutes: 48, port: 5000 };
const reviewer43: Runs = { config: API, task: 43, owner: by("Reviewer", 43), minutes: 6, port: 5001 };

const waits: Runs[] = [
  { config: API, task: 0, owner: YOU, minutes: 0, waits: true },
  tester52,
  web45,
  { config: TESTS, task: 45, owner: by("Tester", 45), minutes: 1, waits: true },
];

const ended: Runs = { config: API, task: 52, owner: YOU, minutes: 2, ended: 1 };
/** Two of yours in one place, and one in another. */
const yours: Runs[] = [
  { ...mine, task: 52, minutes: 30, port: 5001 },
  { ...mine, task: 52, minutes: 5, port: 5002 },
  { config: WEB, task: 0, owner: YOU, minutes: 11, port: 5173 },
  web45,
];

const failed = (light: boolean) => scene({ task: 49, light, then: openBuild });

const scenes: Scenes = {
  RunBoard: () => scene({}),
  RunTask: () => scene({ task: 52 }),
  RunTaskLight: () => scene({ task: 52, light: true }),
  RunPlaces: () => scene({ task: 52, then: showPlaces }),
  RunNarrow: () => scene({ task: 52, width: 1000, then: shutLead }),
  RunOpen: () => scene({ task: 52, runs: [tester52, reviewer43, web45, tests48, mine], then: openChooser }),
  RunOpenLight: () => scene({ light: true, then: openChooser }),
  RunTaken: () => scene({ task: 52, runs: [taken, web45, tests48], then: showTaken }),
  RunWaits: () => scene({ runs: waits, marks: builds(built(0, NOW, YOU)), over: full(), then: openChooser }),
  RunExit: () => scene({ task: 52, runs: [ended, web45] }),
  RunExitLight: () => scene({ task: 52, runs: [ended, web45], light: true }),
  RunFailed: () => scene({ task: 52, runs: [{ ...ended, ended: null }, web45] }),
  RunPaused: () => scene({ task: 52, runs: [web45], then: pause }),
  RunPausedLight: () => scene({ task: 52, runs: [web45], light: true, then: pause }),
  RunTwice: () => scene({ task: 52, runs: yours, then: openChooser }),
  RunElsewhere: () => scene({ task: 52, then: pickElsewhere }),
  RunElsewhereLight: () => scene({ task: 52, light: true, then: pickElsewhere }),
  RunElsewhereNarrow: () => scene({ task: 52, width: 600, then: pickElsewhere }),
  BuildRunning: () => scene({ marks: builds(goesOn(0, YOU, 0.57)), then: launch }),
  BuildFailed: () => failed(false),
  BuildFailedLight: () => failed(true),
  MotionRun: () => scene({}),
};

export const runScenes = besideLead(scenes, Object.keys(scenes));
