/**
 * The Committer: `/?factory=CommitTask` and the others with the commits of a hand-over, what it left out and what
 * it asks, its row and rules under Factory, and the Commit window with the person's own changes.
 */
import { loadDiffOptions, saveDiffOptions, type DiffMode } from "@/features/vcs/diffOptions";
import { executeAction } from "@/platform/actions";
import type { FactorySnapshot, Message, OverviewLine, TaskCard, TaskDetail } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { workflowSettings } from "@/platform/workflowSettings";
import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";
import { useToolWindowLayout } from "@/workbench/toolwindows/store";
import { showWait } from "../../board/waits";
import { setNow } from "../../shared/format";
import { loadTask } from "../../store";
import { openTaskSubView } from "../../task/taskViews";
import { orderPatches } from "../changes";
import { currentScene, type Scene, type Scenes } from "../current";
import { factoryAnswers, ordersFactory } from "../factory";
import { leftOut, sevenDays } from "../health";
import { besideLead } from "../lead";
import { at, busy, member, tester1 } from "../people";
import { serveOwnChanges, TICKED } from "../ownCommit";
import { drawn } from "../press";
import { rules } from "../rules";
import { askedAbout, serveSheet, SHEET_FILES, sheetOf, sheetTexts, type SheetCase } from "../sheet";
import { boardWith, jiraAnswers, lateAt, lateTexts, lateTicketAt, otherTickets, TASK, TIMES } from "../story";
import { leadTalk } from "../talk";
import { ROOT } from "../task-files";
import { say } from "../task-parts";
import { alreadyTold } from "../told";
import { at52, page } from "./taskPage";

const NOW = "14:34";
/** Suggestions that wait in Health, one of them about what is left out again and again. */
const IN_HEALTH = 4;

const CARDS: Record<SheetCase, Partial<TaskCard>> = {
  left: { state: "testing", line: "2 commits. The checks run", people: ["Tester-1"], sinceMs: at(NOW) },
  clean: { state: "testing", line: "2 commits. The checks run", people: ["Tester-1"], sinceMs: at(NOW) },
  ask: { state: "testing", line: "2 commits. The checks run", people: ["Tester-1"], sinceMs: at(NOW) },
  work: { state: "building", line: "Sorting 8 files", people: ["Committer"] },
  secret: {
    state: "needsYou",
    waitsIn: "building",
    line: "A test holds a key",
    people: ["Committer"],
    sinceMs: at(NOW),
  },
};

const ASKS: Partial<Record<SheetCase, OverviewLine>> = {
  ask: { mark: "you", text: "One changed file could go either way. The work goes on without it." },
  secret: { mark: "you", text: "A test holds a key. It waits for you before it goes into a commit." },
};

/** What the Committer says of what it left out; without that there is nothing to say. */
const LEFT_OUT: Message = {
  ...say(
    "late:sorted",
    "Committer",
    "14:33",
    "Left out 5 files, among them a key in `.env.test` and your edit in `Shop.cs`. None of them is needed here.",
  ),
  task: TASK,
};

/** #52 when its first try was handed over and its files are sorted. */
function handedOver(of: SheetCase): TaskDetail {
  const before = lateAt("building");
  const after = lateAt("failed");
  const asked = askedAbout(of);
  const isTested = CARDS[of].state === "testing";
  const passed = after.overview!.lines[0]!;
  const ask = ASKS[of];
  const sheet = sheetOf(of);
  // What is still sorted was all handed over, also what will be left out.
  const all = sheet.sorting.length > 0 && {
    files: sheet.sorting.length,
    added: sheet.sorting.reduce((n, f) => n + f.added, 0),
    removed: sheet.sorting.reduce((n, f) => n + f.removed, 0),
  };
  return {
    ...before,
    card: { ...before.card, candidate: "A", ...CARDS[of], revision: before.card.revision + 1 },
    messages: [
      ...before.messages,
      ...after.messages.filter((m) => m.id === "late:built"),
      ...(of === "left" ? [LEFT_OUT] : []),
    ],
    moves: [...(before.moves ?? []), ...(isTested ? [{ state: "testing" as const, atMs: at(NOW) }] : [])],
    candidates: after.candidates.map((c) => ({ ...c, ...all, state: "testing" as const, note: null })),
    decisions: asked ? [asked] : [],
    overview: {
      ...before.overview!,
      lines: [passed, ...(ask ? [ask] : [])],
      atMs: at(NOW),
    },
    sheet,
  };
}

const committer = (of: SheetCase) =>
  member("committer", null, of === "work" ? busy(TASK, "Sorting 8 files", "14:31") : {});

const show = (mode: DiffMode) => saveDiffOptions({ ...loadDiffOptions(), mode, collapse: true, alignChanges: true });

interface Shown {
  light?: boolean;
  /** The Changes view instead of the overview, on this file or on the first of the list. */
  changes?: { mode: DiffMode; path?: string };
}

/** The page of #52 with its sheet. */
function sorted(of: SheetCase, { light = false, changes }: Shown = {}): Scene {
  const detail = handedOver(of);
  const scene = page({
    time: NOW,
    detail,
    ...(detail.card.state === "testing" && { member: at52(tester1, NOW) }),
    tickets: { "CRT-733": lateTicketAt("building"), ...otherTickets() },
  });
  const factory = scene.factory!;
  return {
    ...scene,
    factory: { ...factory, members: [...factory.members, committer(of)], healthWaiting: IN_HEALTH },
    texts: { ...orderPatches, ...lateTexts, ...sheetTexts },
    answers: jiraAnswers,
    dark: !light,
    light,
    open: async () => {
      serveSheet();
      show(changes?.mode ?? "split");
      await scene.open!();
      if (changes) await openTaskSubView(TASK, "changes", changes.path ? { path: changes.path } : undefined);
      toolWindowService().show(AGENTS_WINDOW, false);
    },
  };
}

/** The board, where the question about one file waits without holding anything up. */
function asking(): Scene {
  const detail = handedOver("ask");
  const board = boardWith(detail, { healthWaiting: IN_HEALTH });
  const last = Math.max(...board.cards.map((c) => c.order));
  // It came to Testing last.
  const factory: FactorySnapshot = {
    ...board,
    members: [...board.members.filter((m) => m.role !== "committer"), committer("ask")],
    cards: board.cards.map((c) => (c.id === TASK ? { ...c, order: last + 1 } : c)),
  };
  return {
    factory,
    tasks: { [TASK]: detail },
    tickets: { "CRT-733": lateTicketAt("building"), ...otherTickets() },
    texts: { ...orderPatches, ...lateTexts, ...sheetTexts },
    answers: jiraAnswers,
    dark: true,
    open: async () => {
      setNow(at(NOW));
      serveSheet();
      await executeAction("factory.board.open");
      // What was written on it waits beside the question.
      await loadTask(TASK);
      showWait(factory.projectId, detail.decisions[0]!.id);
      toolWindowService().show(AGENTS_WINDOW, false);
    },
  };
}

/** Factory › Team, with the Committer among the members. */
function inTeam(edit: boolean): Scene {
  const time = "15:12";
  setNow(at(time));
  const health = sevenDays({ rules: rules(), suggestions: [leftOut, ...sevenDays().suggestions] });
  return {
    factory: ordersFactory(health),
    health,
    answers: factoryAnswers,
    dark: true,
    open: async () => {
      setNow(at(time));
      useToolWindowLayout.setState((s) => ({ sizes: { ...s.sizes, right: 380 } }));
      await executeAction("factory.board.open");
      await executeAction("factory.health.open");
      toolWindowService().show(AGENTS_WINDOW, false);
      const { openSection, useSection } = await import("../../manage/state");
      await openSection("team");
      if (edit) useSection.setState({ editing: "team" });
    },
  };
}

/** The Commit window with what the person changed in the project; `plan`: sorted into commits. */
function own(plan: boolean): Scene {
  const detail = lateAt("review");
  const factory = boardWith(detail);
  return {
    factory,
    tasks: { [TASK]: detail },
    tickets: { "CRT-733": lateTicketAt("review"), ...otherTickets() },
    dark: !plan,
    light: plan,
    open: async () => {
      setNow(at(TIMES.review));
      alreadyTold(currentScene()?.factory ?? factory);
      serveOwnChanges();
      withoutChecks();
      show("split");
      const [{ refreshNow, useVcs }, { useCommit }, { includeOnly, showLocalChanges }, diffs, sorting] =
        await Promise.all([
          import("@/features/vcs/store"),
          import("@/features/vcs/commitStore"),
          import("@/features/vcs/commitUi"),
          import("@/features/vcs/diffInput"),
          import("@/features/vcs/sortCommitStore"),
        ]);
      await fillGit();
      await refreshNow();
      const { status } = useVcs.getState();
      useCommit.setState({ checks: includeOnly(status, TICKED) });
      await executeAction("factory.board.open");
      toolWindowService().hide(AGENTS_WINDOW);
      showLocalChanges("changes", false);
      if (!plan) {
        const files = status.map((f) => diffs.workingDiffData(f.path, undefined, null, f));
        await diffs.openVcsDiff(diffs.withChain(files, 0), { preview: true, focus: false });
        return;
      }
      sorting.sortChanges();
      const first = await drawn(() => {
        const { step, selected } = sorting.useSorting.getState();
        return step === "plan" ? selected : null;
      });
      if (first) await sorting.showFile(first);
    },
  };
}

/** Analyze code and Check TODO are off in the commit options: the plan names those that are on and do not run there. */
function withoutChecks() {
  const settings = workflowSettings();
  const commit = { ...settings.vcs.commit, analyzeCode: false, checkTodo: false };
  // The settings are read as they come from the file, whatever their type.
  useProject.setState((s) => ({ settings: { ...s.settings, vcs: { ...settings.vcs, commit } } as never }));
}

/** The window's Git is that of the project's folder. */
async function fillGit() {
  const { useVcs } = await import("@/features/vcs/store");
  useVcs.setState({
    available: true,
    root: ROOT,
    roots: [ROOT],
    repo: ROOT,
    branchRoot: ROOT,
    branch: { head: "main", headCommit: null, upstream: null, ahead: 0, behind: 0, operation: null },
  });
}

const scenes: Scenes = {
  CommitTask: () => sorted("left"),
  CommitLeft: () => sorted("left", { changes: { mode: "split", path: SHEET_FILES.mapper } }),
  CommitLeftLight: () => sorted("left", { light: true, changes: { mode: "split", path: SHEET_FILES.env } }),
  CommitWork: () => sorted("work"),
  CommitClean: () => sorted("clean", { light: true }),
  CommitAsk: asking,
  CommitSecret: () => sorted("secret", { changes: { mode: "unified" } }),
  CommitOwn: () => own(false),
  CommitOwnPlan: () => own(true),
};

const talk = () => leadTalk(IN_HEALTH);

export const commitScenes: Scenes = {
  ...besideLead(scenes, Object.keys(scenes), Object.fromEntries(Object.keys(scenes).map((name) => [name, talk]))),
  // They have the whole factory of the project, talk included.
  CommitTeam: () => inTeam(false),
  CommitRules: () => inTeam(true),
};
