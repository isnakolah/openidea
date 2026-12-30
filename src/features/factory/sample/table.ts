/** The two sample factories: Table for Two (a web app on a server) and Coin Run (a game on this computer). */
import type {
  Briefing,
  ColumnState,
  Decision,
  FactoryBranches,
  FactoryKind,
  FactorySnapshot,
  LeadChange,
  Message,
  Meter,
  Stage,
  TaskCard,
  TaskState,
} from "@/platform/ipc";
import { at, busy, lead, member, team } from "./people";

export const webKind: FactoryKind = {
  id: "web",
  title: "Web app",
  surface: "browser",
  surfaceTitle: "Browser",
  productWord: "In the app",
  testerWord: "Tester",
  stages: ["Idea", "Plan", "Prototype", "First journey", "Build", "Trial", "Polish", "Release", "Live"],
  prover: "visit",
  pins: true,
  runners: ["browser"],
};

const serviceKind: FactoryKind = {
  id: "service",
  title: "Service",
  surface: "http",
  surfaceTitle: "HTTP",
  productWord: "In the service",
  testerWord: "Tester",
  stages: ["Idea", "Plan", "Contract", "First endpoint", "Build", "Trial", "Hardening", "Release", "Live"],
  prover: "flow",
  pins: false,
  runners: ["http"],
};

const libraryKind: FactoryKind = {
  id: "library",
  title: "Library or command line tool",
  surface: "terminal",
  surfaceTitle: "Terminal",
  productWord: "In the package",
  testerWord: "Tester",
  stages: ["Idea", "Plan", "Interface", "First use", "Build", "Trial", "Documentation", "Release", "Live"],
  prover: "tests",
  pins: false,
  runners: ["tests"],
};

export const gameKind: FactoryKind = {
  id: "game",
  title: "Game",
  surface: "game",
  surfaceTitle: "Game",
  productWord: "In the game",
  testerWord: "Playtester",
  stages: ["Idea", "Plan", "Prototype", "First playable", "Production", "Playtest", "Polish", "Release", "Live"],
  prover: "play",
  pins: true,
  runners: ["godot"],
};

/** In the order the host has them. */
export const KINDS: readonly FactoryKind[] = [webKind, serviceKind, libraryKind, gameKind];

export const BRANCHES: FactoryBranches = {
  main: "main",
  here: "next",
  others: ["release/2.4", "try/phone-orders"],
  untouched: [50],
  underWay: [43, 44],
};

export const stages = (kind: FactoryKind, current: number): Stage[] =>
  kind.stages.map((title, i) => ({
    id: title.toLowerCase().replace(/ /g, "-"),
    title,
    state: i < current ? "done" : i === current ? "now" : "later",
  }));

const TITLES: Record<number, Partial<TaskCard>> = {
  38: { title: "Home page", size: "small", people: ["Builder-1", "Tester-1"] },
  40: { title: "Menu page", people: ["Builder-1", "Tester-2"] },
  41: { title: "Booking form", people: ["Builder-2", "Tester-1"] },
  42: { title: "Finish mobile checkout", priority: "high", checksTotal: 6 },
  43: { title: "Table plan drag", size: "large", checksTotal: 5 },
  44: { title: "Payment recovery copy", priority: "high", checksTotal: 3 },
  45: { title: "Menu photos load fast", size: "small", checksTotal: 3 },
  46: { title: "Phone layout polish", size: "small", priority: "low", checksTotal: 2 },
  47: { title: "Email confirmation", checksTotal: 4 },
  48: { title: "Regression test: Pay stays visible with the keyboard open", size: "small" },
  50: { title: "Authorise the card when the table is held", priority: "high", checksTotal: 4 },
  51: { title: "Single-page checkout", size: "large" },
  52: { title: "Staff view of the day", size: "large", checksTotal: 5 },
  53: { title: "Opening hours editor", size: "small", priority: "low", checksTotal: 3 },
};

/** A card of Table for Two by its number, Planned unless `over` says otherwise. */
export function card(id: number, over: Partial<TaskCard> = {}): TaskCard {
  return {
    id,
    title: `Task ${id}`,
    line: "",
    state: "planned",
    size: "medium",
    priority: "normal",
    order: 0,
    next: false,
    people: [],
    checksTotal: 0,
    checksPassed: 0,
    checksFailed: 0,
    candidate: null,
    returns: 0,
    sinceMs: at("08:00"),
    costUsd: null,
    version: null,
    hold: null,
    after: [],
    model: null,
    fresh: false,
    external: null,
    revision: 1,
    waitsIn: over.state === "needsYou" ? "building" : null,
    ...TITLES[id],
    ...over,
  };
}

/** A landed card. */
export const landed = (
  id: number,
  version: number | null,
  usd: number | null,
  whenMs: number,
  over: Partial<TaskCard> = {},
) => card(id, { state: "done", version, costUsd: usd, sinceMs: whenMs, ...over });

export const columns = (
  limits: Partial<Record<TaskState, number>>,
  held: Partial<Record<TaskState, string>> = {},
): ColumnState[] =>
  (["planned", "building", "testing", "needsYou", "done"] as const).map((state) => ({
    state,
    limit: limits[state] ?? null,
    held: held[state] ?? null,
  }));

export const meter = (used: number, limit: number | null, over: Partial<Meter> = {}): Meter => ({
  used,
  reserved: 0,
  peak: used,
  limit,
  enforced: true,
  estimate: false,
  ...over,
});

export const message = (
  id: string,
  author: string,
  time: number,
  text: string,
  over: Partial<Message> = {},
): Message => ({
  id,
  task: null,
  kind: "text",
  author,
  text,
  atMs: time,
  editedMs: null,
  earlier: [],
  replyTo: null,
  round: null,
  candidate: null,
  deliveries: [],
  proof: [],
  grant: null,
  decision: null,
  change: null,
  links: [],
  pin: null,
  trail: null,
  ...over,
});

/** An update of the Lead that a newer one replaced. */
const earlier = (time: string, text: string, task: number): Briefing => ({
  atMs: at(time),
  sinceMs: at(time),
  now: [{ text, task, message: null, atMs: null }],
  since: [],
  next: [],
  watch: [],
  needsYou: [],
});

export const leadChange = (
  id: string,
  time: number,
  what: string,
  why: string,
  over: Partial<LeadChange> = {},
): LeadChange => ({
  id,
  task: null,
  what,
  why,
  wouldAsk: null,
  before: null,
  after: null,
  atMs: time,
  undoable: true,
  undone: false,
  ...over,
});

export const decision = (id: string, question: string, askedMs: number, over: Partial<Decision> = {}): Decision => ({
  id,
  kind: "protected",
  task: null,
  question,
  recommendation: null,
  why: null,
  impact: [],
  options: [],
  proof: [],
  diff: null,
  blocks: [],
  by: "Lead",
  askedMs,
  state: "waiting",
  answer: null,
  answeredMs: null,
  revision: 1,
  ...over,
});

/** The question of #50, as asked at 09:58. */
export const paymentRule = decision("d50", "Allow the change to the payment rule?", at("09:58"), {
  task: 50,
  recommendation: "Allow it for #50 only.",
  why: "This changes a payment rule, so it is yours to decide.",
  impact: ["Changes hold.ts: 8 lines added, 7 removed. Proposed, not applied."],
  options: [
    { id: "allow", label: "Allow for #50 Only", detail: "It starts as soon as there is room.", recommended: true },
    { id: "changes", label: "Ask for Changes", detail: null, recommended: false },
    { id: "decline", label: "Decline", detail: "The rule stays as it is.", recommended: false },
  ],
  blocks: [50],
  diff: [
    "--- a/src/booking/hold.ts",
    "+++ b/src/booking/hold.ts",
    "@@ -12,7 +12,8 @@",
    ...Array.from({ length: 7 }, (_, i) => `-  before ${i + 1}`),
    ...Array.from({ length: 8 }, (_, i) => `+  after ${i + 1}`),
  ].join("\n"),
});

/** The terms of a project whose work goes out by pull request; Table for Two merges its own. */
export const byPullRequest = ({ delegation }: FactorySnapshot): FactorySnapshot["delegation"] => ({
  ...delegation,
  autoLand: false,
  landing: { type: "pullRequest", target: null },
});

/** Table for Two on 22 December 2026, 10:10. */
export function tableForTwo(over: Partial<FactorySnapshot> = {}): FactorySnapshot {
  return {
    projectId: "table-for-two",
    title: "Table for Two",
    revision: 118,
    kind: webKind,
    kindFrom: { type: "file", path: "package.json" },
    host: {
      kind: "server",
      name: "atlas",
      connected: true,
      asOfMs: at("10:10"),
      enforcesLimits: true,
      note: null,
      uncontained: null,
      machine: { cores: 16, memoryGb: 64, diskGb: 960 },
    },
    lessons: [],
    external: "none",
    paused: false,
    pausedReason: null,
    stages: stages(webKind, 4),
    flow: { state: "flowing", doneToday: 1, sentBack: 1, typicalMs: 90 * 60_000, stuck: [] },
    columns: columns(
      { building: 3, testing: 2, needsYou: 3 },
      { building: "The next one waits for memory: 11 of 16 GB is in use." },
    ),
    cards: [
      card(47, { order: 0, next: true, line: "Starts as soon as there is room." }),
      card(52, { order: 1, line: "After #47. Needs the booking list from #41.", after: [47, 41] }),
      card(53, { order: 2, line: "Later, before polish." }),
      card(44, {
        state: "building",
        checksTotal: 0,
        line: "Rewording the declined-card message.",
        people: ["Builder-2"],
        sinceMs: at("09:32"),
      }),
      card(43, {
        state: "building",
        order: 1,
        checksTotal: 0,
        line: "Dragging a table onto the floor plan.",
        people: ["Builder-3"],
        sinceMs: at("08:58"),
      }),
      card(46, {
        state: "building",
        order: 2,
        checksTotal: 0,
        line: "Small fixes while #42 is being tested.",
        people: ["Builder-1"],
        sinceMs: at("10:01"),
      }),
      card(42, {
        state: "testing",
        line: "Candidate A. One check failed, one still running.",
        people: ["Tester-1"],
        checksPassed: 4,
        checksFailed: 1,
        candidate: "A",
        sinceMs: at("09:59"),
      }),
      card(45, {
        state: "testing",
        order: 1,
        line: "Measuring the menu page on a slow connection.",
        people: ["Tester-2"],
        checksPassed: 1,
        candidate: "A",
        sinceMs: at("09:57"),
      }),
      card(50, {
        state: "needsYou",
        checksTotal: 0,
        line: "Changes a payment rule. The Lead cannot approve that.",
        people: ["Lead"],
        sinceMs: at("09:58"),
      }),
      landed(41, 6, 3.2, at("08:52")),
      landed(40, 5, 4.05, at("16:20", -1), { order: 1 }),
      landed(38, 4, 2.1, at("15:05", -2), { order: 2 }),
      landed(37, 3, 1.4, at("11:30", -2), {
        title: "Site header and footer",
        order: 3,
        size: "small",
        people: ["Builder-1", "Tester-1"],
      }),
      landed(36, 2, 2.6, at("17:10", -3), {
        title: "Table and booking records",
        order: 4,
        people: ["Builder-2", "Tester-2"],
      }),
      landed(35, 1, 1.1, at("10:40", -3), {
        title: "Project set up",
        order: 5,
        size: "small",
        people: ["Builder-1", "Tester-1"],
      }),
    ],
    setAside: [
      card(49, {
        title: "Loyalty points",
        line: "Set aside by you on 20 Dec. Not needed for the first release.",
        hold: { reason: "setAside", text: "Not needed for the first release", sinceMs: at("12:00", -2) },
      }),
    ],
    members: team,
    decisions: [paymentRule],
    earlierBriefings: [
      earlier("08:40", "#41 is in testing, #43 has just started.", 41),
      earlier("08:10", "#40 is done. #41 went to Tester 1.", 40),
    ],
    briefing: {
      atMs: at("10:10"),
      sinceMs: at("08:40"),
      now: [
        { text: "3 building, 2 in testing. #42 failed one check on candidate A.", task: 42, message: null, atMs: null },
      ],
      since: [
        {
          text: "Since you left at 08:40: #41 Booking form is done. 2 requests between teammates, both answered.",
          task: 41,
          message: null,
          atMs: null,
        },
      ],
      next: [
        {
          text: "#47 Email confirmation starts when a Builder is free, in about 20 minutes.",
          task: 47,
          message: null,
          atMs: null,
        },
      ],
      watch: [{ text: "Memory is at 11 of 16 GB, so the next one is held.", task: null, message: null, atMs: null }],
      needsYou: [
        { text: "#50 would change a payment rule. That is yours to decide.", task: 50, message: null, atMs: null },
      ],
    },
    recap: null,
    delegation: {
      goal: "A guest can book a table and pay the deposit on a phone, without help.",
      mayChange: ["src/**", "tests/**"],
      byRequest: ["src/layout/**"],
      protected: ["src/payments/rules/**"],
      alwaysAsk: ["Payment rules", "Publishing", "Secrets", "Permanent deletion", "Messages to outside people"],
      autoLand: true,
      branch: "main",
      leadMayAddTasks: true,
      leadMayAddSpecialists: true,
    },
    team: [
      {
        role: "lead",
        count: 1,
        provider: "claude",
        model: "Fable 5.2",
        effort: "high",
        fallback: ["Opus 5.6"],
        when: "Always on",
        responsibility: lead.responsibility,
        tools: [],
      },
      {
        role: "builder",
        count: 3,
        provider: "claude",
        model: "Sonnet 5.6",
        effort: "medium",
        fallback: ["Opus 5.6"],
        when: "When there is work",
        responsibility: team[1]!.responsibility,
        tools: [],
      },
      {
        role: "tester",
        count: 2,
        provider: "claude",
        model: "Haiku 5.5",
        effort: "medium",
        fallback: ["Sonnet 5.6"],
        when: "When there is work",
        responsibility: team[4]!.responsibility,
        tools: [],
      },
    ],
    limits: { spendUsd: 60, cpuCores: 8, memoryGb: 16, diskGb: 40, builders: 3, testers: 2, reviewMs: at("09:00", 17) },
    usage: {
      spendUsd: meter(21, 60),
      cpuCores: meter(5, 8),
      memoryGb: meter(11, 16),
      diskGb: meter(18, 40),
      record: [],
      byTask: [],
      days: [],
      suggestion: null,
    },
    versions: [
      {
        number: 6,
        task: 41,
        title: "Booking form",
        commit: "8c1f0aa",
        atMs: at("08:52"),
        current: true,
        playable: true,
        restores: null,
        neededBy: [],
      },
      {
        number: 5,
        task: 40,
        title: "Menu page",
        commit: "51d2be3",
        atMs: at("16:20", -1),
        current: false,
        playable: true,
        restores: null,
        neededBy: [],
      },
      {
        number: 4,
        task: 38,
        title: "Home page",
        commit: "e07a9c4",
        atMs: at("15:05", -2),
        current: false,
        playable: true,
        restores: null,
        neededBy: [5],
      },
      {
        number: 3,
        task: 37,
        title: "Site header and footer",
        commit: "b7710de",
        atMs: at("11:30", -2),
        current: false,
        playable: true,
        restores: null,
        neededBy: [4, 5],
      },
      {
        number: 2,
        task: 36,
        title: "Table and booking records",
        commit: "4f0c6a9",
        atMs: at("17:10", -3),
        current: false,
        playable: true,
        restores: null,
        neededBy: [6],
      },
      {
        number: 1,
        task: 35,
        title: "Project set up",
        commit: "19aa3e0",
        atMs: at("10:40", -3),
        current: false,
        playable: true,
        restores: null,
        neededBy: [2],
      },
    ],
    plan: {
      revision: 1,
      outcome: "Usable mobile checkout",
      summary:
        "A guest can book a table and pay the deposit on a phone, without help. Review with you on Friday 8 January.",
      firstWorking: "Book a table and see the confirmation.",
      riskiest: "Paying the deposit on a small screen.",
      inScope: ["Booking", "Deposit", "Confirmation"],
      later: ["Moving tables", "Loyalty points"],
      outOfScope: ["Orders at the table"],
      defects: [],
      text: "",
      changes: [],
      approvedMs: at("09:00", -5),
      met: null,
    },
    resumed: null,
    leadTalk: [
      message(
        "lt1",
        "Lead",
        at("10:02"),
        "Morning. Checkout is nearly done. On a small phone the footer sat on top of the Pay button, so I'm moving it up.\n\nThe table plan, the card messages, the menu photos and the phone layout are all moving too. After that I'll start on the confirmation email.",
        { kind: "told", design: { spot: "pay-place/checkout-b/usual", shelf: "next" } },
      ),
      message("lt2", "You", at("10:09"), "Is anything waiting for me?"),
      message(
        "lt3",
        "Lead",
        at("10:10"),
        "One thing, and it's about money: whether I should check the card earlier. Take your time, everything else goes on.",
        { kind: "told", replyTo: "lt2" },
      ),
    ],
    sources: [],
    grants: [],
    unassigned: [],
    ...over,
  };
}

const COIN: Record<number, Partial<TaskCard>> = {
  5: { title: "Player movement", size: "small", people: ["Builder-1", "Tester-1"] },
  7: { title: "Score 10 per coin", size: "small", priority: "high", checksTotal: 3 },
  8: { title: "Double jump", checksTotal: 4 },
  9: { title: "Moving platform", checksTotal: 3 },
  10: { title: "Sound on coin", size: "small", checksTotal: 2 },
  11: { title: "Second level", size: "large", priority: "low", checksTotal: 5 },
};

/** A card of Coin Run by its number. */
export const coinCard = (id: number, over: Partial<TaskCard> = {}) => card(id, { ...COIN[id], ...over });

/** Coin Run on 22 December 2026, 14:17. */
export function coinRun(over: Partial<FactorySnapshot> = {}): FactorySnapshot {
  const base = tableForTwo();
  return {
    ...base,
    leadTalk: [],
    projectId: "coin-run",
    title: "Coin Run",
    revision: 31,
    kind: gameKind,
    kindFrom: { type: "file", path: "project.godot" },
    openPlayTests: 2,
    host: {
      kind: "thisComputer",
      name: "This Mac",
      connected: true,
      asOfMs: at("14:17"),
      enforcesLimits: false,
      note: "At a limit new starts on this Mac wait",
      uncontained: null,
      machine: { cores: 12, memoryGb: 32, diskGb: 994 },
    },
    stages: stages(gameKind, 2),
    flow: { state: "flowing", doneToday: 1, sentBack: 0, typicalMs: null, stuck: [] },
    columns: columns({ building: 1, testing: 1, needsYou: 3 }),
    cards: [
      coinCard(8, { next: true, line: "Starts as soon as there is room." }),
      coinCard(10, { order: 1, line: "After #7, so each coin makes one sound.", after: [7] }),
      coinCard(11, { order: 2, line: "Later. Needs #8 and #9.", after: [8, 9] }),
      coinCard(9, {
        state: "building",
        checksTotal: 0,
        line: "A platform that carries the player across.",
        people: ["Builder-1"],
        sinceMs: at("14:15"),
      }),
      coinCard(7, {
        state: "testing",
        line: "Candidate A. Collecting three coins now.",
        people: ["Tester-1"],
        checksPassed: 1,
        candidate: "A",
        sinceMs: at("14:15"),
      }),
      coinCard(5, { state: "done", version: 2, costUsd: 0.9, sinceMs: at("11:20") }),
      coinCard(4, {
        state: "done",
        version: 1,
        costUsd: 0.6,
        sinceMs: at("17:30", -1),
        order: 1,
        title: "First level",
        people: ["Builder-1", "Tester-1"],
      }),
    ],
    setAside: [],
    members: [
      lead,
      member("builder", 1, busy(9, "Moving platform", "14:15")),
      member("tester", 1, { ...busy(7, "Score 10 per coin", "14:15"), model: "Haiku 5.5" }),
    ],
    decisions: [],
    earlierBriefings: [earlier("11:30", "#7 Score 10 per coin is planned. Nothing needed you.", 7)],
    briefing: {
      atMs: at("14:17"),
      sinceMs: at("11:30"),
      now: [
        {
          text: "Tester 1 is playing #7 Score 10 per coin. Builder 1 has started #9 Moving platform.",
          task: 7,
          message: null,
          atMs: null,
        },
      ],
      since: [
        {
          text: "Since you left at 11:30: #7 was built in 12 minutes and handed to Tester 1.",
          task: 7,
          message: null,
          atMs: null,
        },
      ],
      next: [{ text: "#8 Double jump, when Builder 1 is free.", task: 8, message: null, atMs: null }],
      watch: [
        { text: "Nothing. One Builder and one Tester fit easily on this Mac.", task: null, message: null, atMs: null },
      ],
      needsYou: [],
    },
    team: base.team.map((r) => ({ ...r, count: 1 })),
    limits: { spendUsd: 15, cpuCores: 10, memoryGb: 16, diskGb: null, builders: 1, testers: 1, reviewMs: null },
    usage: {
      ...base.usage,
      spendUsd: meter(2, 15),
      cpuCores: meter(3, 10),
      memoryGb: meter(6, 16),
      diskGb: meter(2, null),
    },
    versions: [
      {
        number: 2,
        task: 5,
        title: "Player movement",
        commit: "a41c77e",
        atMs: at("11:20"),
        current: true,
        playable: true,
        restores: null,
        neededBy: [],
      },
      {
        number: 1,
        task: 4,
        title: "First level",
        commit: "09be1d2",
        atMs: at("17:30", -1),
        current: false,
        playable: true,
        restores: null,
        neededBy: [2],
      },
    ],
    plan: {
      ...base.plan,
      outcome: "A first level that is fun to replay",
      summary: "Run, jump, collect coins and see the score.",
      firstWorking: "One level with coins and a score.",
      riskiest: "Whether jumping feels right.",
      inScope: ["Movement", "Coins and score", "Moving platforms"],
      later: ["Second level"],
      outOfScope: ["Online play"],
      defects: [],
    },
    ...over,
  };
}
