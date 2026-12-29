/** The ordering app before it is a factory: what is found while it is read, and the plan made of it. All made up. */
import type {
  EvidenceKind,
  FactoryHost,
  FirstCommitFile,
  FoundEvidence,
  FoundTask,
  OwnWork,
  Setup,
  SetupFacts,
  SetupLine,
  SetupLook,
  Source,
  TriedCommand,
} from "@/platform/ipc";
import { now } from "../shared/format";
import { orders } from "./board";
import { delegationOfOrders, teamOfOrders } from "./factory";
import { at } from "./people";
import { thisMac } from "./setup";
import { webKind } from "./table";

/** What is different in the project of a scene. */
export type SetupCase = "whole" | "noGit" | "remote" | "tool" | "failing" | "nothing";

/** The card for tests that fail before anybody changed anything, by the name the host gives it. */
export const REPAIR = "repair:tests";
const SERVER = "shop-server";
/** The person of this window, as Jira has them. */
const YOU_IN_JIRA = "Dana";

/** Each step of the reading: how the line at the top calls it, and what the Lead says it does. */
const STEPS = [
  ["Branches and worktrees", "I am looking at the branches and worktrees"],
  ["Build files, documents and skills", "I am reading how it is built and what you agreed on"],
  ["Pull requests in Azure DevOps", "I am reading the open pull requests"],
  ["Jira tickets, 14 of 31", "I am reading the tickets"],
  ["Conversations with agents, 3 of 9", "I am reading earlier conversations with agents"],
  ["Finished work, 412 commits", "I am reading what is finished"],
  ["Building a copy of main", "I am building a copy of main"],
  ["Running the tests in the copy", "I am running the tests and writing the plan"],
] as const;

/** The step after the last one: everything is read. */
export const ALL_READ = STEPS.length;

const [AZURE, JIRA, COMMITS] = [2, 3, 5];
/** What a project without these has nothing to read of. */
const SKIPPED: Partial<Record<SetupCase, readonly number[]>> = { noGit: [AZURE], nothing: [AZURE, JIRA] };

export function stepAfter(kase: SetupCase, step: number): number {
  let next = step + 1;
  while (SKIPPED[kase]?.includes(next)) next++;
  return next;
}

// The cards

const evidence = (
  kind: EvidenceKind,
  text: string,
  meta: string | null = null,
  id = `${kind}:${text}`,
): FoundEvidence => ({
  id,
  kind,
  text,
  meta,
  url: null,
});

const work = (over: Pick<OwnWork, "kind" | "label"> & Partial<OwnWork>): OwnWork => ({
  branch: null,
  commit: null,
  commits: 0,
  uncommitted: 0,
  lastMs: null,
  session: null,
  agent: null,
  pullRequest: null,
  url: null,
  threads: 0,
  author: null,
  asksReview: false,
  ...over,
});

const found = (id: string, title: string, over: Partial<FoundTask>): FoundTask => ({
  id,
  title,
  size: "medium",
  priority: "normal",
  state: "toDo",
  origin: "Before the factory started.",
  who: "You",
  sources: [],
  commits: [],
  checks: [],
  partial: false,
  accepted: true,
  whose: "you",
  column: "planned",
  reason: null,
  order: null,
  work: null,
  key: null,
  status: null,
  assignee: null,
  drafted: [],
  evidence: [],
  number: null,
  ...over,
});

const inJira = (key: string, status: string, assignee: string): Partial<FoundTask> => ({
  key,
  status,
  assignee,
  sources: [
    { provider: "Jira", label: key, url: `https://jira.example.test/browse/${key}`, state: status, pending: null },
  ],
});
const pullRequestUrl = (id: number) => `https://devops.example.test/orders/_git/orders/pullrequest/${id}`;
const inDevOps = (id: number): Partial<FoundTask> => ({
  sources: [{ provider: "Azure DevOps", label: `PR ${id}`, url: pullRequestUrl(id), state: "active", pending: null }],
});

/** Work that is there already, each with the step that finds it. */
const CARDS: readonly { at: number; card: FoundTask }[] = [
  {
    at: 3,
    card: found("t52", "Refuse orders after closing", {
      ...inJira("ORD-733", "To Do", YOU_IN_JIRA),
      size: "small",
      priority: "high",
      whose: "team",
      order: 1,
      number: 52,
      reason: "Orders still come in at night, and the ticket says what should happen",
      drafted: [
        "An order at 21:59 is accepted",
        "An order at 22:00 is refused, and nothing is saved",
        "The guest reads why",
      ],
      evidence: [
        evidence("ticket", "ORD-733 Late orders are accepted after closing", "yours"),
        evidence("comment", "Ida Holm asks when the shop opens again", "in Jira"),
        evidence("conversation", "Conversation “Closing time”, 9 December", "same files"),
      ],
    }),
  },
  {
    at: 3,
    card: found("t47", "Email confirmation", {
      ...inJira("ORD-719", "To Do", YOU_IN_JIRA),
      size: "small",
      whose: "team",
      order: 2,
      number: 47,
      reason: "After ORD-733, both change OrderService",
      drafted: [
        "An accepted order sends one email",
        "A refused order sends none",
        "The email names the time and the total",
      ],
      evidence: [
        evidence("ticket", "ORD-719 Send a confirmation email", "yours"),
        evidence("file", "Mailer.cs is there, and nothing calls it"),
      ],
    }),
  },
  {
    at: 5,
    card: found("t53", "Staff view of the day", {
      size: "small",
      whose: "team",
      order: 3,
      number: 53,
      origin: "Listed in docs/next.md",
      reason: "Next on the list in docs/next.md",
      drafted: ["Today's orders stand in one list", "A new order appears by itself", "It fits the tablet at the bar"],
      evidence: [evidence("document", "docs/next.md, line 12"), evidence("file", "A note in StaffController.cs")],
    }),
  },
  {
    at: 4,
    card: found("cancel", "Guests can cancel an order", {
      ...inJira("ORD-820", "To Do", YOU_IN_JIRA),
      priority: "high",
      evidence: [
        evidence("ticket", "ORD-820 Guests can cancel an order", "yours"),
        evidence("comment", "2 comments, the last one 2 h ago"),
      ],
    }),
  },
  {
    at: 0,
    card: found("deposits", "Card deposits", {
      state: "started",
      column: "building",
      reason: "Goes on from your 6 commits, in its own copy",
      commits: ["4f1c2ab", "b07d9e3", "19ac5d0", "e62f8b7", "7d3305c", "c4418fa"],
      work: work({
        kind: "branch",
        label: "card-deposits",
        branch: "card-deposits",
        commit: "4f1c2ab",
        commits: 6,
        uncommitted: 4,
        lastMs: at("16:30", -9),
      }),
      evidence: [
        evidence("branch", "card-deposits", "6 commits"),
        evidence("file", "orders-deposits", "4 files not committed", "folder:orders-deposits"),
        evidence("conversation", "Conversation “Hold a deposit”, 12 December", "same branch"),
        evidence("commit", "Round amounts to cents", "same folder"),
      ],
    }),
  },
  {
    at: 4,
    card: found("queue", "Waiting list", {
      state: "started",
      column: "building",
      reason: "Starts from what you agreed in the conversation",
      work: work({
        kind: "conversation",
        label: "Waiting list",
        agent: "claude",
        session: "sample-waiting-list",
        uncommitted: 3,
        lastMs: at("15:40", -4),
      }),
      evidence: [
        evidence("conversation", "Conversation “Waiting list”, Friday", "38 min"),
        evidence("file", "orders-queue", "3 files not committed", "folder:orders-queue"),
      ],
    }),
  },
  {
    at: 4,
    card: found("refund", "Refund report for shops", {
      ...inJira("ORD-806", "In Progress", "Ida Holm"),
      state: "started",
      column: "building",
      whose: "other",
      who: "Ida Holm",
      evidence: [
        evidence("ticket", "ORD-806 Refund report for shops", "Ida Holm"),
        evidence("branch", "refund-report", "3 commits"),
      ],
    }),
  },
  {
    at: 2,
    card: found("allergens", "Show allergens on the menu", {
      ...inDevOps(8790),
      state: "started",
      column: "review",
      whose: "other",
      who: "Noor Bakr",
      work: work({
        kind: "pullRequest",
        label: "PR 8790",
        branch: "allergens",
        pullRequest: 8790,
        url: pullRequestUrl(8790),
        lastMs: at("11:20", -1),
        author: "Noor Bakr",
        asksReview: true,
      }),
      evidence: [evidence("pullRequest", "Pull request 8790", "6 files"), evidence("ticket", "ORD-815", "Noor Bakr")],
    }),
  },
  {
    at: 2,
    card: found("narrow", "Narrow-screen fixes", {
      ...inDevOps(8761),
      size: "small",
      state: "started",
      column: "review",
      reason: "Answers the 2 comments in its own copy",
      work: work({
        kind: "pullRequest",
        label: "PR 8761",
        branch: "narrow-screen-fixes",
        commits: 3,
        pullRequest: 8761,
        url: pullRequestUrl(8761),
        threads: 2,
        lastMs: at("17:05", -1),
      }),
      evidence: [
        evidence("pullRequest", "Pull request 8761", "yours"),
        evidence("comment", "2 comments from Noor Bakr"),
      ],
    }),
  },
];

const repair = (): FoundTask =>
  found(REPAIR, "Repair 2 failing tests", {
    size: "small",
    priority: "high",
    whose: "team",
    order: 0,
    number: 58,
    reason: "They fail on main today, before anybody changed anything",
    drafted: ["Refund_rounds_half_a_cent passes", "Closes_early_on_holidays passes"],
    evidence: [
      evidence("file", "Refund_rounds_half_a_cent", "12.34, not 12.35", "failing:Refund_rounds_half_a_cent"),
      evidence("file", "Closes_early_on_holidays", "timed out", "failing:Closes_early_on_holidays"),
    ],
  });

/** Finished before anybody thought of a factory: the newest first. */
const FINISHED = [
  "Mobile checkout",
  "Book a table",
  "Menu page",
  "Home page",
  "Sign in with a phone number",
  "Opening hours editor",
  "Shop page",
  "Order history",
  "Search the menu",
  "Printed kitchen ticket",
  "Shop on the map",
  "Vouchers",
  "Tax on the bill",
  "Table numbers",
  "Order by table",
  "Dark colours at night",
  "Photos of dishes",
  "Dish of the day",
  "Staff sign-in",
  "Roles for staff",
  "Close a shop for a day",
  "Split the bill",
  "Tips at the table",
  "Receipt by email",
  "Guest count",
  "Loading states",
  "Error pages",
  "Contact form",
  "Privacy page",
  "Icons",
  "Seed data",
  "First database",
  "Order totals",
  "Menu sections",
  "Prices per shop",
  "Web shop skeleton",
  "API skeleton",
  "Project set up",
];
/** So many of them are known once the commits are read, the rest with the copy of the project. */
const FINISHED_FIRST = 21;

const finished = (count: number): FoundTask[] =>
  FINISHED.slice(0, count).map((title, i) =>
    found(`done-${i + 1}`, title, {
      size: "small",
      state: "delivered",
      column: "done",
      origin: "Before the factory started.",
      commits: [(0x8c1f0aa - i * 0x2b3c5d).toString(16).padStart(7, "0")],
    }),
  );

const IN_NO_GIT = new Set(["t52", "t47", "t53", "cancel"]);

/** What step `step` finds. */
function foundAt(kase: SetupCase, step: number): FoundTask[] {
  if (kase === "nothing") return [];
  const cards = CARDS.filter((c) => c.at === step && (kase !== "noGit" || IN_NO_GIT.has(c.card.id))).map((c) => c.card);
  if (kase === "failing" && step === ALL_READ) cards.unshift(repair());
  if (kase === "noGit") return cards;
  if (step === 5) cards.push(...finished(FINISHED_FIRST));
  if (step === 6) cards.push(...finished(FINISHED.length).slice(FINISHED_FIRST));
  return cards;
}

/** Everything that is found until `step`, in the order of the design. */
function foundUntil(kase: SetupCase, step: number): FoundTask[] {
  const all = Array.from({ length: step + 1 }, (_, i) => foundAt(kase, i)).flat();
  const place = ({ id }: FoundTask) => {
    const i = CARDS.findIndex((c) => c.card.id === id);
    return id === REPAIR ? -1 : i < 0 ? CARDS.length : i;
  };
  return all.sort((a, b) => place(a) - place(b));
}

/** `cards` with what this step found; those that were corrected or made one meanwhile stay as they are. */
export function withStep(kase: SetupCase, cards: readonly FoundTask[], step: number): FoundTask[] {
  const fresh = structuredClone(foundAt(kase, step)).filter((c) => !cards.some((t) => t.id === c.id));
  const isRepair = (c: FoundTask) => c.id === REPAIR;
  return [...fresh.filter(isRepair), ...cards, ...fresh.filter((c) => !isRepair(c))];
}

// The facts

const command = (line: string, from: string, over: Partial<TriedCommand> = {}): TriedCommand => ({
  command: line,
  from,
  state: "notTried",
  ms: null,
  passed: null,
  total: null,
  failing: [],
  missing: null,
  note: null,
  ...over,
});
const NO_COMMAND: TriedCommand = { ...command("", ""), command: null, from: null };

const PASSED = {
  build: { state: "passed", ms: 41_000 },
  tests: { state: "passed", ms: 72_000, passed: 311, total: 311 },
} as const satisfies Record<string, Partial<TriedCommand>>;

const FAILING: Partial<TriedCommand> = {
  state: "failed",
  ms: 74_000,
  passed: 309,
  total: 311,
  failing: [
    { name: "Refund_rounds_half_a_cent", why: "12.34, not 12.35" },
    { name: "Closes_early_on_holidays", why: "timed out" },
  ],
};
const ASKS_FOR_NINE = "global.json asks for .NET 9, and this computer has 8.";
const NO_TOOL: Partial<TriedCommand> = {
  state: "canNotRun",
  missing: { name: ".NET 9", said: ASKS_FOR_NINE, install: "dotnet-install --channel 9.0" },
};

/** How building or testing ends in the project of `kase`; `again` after the person tried once more. */
export function triedOut(kase: SetupCase, which: "build" | "tests", again = false): Partial<TriedCommand> {
  const clean = { failing: [], missing: null, note: null };
  if (kase === "tool" && !again)
    return which === "build"
      ? NO_TOOL
      : { state: "canNotRun", note: "The tests run on .NET 9, and this computer does not have it." };
  if (kase === "failing" && which === "tests" && !again) return FAILING;
  return { ...clean, ...PASSED[which] };
}

/** What is known about the project once `step` has begun. */
export function factsAt(kase: SetupCase, step: number): SetupFacts {
  const files = step >= 2;
  const nothing = kase === "nothing";
  const isIn = kase !== "noGit" && !nothing;
  const tried = (which: "build" | "tests", from: number): Partial<TriedCommand> =>
    step === from ? { state: "trying" } : step > from ? triedOut(kase, which) : {};
  return {
    build: files ? command("dotnet build", "orders.sln", tried("build", 6)) : NO_COMMAND,
    tests: files && !nothing ? command("dotnet test", "tests/Orders.Tests", tried("tests", 7)) : NO_COMMAND,
    runs: !files ? [] : nothing ? ["Orders API"] : ["Orders API", "Web Shop", "API and Web Shop"],
    follows: !files
      ? []
      : nothing
        ? [{ path: "README.md", lines: 18, items: null, skill: false }]
        : [
            { path: "CLAUDE.md", lines: 42, items: null, skill: false },
            { path: "docs/decisions", lines: null, items: 4, skill: false },
            { path: ".claude/skills/pr", lines: null, items: null, skill: true },
            { path: ".claude/skills/verify", lines: null, items: null, skill: true },
            { path: ".claude/skills/review-style", lines: null, items: null, skill: true },
          ],
    tickets: [
      ...(step >= 4 && !nothing
        ? [{ tracker: "Jira", mine: 5, others: 26, pullRequests: 0, read: 31, total: 31 }]
        : []),
      ...(step >= 3 && isIn
        ? [{ tracker: "Azure DevOps", mine: 0, others: 0, pullRequests: 4, read: 0, total: null }]
        : []),
    ],
    left:
      step < 1
        ? []
        : isIn
          ? [
              { path: "orders", uncommitted: 2, here: true },
              { path: "orders-deposits", uncommitted: 4, here: false },
              { path: "orders-queue", uncommitted: 3, here: false },
            ]
          : [{ path: "orders", uncommitted: 0, here: true }],
    oldBranches: step >= 1 && isIn ? 3 : 0,
    git: "ready",
    branch: step >= 1 ? { main: "main", here: "main", ahead: 0 } : null,
    commitsRead: step >= 5 ? (kase === "noGit" ? 1 : nothing ? 12 : 412) : 0,
  };
}

const SOURCES = [
  { id: "branches", title: "Branches and worktrees", step: 0, read: 5, total: 5 },
  { id: "files", title: "Build files, documents and skills", step: 1, read: 9, total: 9 },
  { id: "azure", title: "Azure DevOps", step: 2, read: 4, total: 4 },
  { id: "jira", title: "Jira", step: 3, read: 31, total: 31, begun: 14 },
  { id: "sessions", title: "Conversations with agents", step: 4, read: 9, total: 9, begun: 3 },
  { id: "commits", title: "Finished work", step: 5, read: 412, total: 412 },
];

const sourcesAt = (kase: SetupCase, step: number): Source[] =>
  SOURCES.filter(({ id }) => kase !== "nothing" || (id !== "azure" && id !== "jira"))
    .filter(({ id }) => kase !== "noGit" || id !== "azure")
    .map(({ id, title, step: own, read, total, begun = 0 }) => ({
      id,
      title,
      detail: "",
      state: step > own ? "done" : step === own ? "reading" : "waiting",
      read: step > own ? read : step === own ? begun : 0,
      total,
      lastMs: step > own ? now() : null,
      changes: [],
    }));

// The talk

let spoken = 0;
export const line = (who: "You" | "Lead", text: string, over: Partial<SetupLine> = {}): SetupLine => ({
  id: `setup-line-${++spoken}`,
  who,
  text,
  atMs: now(),
  options: [],
  question: null,
  answered: false,
  pending: false,
  ...over,
});

const INTRO = "I am reading `orders`. What is under way comes onto the board as I find it, and it stays yours.";
export const STOPPED = "I stopped. What I read is kept.";
/** The line that says what the Lead does now, with one id, so that it stays in its place. */
const DOING = "setup-doing";

/** What was said while it was read, the person's words included; `doing` is what the Lead does now. */
export const whileReading = (talk: readonly SetupLine[], doing: string | null): SetupLine[] => {
  const said = talk.filter((l) => l.id !== DOING);
  return [
    ...(said.length ? said : [line("Lead", INTRO)]),
    ...(doing === null ? [] : [line("Lead", doing, { id: DOING, pending: true })]),
  ];
};

export const TOOL_IS_MISSING =
  ".NET 9 is missing here, so I could not build it. You can start, but nothing counts as checked until it is installed.";

/** What the Lead makes of it, once everything is read. */
export function whenRead(kase: SetupCase): SetupLine[] {
  if (kase === "nothing")
    return [
      line(
        "Lead",
        "`orders` takes restaurant orders. I know how it is built, but I found no ticket, branch or list that says what is next.",
      ),
      line("Lead", "What should come first?", {
        question: "first",
        options: ["Add tests for ordering", "Look for faults and list them"],
      }),
    ];
  const first =
    kase === "failing"
      ? "I would start with #58, ORD-733 and ORD-719. 2 tests fail today, so they come first."
      : "I would start with ORD-733, ORD-719 and #53. They are small, clear and nobody else has them.";
  return [
    line(
      "Lead",
      "`orders` takes restaurant orders: an API in C# and a web shop. The API is well tested, the web shop is not tested at all.",
    ),
    ...(kase === "tool" ? [line("Lead", TOOL_IS_MISSING)] : []),
    line("Lead", first),
    line("Lead", "Dashed cards stay with whoever has them. Hand me one, click what I got wrong, or tell me here."),
  ];
}

// The setup

const hostOf = (kase: SetupCase): FactoryHost => ({
  ...thisMac,
  ...(kase === "remote" && { kind: "server" as const, name: SERVER }),
  asOfMs: now(),
});

/** What changes from step to step: how far it is, the facts and the sources. */
export const progressAt = (kase: SetupCase, step: number) => ({
  reading: step < ALL_READ,
  stopped: false,
  facts: factsAt(kase, step),
  sources: sourcesAt(kase, step),
  progress: step === COMMITS && SKIPPED[kase] ? "Finished work" : (STEPS[step]?.[0] ?? null),
  share: step < ALL_READ ? (step + 1) / 9 : null,
});

export const doingAt = (step: number): string | null => STEPS[step]?.[1] ?? null;

/** The setup at `step` of the reading, or with its plan at `ALL_READ`. */
export function setupAt(kase: SetupCase, step: number): Setup {
  const base = orders();
  const read = step >= ALL_READ;
  return {
    id: `setup-orders-${kase}`,
    revision: step + 1,
    idea: null,
    found: structuredClone(foundUntil(kase, step)),
    corrections: [],
    questions: [],
    kind: webKind,
    host: hostOf(kase),
    plan: { ...base.plan, outcome: "Refuse orders after closing", changes: [], approvedMs: null },
    delegation: {
      ...delegationOfOrders(),
      goal: kase === "nothing" ? "" : "Refuse orders after closing",
      mayChange: ["src/**", "tests/**"],
      byRequest: [],
      protected: ["src/Orders.Payments/**", "deploy/**", "src/Orders.Api/Auth/**"],
      alwaysAsk: ["Publish or deploy", "Delete for good"],
      // Nothing but Git: a task is built, the person looks, and it lands.
      ...(kase === "noGit" || kase === "nothing"
        ? {
            autoLand: false,
            landing: { type: "merge" as const },
            steps: { checks: false, commits: false, test: false },
          }
        : { autoLand: true, landing: { type: "pullRequest" as const, target: null } }),
    },
    team: teamOfOrders(),
    limits: { ...base.limits, builders: 3, testers: 2, spendUsd: 40, reviewMs: null },
    files: [],
    skills: [],
    untouched: [],
    external: "none",
    design: { by: "browser", capture: null },
    error: null,
    talk: read ? whenRead(kase) : whileReading([], doingAt(step)),
    acceptedMs: null,
    ...progressAt(kase, step),
  };
}

/** The first look at the project, before anything is read. `hasGit`: the person made the repository meanwhile. */
export function lookOf(kase: SetupCase, hasGit = kase !== "noGit"): SetupLook {
  const remote = kase === "remote";
  const nothing = kase === "nothing";
  return {
    stacks: nothing ? ["C#"] : ["C#", "TypeScript"],
    branches: kase === "noGit" || nothing ? 0 : 5,
    trackers: nothing ? [] : kase === "noGit" ? ["Jira"] : ["Jira", "Azure DevOps"],
    trackersSignedIn: !nothing,
    agent: "Claude Code",
    agentInstalled: !remote,
    agentInstall: remote ? "npm install -g @anthropic-ai/claude-code" : null,
    git: hasGit ? "ready" : "noRepository",
    firstCommitFiles: hasGit ? 0 : 214,
    leftOut: hasGit ? [] : ["bin", "obj", ".env"],
    host: remote ? SERVER : null,
    canOpenPullRequests: kase !== "noGit" && !nothing,
  };
}

const LEFT_OUT: Record<string, string> = {
  bin: "Build output",
  obj: "Build output",
  ".env": "It may hold secrets",
};
const FOLDERS: readonly (readonly [folder: string, files: number, ending: string])[] = [
  ["src/Orders.Api", 62, "cs"],
  ["src/Orders.Data", 41, "cs"],
  ["src/Orders.Payments", 18, "cs"],
  ["src/web-shop", 57, "ts"],
  ["tests/Orders.Tests", 30, "cs"],
];

/** The 214 files of the first commit, and what stays out of it. */
export const firstCommit = (): FirstCommitFile[] => [
  ...["orders.sln", "README.md", "CLAUDE.md", "docs/next.md", "global.json", ".gitignore"].map((path) => ({
    path,
    folder: false,
    wanted: true,
    why: null,
  })),
  ...FOLDERS.flatMap(([folder, files, ending]) =>
    Array.from({ length: files }, (_, i) => ({
      path: `${folder}/Part${String(i + 1).padStart(2, "0")}.${ending}`,
      folder: false,
      wanted: true,
      why: null,
    })),
  ),
  ...Object.entries(LEFT_OUT).map(([path, why]) => ({ path, folder: path !== ".env", wanted: false, why })),
];
