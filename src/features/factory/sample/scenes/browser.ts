/** The Browser view of Work: `/?factory=Browser`, with nothing running, with results to start, and for a game. */
import { executeAction, overrideActions } from "@/platform/actions";
import type { FactorySnapshot, RunConfig, TaskDetail, TaskStep } from "@/platform/ipc";
import {
  AGENTS_WINDOW,
  provideBrowserPages,
  provideRunConfigurationChecks,
  toolWindowService,
  useWebRunConfigs,
} from "@/workbench/contributions";
import { openWorkView } from "../../board/workViews";
import { setNow } from "../../shared/format";
import { loadTask } from "../../store";
import { samplePages } from "../browserPages";
import { workScenes } from "../board";
import { at, busy, member } from "../people";
import { currentScene, type Scene, type Scenes } from "../current";
import { coinRun } from "../table";
import { ROOT } from "../task-files";
import { detailOf, proof, say } from "../task-parts";

const SESSION = "sample-browser-tester";
const URL_52 = "http://localhost:5173/checkout";
const MAIN = "http://localhost:5174/";

const step = (text: string, from: string, over: Partial<TaskStep> = {}): TaskStep => ({
  text,
  startedMs: at(from),
  endedMs: at(from) + 20_000,
  passed: true,
  proof: [],
  ...over,
});

const steps: TaskStep[] = [
  step("Opened the menu at 22:30", "15:18", { proof: [proof("browser-menu", "recording", "Menu at 22:30")] }),
  step("Sees “Closed now” and the opening time", "15:18", {
    proof: [proof("browser-closed", "screenshot", "Closed now")],
  }),
  step("Adding a dish is switched off", "15:19", { proof: [proof("browser-dish", "screenshot", "Dish switched off")] }),
  step("Trying “Order for tomorrow”", "15:19", { endedMs: null, passed: null }),
];

const main = () => workScenes.Main!();

/** The day of the Main scene. */
const quiet = (): FactorySnapshot => main().factory!;

/** The same once the design is chosen, with a Tester that drives #52. */
function driving(): FactorySnapshot {
  const f = quiet();
  const tester = member("tester", 2, { ...busy(52, "Trying “Order for tomorrow”", "15:16"), session: SESSION });
  return { ...f, designsWaiting: 0, members: [...f.members, tester] };
}

/** #52 with a worktree its result can run in, and where it serves. */
const ready = (running: string | null, kept: TaskStep[]): TaskDetail => ({
  ...main().tasks![52]!,
  workspace: { ...main().tasks![52]!.workspace, running },
  steps: kept,
});

/** #52 without one: there is no result to start. */
const bare = (): TaskDetail => ({
  ...main().tasks![52]!,
  workspace: { state: "none", path: null, branch: null, note: null, running: null },
});

/** The last one that landed; its run was recorded. */
const detail46 = () =>
  detailOf(
    quiet().cards.find((c) => c.id === 46)!,
    {
      messages: [
        say("browser-46", "Tester-1", "10:05", "Paying works on a phone.", {
          proof: [proof("browser-paying", "recording", "Paying on a phone")],
        }),
      ],
    },
  );

const dev: RunConfig = {
  id: "npm:dev",
  name: "dev",
  kind: "npm",
  command: "npm",
  args: ["run", "dev"],
  cwd: ROOT,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: null,
};

const web = (running: boolean, url: string) =>
  useWebRunConfigs.setState({ configs: [{ id: dev.id, name: dev.name, url, running }] });

/** A start takes a moment here too. */
const soon = (run: () => void) => new Promise<void>((done) => setTimeout(() => (run(), done()), 400));

/** Lets the view start results: the sample has no processes. */
function standInForRuns(url: string) {
  provideRunConfigurationChecks({ configurations: () => [dev], subscribe: () => () => {}, run: async () => [] });
  overrideActions([
    {
      id: "run.startInBackground",
      title: "Start Without Opening",
      hidden: true,
      run: () => soon(() => web(true, url)),
    },
    {
      id: "run.runConfig",
      title: "Run Configuration",
      hidden: true,
      run: async () => {
        const scene = currentScene();
        await soon(() => void (scene?.tasks && (scene.tasks[52] = ready(URL_52, []))));
        await loadTask(52);
      },
    },
  ]);
}

interface Shows {
  tasks: Record<number, TaskDetail>;
  driven?: boolean;
  /** Where the app of the main checkout serves once it runs. */
  home?: string;
  dark?: boolean;
}

function scene(factory: FactorySnapshot, { tasks, driven = false, home = MAIN, dark = false }: Shows): Scene {
  setNow(at("15:19"));
  return {
    factory,
    tasks,
    dark,
    open: async () => {
      provideBrowserPages(samplePages(driven ? { session: SESSION, url: URL_52 } : undefined));
      standInForRuns(home);
      web(false, home);
      await executeAction("factory.board.open");
      toolWindowService().show(AGENTS_WINDOW, false);
      await openWorkView("browser");
    },
  };
}

const watched = (dark: boolean) => scene(driving(), { tasks: { 52: ready(URL_52, steps) }, driven: true, dark });
const empty = (dark: boolean) => scene(quiet(), { tasks: { 52: bare() }, home: URL_52, dark });

export const browserScenes: Scenes = {
  Browser: () => watched(true),
  BrowserLight: () => watched(false),
  BrowserEmpty: () => empty(true),
  BrowserEmptyLight: () => empty(false),
  /** Results of tasks can be started too, and one was recorded. */
  BrowserStart: () => scene(quiet(), { tasks: { 46: detail46(), 52: ready(null, []) } }),
  BrowserGame: () => scene(coinRun(), { tasks: {} }),
};
