import { executeAction } from "@/platform/actions";
import { useProject } from "@/platform/project";
import { setNow } from "../../shared/format";
import { at, member } from "../people";
import type { useNewProject as useNewProjectType } from "../../setup/newProject";
import type { Scene, Scenes } from "../current";
import { offer, OLDER_ONLY } from "../models";
import { fromIdea, IDEA } from "../setup";
import { card, columns, landed, leadChange, message, tableForTwo } from "../table";
import { holdDecision, task50 } from "../task-others";
import { task42 } from "../task42";
import type { ExternalRef, FactoryKind, FactoryProject, Setup, Source, TaskCard, TaskDetail } from "@/platform/ipc";

const projects: FactoryProject[] = [
  { root: "/Users/dev/dev/table-for-two", title: "Table for Two", paused: false, running: 5, needsYou: 1 },
  { root: "/Users/dev/dev/coin-run", title: "Coin Run", paused: true, running: 0, needsYou: 0 },
];

const leaveProject = () => useProject.setState({ project: null });

/** Loaded on demand: the areas read the scenes, so a scene must not import them while it is built. */
const setupStore = () => import("../../setup/store");

const openReview = async () => {
  const { loadSetup } = await setupStore();
  await loadSetup();
  await executeAction("factory.setup.open");
};

const outside = (state: string, pending: string | null = null): ExternalRef => ({
  provider: "github",
  label: "GitHub",
  url: null,
  state,
  pending,
});
const issue = (id: number, title: string, state: string, over: Partial<TaskCard> = {}) =>
  card(id, { title, external: outside(state), ...over });

const parcelCards = [
  issue(1048, "Print labels in batches", "Ready"),
  issue(1051, "Search by postcode", "Backlog", { order: 1 }),
  issue(1053, "Late parcel notice", "Blocked", { order: 2, line: "Blocked by #1044." }),
  issue(1044, "Scan with the phone camera", "In progress", { state: "building", line: "Claimed today 08:20." }),
  issue(1041, "Depot opening hours", "Evidence pending", {
    state: "testing",
    line: "Merged. Waiting for the Writer's receipt.",
  }),
  issue(1039, "Signature on delivery", "In review", {
    state: "testing",
    order: 1,
    line: "Pull request open. Proof expected after the next sync.",
  }),
  issue(1046, "Keep parcel photos for 30 days", "Backlog", {
    state: "needsYou",
    line: "Waits for an owner's approval on GitHub.",
  }),
  landed(1036, 2, 0, at("15:00", -1), {
    title: "Return a parcel",
    costUsd: null,
    external: outside("Done"),
    line: "Receipt recorded yesterday.",
  }),
  landed(1032, 1, 0, at("15:00", -3), {
    title: "Driver sign-in",
    costUsd: null,
    order: 1,
    external: outside("Done"),
    line: "Receipt recorded 19 Dec.",
  }),
];

const noted = (text: string, task: number | null = null) => ({ text, task, message: null, atMs: at("10:10") });

const connected = (id: string, title: string, detail: string, over: Partial<Source> = {}): Source => ({
  id,
  title,
  detail,
  state: "done",
  read: 0,
  total: null,
  lastMs: at("10:00"),
  changes: [],
  ...over,
});

/** #42 on a server without a phone-size browser: two checks have no place to run. */
function withoutBrowser(): TaskDetail {
  const detail = task42("10:08");
  return {
    ...detail,
    checks: detail.checks.map((c, i) => ({
      ...c,
      proof: [],
      state: i === 1 || i === 5 ? "noRunner" : "passed",
      note:
        i === 1 || i === 5
          ? "Needs a phone-size browser. atlas does not have one. `npx playwright install chromium` adds it."
          : null,
    })),
    card: {
      ...detail.card,
      checksPassed: 4,
      checksFailed: 0,
      hold: { reason: "missingRunner", text: "Checks 2 and 6 need a phone-size browser", sinceMs: at("10:04") },
    },
  };
}

const kind = (id: string, title: string): FactoryKind => ({
  id,
  title,
  surface: "browser",
  surfaceTitle: "Browser",
  productWord: "In the app",
  testerWord: "Tester",
  stages: [],
  prover: "visit",
  runners: ["browser"],
  pins: true,
});

/** New Factory Project from the Welcome window, at one moment of it. */
function creating(at: Partial<ReturnType<typeof useNewProjectType.getState>>, light = false): Scene {
  return {
    factory: null,
    projects,
    setup: null,
    light,
    dark: !light,
    answers: { kinds: async () => [kind("web", "Web app"), kind("game", "Game"), kind("service", "Service")] },
    open: async () => {
      leaveProject();
      const { useNewProject } = await import("../../setup/newProject");
      useNewProject.setState({
        ...useNewProject.getInitialState(),
        open: true,
        location: "/Users/noor/projects",
        ...at,
      });
    },
  };
}

const PLATFORMER = { idea: "A simple platformer: a fox that jumps over ditches and collects coins.", kind: "game" };
const made = {
  location: "/Users/noor/projects",
  name: "platformer-game",
  typed: false,
  target: null,
  root: "/Users/noor/projects/platformer-game",
};
const failed = {
  ...PLATFORMER,
  made,
  name: made.name,
  failed: "repository" as const,
  problem: {
    text: "The folder platformer-game is made, but Git is not installed. Install Git, then try again.",
    field: null,
  },
};
const taken = {
  ...PLATFORMER,
  name: "fox",
  problem: { text: "fox is already there and not empty. Choose another name.", field: "name" as const },
};
const deep = { ...PLATFORMER, location: "/Users/noor/Library/Mobile Documents/Documents/2026/experiments/small games" };

/** The Lead got the newest its account has; the person chose a model for the Builder that is not there. */
function withOlderModels(): Setup {
  const setup = fromIdea();
  const team = setup.team.map((r) => ({
    ...r,
    model: r.role === "builder" ? "claude-opus-5-6" : r.role === "lead" ? "claude-opus-5-5" : "claude-sonnet-5-5",
  }));
  const modelPicks: Setup["modelPicks"] = [
    { role: "lead", wanted: "claude-opus-5-6", model: "claude-opus-5-5", why: "family" },
    { role: "tester", wanted: "claude-sonnet-5-6", model: "claude-sonnet-5-5", why: "family" },
  ];
  return { ...setup, team, modelPicks };
}

export const setupScenes: Scenes = {
  NewProjectEmpty: () => creating({}),
  NewProjectEmptyLight: () => creating({}, true),
  NewProjectFilled: () => creating(PLATFORMER),
  NewProjectFilledLight: () => creating(PLATFORMER, true),
  NewProjectLongPath: () => creating(deep),
  NewProjectTaken: () => creating(taken),
  NewProjectWorking: () => creating({ ...PLATFORMER, made, name: made.name, busy: "repository" }),
  NewProjectWorkingLight: () => creating({ ...PLATFORMER, made, name: made.name, busy: "repository" }, true),
  NewProjectFailed: () => creating(failed),
  NewProjectFailedLight: () => creating(failed, true),
  Welcome: () => ({ factory: null, projects, open: leaveProject }),
  NewFactory: () => ({
    factory: null,
    projects,
    setup: fromIdea(),
    open: async () => {
      leaveProject();
      const { loadSetup } = await setupStore();
      await loadSetup();
      const { useNewProject } = await import("../../setup/newProject");
      useNewProject.setState({ open: true, idea: IDEA });
    },
  }),
  Activation: () => ({
    factory: null,
    setup: fromIdea(),
    open: async () => {
      await openReview();
      const { useSetup } = await setupStore();
      useSetup.setState((s) => ({ before: s.before && { ...s.before, limits: { ...s.before.limits, spendUsd: 40 } } }));
    },
  }),
  ActivationModels: () => ({
    factory: null,
    setup: withOlderModels(),
    models: [offer(OLDER_ONLY)],
    open: openReview,
  }),
  QuipuLinked: () => ({
    factory: tableForTwo({
      projectId: "parcel-desk",
      versions: [],
      title: "Parcel Desk",
      external: "inspect",
      stages: [],
      cards: parcelCards,
      columns: columns({}),
      flow: { state: "idle", doneToday: 0, sentBack: 0, typicalMs: null, stuck: [] },
      members: [member("lead", null)],
      decisions: [],
      setAside: [],
      leadTalk: [],
      briefing: {
        atMs: at("10:10"),
        sinceMs: at("10:10"),
        now: [noted("The Issues are placed on the board. Nobody of this factory works here while Quipu is in charge.")],
        since: [],
        next: [],
        watch: [
          noted("#1041 is merged, but the Writer has not sent its receipt. It moves to Done when that arrives.", 1041),
          noted("The proof of #1039 has not arrived. It is missing, not passed.", 1039),
        ],
        needsYou: [noted("#1046 waits for an owner's approval on GitHub", 1046)],
      },
      sources: [
        connected("quipu", "GitHub", "parcel-desk, read only. Quipu manages this project.", { lastMs: at("10:10") }),
      ],
    }),
    open: async () => {
      await executeAction("factory.board.open");
      await executeAction("factory.lead.open");
    },
  }),
  Sources: () => {
    setNow(at("10:10"));
    const base = tableForTwo();
    return {
      factory: tableForTwo({
        cards: base.cards.map((c) =>
          c.id === 47
            ? {
                ...c,
                external: { provider: "GitHub", label: "#29", url: null, state: "closed", pending: null },
              }
            : c,
        ),
        plan: {
          ...base.plan,
          changes: [
            leadChange(
              "kept-47",
              at("10:07"),
              "Kept #47 in Planned",
              "The issue was closed in a tidy-up, and nothing on main sends an email yet.",
              { task: 47 },
            ),
          ],
        },
        sources: [
          connected("github", "GitHub", "31 issues of this repository, read only", {
            changes: [{ text: "GitHub #29 went from open to closed", task: 47, message: null, atMs: at("09:48") }],
          }),
          connected("jira", "Jira", "Not signed in, so it is skipped", { state: "notSignedIn", lastMs: null }),
          connected("azure", "Azure DevOps", "Not signed in, so it is skipped", {
            state: "notSignedIn",
            lastMs: null,
          }),
        ],
      }),
      open: async () => {
        await executeAction("factory.board.open");
        await executeAction("factory.lead.open");
        await executeAction("file.settings", "factory.sources");
      },
    };
  },
  MissingRunner: () => {
    setNow(at("10:08"));
    const detail = withoutBrowser();
    const base = tableForTwo();
    return {
      factory: tableForTwo({ cards: base.cards.map((c) => (c.id === 42 ? detail.card : c)) }),
      tasks: { 42: detail },
      open: async () => {
        await executeAction("factory.task.open", { task: 42 });
        await executeAction("factory.setup.runner", { task: 42 });
      },
    };
  },
  Cli: () => {
    setNow(at("10:40"));
    const answered = {
      ...holdDecision,
      state: "answered" as const,
      answer: "allow",
      answeredMs: at("10:40"),
      revision: 4,
    };
    const base = tableForTwo();
    return {
      factory: tableForTwo({
        decisions: [],
        cards: base.cards.map((c) =>
          c.id === 50 ? { ...c, state: "planned", next: true, line: "Allowed by you from the command line." } : c,
        ),
        leadTalk: [
          message(
            "cli1",
            "You",
            at("10:40"),
            "Allowed #50 from the command line on atlas: `factory decision approve d-17 --revision 4`",
          ),
          message(
            "cli2",
            "Lead",
            at("10:40"),
            "Recorded once, for #50 only. The first try named revision 3, which was older, so nothing was decided by it. #50 starts when a Builder is free.",
          ),
        ],
      }),
      tasks: { 50: task50({ decisions: [answered] }) },
      open: async () => {
        await executeAction("factory.board.open");
        await executeAction("factory.lead.open");
        await executeAction("terminal.new");
      },
    };
  },
};
