/** The Browser view of Work: `/?factory=Browser`, with nothing running, and for a product that is no web page. */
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
import { at, busy } from "../people";
import { currentScene, type Scene, type Scenes } from "../scene";
import { card, coinRun, landed, tableForTwo } from "../table";
import { inRoot, ROOT } from "../task-files";
import { candidate, detailOf, proof, say } from "../task-parts";

const SESSION = "sample-browser-tester";
const URL_52 = "http://localhost:5173/checkout";
const OPENING = { title: "Show when the kitchen is closed", candidate: "A", checksTotal: 4 };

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

/** #52 is with Tester-1; `session` is where it drives the product. */
function factoryAt(session: string | null): FactorySnapshot {
  const f = tableForTwo();
  return {
    ...f,
    cards: [
      ...f.cards
        .filter((c) => c.id !== 52 && c.id !== 41)
        .map((c) => (c.id === 42 ? { ...c, people: ["Tester-2"] } : c)),
      card(52, { ...OPENING, state: "testing", people: ["Tester-1"], checksPassed: 2, sinceMs: at("15:16") }),
      landed(41, 6, 3.2, at("14:52"), { candidate: "A" }),
    ],
    members: f.members.map((m) =>
      m.name === "Tester-1" ? { ...m, ...busy(52, "Trying “Order for tomorrow”", "15:16"), session } : m,
    ),
  };
}

const detail52 = (running: string | null, kept: TaskStep[]): TaskDetail =>
  detailOf(card(52, { ...OPENING, state: "testing", people: ["Tester-1"] }), {
    candidates: [candidate("A", 1, "9b41c07", "Builder-2", "15:15", 5, 84, 12)],
    workspace: {
      state: "ready",
      path: inRoot(".openidea/worktrees/task-52"),
      branch: "task/52",
      note: null,
      running,
    },
    steps: kept,
  });

const detail41 = () =>
  detailOf(landed(41, 6, 3.2, at("14:52"), { candidate: "A" }), {
    messages: [
      say("browser-41", "Tester-1", "14:49", "The form works on a phone.", {
        proof: [proof("browser-booking", "recording", "Booking a table")],
      }),
    ],
  });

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

const web = (running: boolean) =>
  useWebRunConfigs.setState({ configs: [{ id: dev.id, name: dev.name, url: "http://localhost:5174/", running }] });

/** A start takes a moment here too. */
const soon = (run: () => void) => new Promise<void>((done) => setTimeout(() => (run(), done()), 400));

/** Lets the view start results: the sample has no processes. */
function standInForRuns() {
  provideRunConfigurationChecks({ configurations: () => [dev], subscribe: () => () => {}, run: async () => [] });
  overrideActions([
    { id: "run.startInBackground", title: "Start Without Opening", hidden: true, run: () => soon(() => web(true)) },
    {
      id: "run.runConfig",
      title: "Run Configuration",
      hidden: true,
      run: async () => {
        const scene = currentScene();
        await soon(() => void (scene?.tasks && (scene.tasks[52] = detail52(URL_52, []))));
        await loadTask(52);
      },
    },
  ]);
}

function scene(factory: FactorySnapshot, tasks: Record<number, TaskDetail>, driven: boolean): Scene {
  setNow(at("15:19"));
  return {
    factory,
    tasks,
    open: async () => {
      provideBrowserPages(samplePages(driven ? { session: SESSION, url: URL_52 } : undefined));
      standInForRuns();
      web(driven);
      await executeAction("factory.board.open");
      toolWindowService().hide(AGENTS_WINDOW);
      await openWorkView("browser");
    },
  };
}

export const browserScenes: Scenes = {
  Browser: () => scene(factoryAt(SESSION), { 41: detail41(), 52: detail52(URL_52, steps) }, true),
  BrowserEmpty: () => scene(factoryAt(null), { 41: detail41(), 52: detail52(null, []) }, false),
  BrowserGame: () => scene(coinRun(), {}, false),
};
