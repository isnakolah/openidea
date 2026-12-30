/** A quick task: started, on the board, seen, kept and dropped: `/?factory=QuickReady`. */
import { executeAction, overrideActions } from "@/platform/actions";
import type { Decision, DecisionOption, Fault, QuickCard, RunConfig, TaskCard, TaskDetail } from "@/platform/ipc";
import {
  AGENTS_WINDOW,
  provideBrowserPages,
  provideRunConfigurationChecks,
  toolWindowService,
  useWebRunConfigs,
} from "@/workbench/contributions";
import { setView } from "../../board/view";
import { now, setNow } from "../../shared/format";
import { act, loadTask } from "../../store";
import { samplePages } from "../browserPages";
import { currentScene, type Scene, type Scenes } from "../current";
import { at, busy, member } from "../people";
import { card, decision, landed, tableForTwo } from "../table";
import { putFiles, ROOT, treeOf } from "../task-files";
import { candidate, detailOf } from "../task-parts";

const TASK = 56;
const TITLE = "Opening hours on the home page";
const PROJECT = "table-for-two";
const CAP = 150_000;
const OWN = "http://localhost:5174/";
const MAIN = "http://localhost:5173/";
const TESTS = 312;

const option = (id: string, label: string, detail: string, recommended = false): DecisionOption => ({
  id,
  label,
  detail,
  recommended,
});
const keep = option("keep", "Keep", "The whole suite runs once, then it lands in main.", true);
const changes = option("changes", "Ask for Changes", "The same Builder goes on.");
const properly = option("test", "Test It Properly", "It becomes a full task: checks, then a Tester.");
const drop = option("drop", "Drop", "Its branch and folder go. You can undo it.");

const ERROR: Fault = {
  file: "src/pages/HomePage.tsx",
  line: 11,
  text: "Cannot find name 'openingHours'.",
  code: "<OpeningHours days={openingHours} />",
};
const FAILURE: Fault = {
  file: "src/pages/home.test.tsx",
  line: 8,
  text: "counts the lines of the home page.",
  code: '  expect(screen.getAllByRole("listitem").map((line) => line.textContent)).toHaveLength(5); // the hours are lines too',
};

export type SampleAsk = "result" | "build" | "suite" | "cap";

/** The question of a quick task, as the host asks it. */
export function quickQuestion(ask: SampleAsk, of: Pick<TaskCard, "id" | "title">, letter = "A"): Decision {
  const { id: task, title } = of;
  const asked = (id: string, question: string, over: Partial<Decision>) =>
    decision(id, question, now(), { kind: "stuck", task, by: "Factory", blocks: [task], ...over });
  switch (ask) {
    case "result":
      return asked(`result-${task}-${letter}`, `${title} is ready. Keep it?`, {
        kind: "result",
        why: "One Builder built it. Nobody has tested it.",
        options: [keep, changes, properly, drop],
      });
    case "build":
      return asked(`quick-build-${task}-1`, "It does not build. Try again?", {
        options: [option("retry", "Try Again", "One more try, with the error in front of it.", true), changes, drop],
        fault: ERROR,
      });
    case "suite":
      return asked(`quick-suite-${task}-${letter}`, `1 of ${TESTS} tests fails with it in main. What now?`, {
        why: "Nothing has landed.",
        options: [
          { ...changes, detail: "The same Builder goes on, with the failure in front of it.", recommended: true },
          properly,
          drop,
        ],
        fault: FAILURE,
      });
    case "cap":
      return asked(`quick-cap-${task}-1`, "It has used about 150k tokens. Go on?", {
        why: "The Builder stopped there. What is built so far is kept.",
        options: [option("goOn", "Go On", "About 150k more, then it asks again.", true), properly, drop],
      });
  }
}

/** How a quick task stands on the board while it waits with `ask`. */
export const quickLine: Record<SampleAsk, string> = {
  result: "",
  build: "The build fails after 2 tries",
  suite: "1 test fails with it in main. Nothing landed.",
  cap: "Stopped at about 150k tokens",
};

/** Its page, with a folder of its own. */
export const quickDetail = (of: TaskCard, over: Partial<TaskDetail> = {}): TaskDetail =>
  detailOf(of, {
    candidates: of.candidate ? [candidate(of.candidate, 1, "4be19d2", "Builder-2", "10:02", 2, 31, 2)] : [],
    workspace: { state: "ready", path: treeOf(`${of.id}`), branch: `factory/task-${of.id}`, note: null, running: null },
    ...over,
  });

const used = (tokens: number, over: Partial<QuickCard> = {}): QuickCard => ({
  tokens,
  cap: CAP,
  suite: null,
  workedMs: 0,
  ...over,
});

const files = {
  "src/pages/HomePage.tsx": `import { OpeningHours } from "./OpeningHours";

export function HomePage() {
  return (
    <main>
      <h1>Table for Two</h1>
      <img src="/room.jpg" alt="The room" />
      <ul>
        <li>Book a table</li>
        <li>Menu</li>
      </ul>
      <OpeningHours days={openingHours} />
    </main>
  );
}
`,
  "src/pages/home.test.tsx": `import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { HomePage } from "./HomePage";

it("counts the lines of the home page", () => {
  render(<HomePage />);
  // A line that is added here is seen by everybody.

${FAILURE.code}
});
`,
};

/** The board of a project whose tasks are quick, with #56 as `over` has it. */
function plain(over: Partial<TaskCard>, ask: SampleAsk | null = null) {
  const f = tableForTwo();
  const hours = card(TASK, {
    title: TITLE,
    state: "building",
    size: "small",
    line: "Adding the hours under the photo",
    people: ["Builder-2"],
    sinceMs: at("10:06"),
    quick: used(38_000),
    ...(ask && { state: "needsYou", line: quickLine[ask] }),
    ...over,
  });
  const works = hours.state === "building";
  const version = 7;
  return {
    ...f,
    delegation: {
      ...f.delegation,
      autoLand: false,
      landing: { type: "merge" as const },
      steps: { checks: false, commits: false, test: false },
    },
    columns: f.columns.map((c) => ({ ...c, held: null })),
    cards: [
      card(57, { title: "Gift cards on the menu", quick: used(0) }),
      hours,
      landed(55, version, null, at("09:20"), { title: "Bigger photos on the menu", quick: used(41_000) }),
      ...f.cards.filter((c) => c.state === "done").map((c) => ({ ...c, order: c.order + 1 })),
    ],
    setAside: [],
    decisions: ask ? [quickQuestion(ask, hours, hours.candidate ?? undefined)] : [],
    members: [
      member("lead", null, { model: "Fable 5.2", effort: "high" }),
      member("builder", 1),
      member("builder", 2, works ? busy(TASK, hours.line, "10:06") : { task: hours.quick ? TASK : null }),
      member("tester", 1),
    ],
    versions: [
      {
        ...f.versions[0]!,
        number: version,
        task: 55,
        title: "Bigger photos on the menu",
        commit: "77d0c1e",
        atMs: at("09:20"),
      },
      ...f.versions.map((v) => ({ ...v, current: false })),
    ],
  };
}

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
  useWebRunConfigs.setState({ configs: [{ id: dev.id, name: dev.name, url: MAIN, running }] });

/** A start takes a moment here too. */
const soon = (run: () => void) => new Promise<void>((done) => setTimeout(() => (run(), done()), 400));

/** Stands in for the processes the sample does not have. */
function standInForRuns(): void {
  provideRunConfigurationChecks({ configurations: () => [dev], subscribe: () => () => {}, run: async () => [] });
  overrideActions([
    {
      id: "run.startInBackground",
      title: "Start Without Opening",
      hidden: true,
      run: () => soon(() => web(true)),
    },
    {
      id: "run.runConfig",
      title: "Run Configuration",
      hidden: true,
      run: async ({ arg }) => {
        const { place } = arg as { place?: string };
        const tasks = currentScene()?.tasks ?? {};
        const own = Object.values(tasks).find((d) => d.workspace.path === place);
        if (!own) return;
        const { id } = own.card;
        await soon(() => void (tasks[id] = { ...tasks[id]!, workspace: { ...own.workspace, running: OWN } }));
        await loadTask(id);
      },
    },
  ]);
}

interface Shows {
  ask?: SampleAsk;
  /** What happens once the board is there. */
  then?: () => unknown;
  /** The page alone, without the Lead's window. */
  alone?: boolean;
}

function scene(over: Partial<TaskCard>, { ask, then, alone }: Shows = {}): Scene {
  setNow(at("10:10"));
  const factory = plain(over, ask ?? null);
  const hours = factory.cards.find((c) => c.id === TASK)!;
  return {
    factory,
    dark: true,
    tasks: { [TASK]: quickDetail(hours, { decisions: factory.decisions }) },
    open: async () => {
      putFiles(files, treeOf(`${TASK}`));
      provideBrowserPages(samplePages());
      standInForRuns();
      web(false);
      setView(PROJECT, { view: "board", adding: false, doneOpen: false });
      await executeAction("factory.board.open");
      if (alone) toolWindowService().hide(AGENTS_WINDOW);
      else await executeAction("factory.lead.open");
      await then?.();
    },
  };
}

const waiting = (ask: SampleAsk, tokens: number, since: string, then?: () => unknown, letter: string | null = "A") =>
  scene(
    { quick: used(tokens, { workedMs: at("10:10") - at(since) }), sinceMs: at("10:10"), candidate: letter },
    { ask, then },
  );
/** A narrow window: its status bar says that the task is ready. */
const narrow = () =>
  scene(
    { quick: used(64_000, { workedMs: 11 * 60_000 }), sinceMs: at("10:10"), candidate: "A" },
    { ask: "result", alone: true, then: () => executeAction("factory.task.seeRunning", { task: TASK }) },
  );

const seen = () => executeAction("factory.task.seeRunning", { task: TASK });
/** Presses a button of the Lead's window or a dialog, once it is there. */
async function press(what: string): Promise<void> {
  for (let left = 60; left > 0; left--) {
    const button = document.querySelector<HTMLElement>(what);
    if (button) return button.click();
    // oxlint-disable-next-line no-await-in-loop -- one look a frame
    await new Promise((next) => requestAnimationFrame(next));
  }
}

const ready = (then?: () => unknown) => waiting("result", 64_000, "09:59", then);
const suiteFails = (then?: () => unknown) => waiting("suite", 64_000, "09:56", then);
const limit = (then?: () => unknown) => waiting("cap", 150_000, "09:38", then, null);
const keeping = (then?: () => unknown) =>
  scene(
    {
      state: "testing",
      candidate: "A",
      sinceMs: at("10:09"),
      quick: used(64_000, { suite: { done: 211, total: TESTS } }),
    },
    { then },
  );
/** Answers the question as the person does, so that its notice is the real one. */
const answered = (option: string) => async () => {
  // What changes while a project opens is not told.
  await new Promise((settled) => setTimeout(settled, 2500));
  const asked = currentScene()?.factory?.decisions.find((d) => d.task === TASK);
  if (asked) await act({ type: "decide", decision: asked.id, revision: asked.revision, option, note: null });
};
const adding = () => setView(PROJECT, { adding: true });

export const quickScenes: Scenes = {
  QuickNew: () => scene({}, { then: adding }),
  QuickNewChecks: () =>
    scene(
      {},
      {
        then: () => {
          adding();
          return press('[role="dialog"] form button[type="button"]');
        },
      },
    ),
  QuickBoard: () => scene({}),
  QuickReady: () => ready(),
  QuickBuildFails: () => waiting("build", 97_000, "09:54", undefined, null),
  QuickSuiteFails: () => suiteFails(),
  QuickLimit: () => limit(),
  QuickKeeping: () => keeping(),
  QuickTested: () =>
    scene({
      state: "testing",
      quick: null,
      line: "Writing its checks from what is built",
      people: ["Lead"],
      candidate: "A",
      checksTotal: 3,
      sinceMs: at("10:08"),
    }),
  QuickKept: () => ready(answered("keep")),
  QuickDropped: () => ready(answered("drop")),
  QuickResult: () => ready(seen),
  QuickResultChanges: () =>
    ready(async () => {
      await seen();
      await press('[data-answer="changes"]');
    }),
  QuickResultKeeping: () => keeping(seen),
  QuickResultSuiteFails: () => suiteFails(seen),
  QuickResultLimit: () => limit(seen),
  QuickResultNarrow: narrow,
};
