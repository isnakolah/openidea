/** Table for Two before its factory: read from history on 18 December, or made from one sentence. */
import type { FactoryHost, FoundState, FoundTask, Setup, Source, TaskSize } from "@/platform/ipc";
import { LEFT_OUT } from "../shared/trackers";
import { at } from "./people";
import { tableForTwo, webKind } from "./table";

const FRIDAY = -4;

export const atlas: FactoryHost = {
  kind: "server",
  name: "atlas",
  connected: true,
  asOfMs: at("14:15", FRIDAY),
  enforcesLimits: true,
  note: "Linux, 8 cores, 16 GB memory.",
  uncontained: null,
};
export const thisMac: FactoryHost = {
  kind: "thisComputer",
  name: "This Mac",
  connected: true,
  asOfMs: at("14:15", FRIDAY),
  enforcesLimits: false,
  note: null,
  uncontained: null,
};

const source = (id: string, title: string, detail: string, over: Partial<Source> = {}): Source => ({
  id,
  title,
  detail,
  state: "done",
  read: 0,
  total: null,
  lastMs: at("14:05", FRIDAY),
  changes: [],
  ...over,
});

const sources: Source[] = [
  source("commits", "Commits", "412 commits on main and its branches", { read: 412, total: 412 }),
  source("worktrees", "Worktrees", "3 worktrees, 2 with uncommitted work", { read: 3, total: 3 }),
  source("sessions", "Past agent sessions", "9 sessions", { read: 9, total: 9 }),
  source("github", "GitHub issues", "the GitHub issues", { read: 31, total: 31 }),
  source("jira", "Jira", "Not signed in, so it is skipped. You can add it later in Settings.", {
    state: "notSignedIn",
  }),
];

const found = (
  id: string,
  title: string,
  size: TaskSize,
  state: FoundState,
  origin: string,
  over: Partial<FoundTask> = {},
): FoundTask => ({
  id,
  title,
  size,
  priority: "normal",
  state,
  origin,
  who: "Claude Code",
  sources: [],
  commits: [],
  checks: [],
  partial: false,
  accepted: true,
  ...over,
});

const tests = (n: number) => Array.from({ length: n }, (_, i) => `Deposit rules, test ${i + 1}`);

const later = [
  "Header and footer",
  "Project set up",
  "Table and booking records",
  "Opening hours",
  "Menu list",
  "Menu item page",
  "Address and map",
  "Contact form",
  "Colours and type",
  "Buttons and fields",
  "Date picker",
  "Time slots",
  "Guest count",
  "Booking summary",
  "Card form",
  "Deposit amount",
  "Card declined message",
  "Booking confirmation",
  "Cancel a booking",
  "Staff list",
  "Staff roles",
  "Sign out",
  "Error page",
  "Loading states",
  "Phone menu",
  "Page titles",
  "Icons",
  "Photo upload",
  "Photo sizes",
  "Seed data",
  "Lint rules",
  "Test set up",
  "Deploy script",
  "Privacy page",
];

const tasks: FoundTask[] = [
  found("menu", "Menu page", "medium", "started", "From a session on 3 December", {
    sources: [
      {
        provider: "session",
        label: "Session “Menu page, photos and prices”",
        url: null,
        state: "Claude Code, 3 December, 41 min",
        pending: null,
      },
      {
        provider: "github",
        label: "GitHub issue 12, “Menu with prices”",
        url: "https://example.com/12",
        state: "Open, created 18 November",
        pending: null,
      },
    ],
    commits: ["91b2c04", "5e0f7aa", "c3d9112", "77ab03e", "0d41f6b", "e28c5d9"],
  }),
  found("checkout", "Finish mobile checkout", "medium", "started", "Session 9 December, 14 commits", {
    priority: "high",
  }),
  found("drag", "Table plan drag", "large", "toDo", "GitHub issue 27, 3 commits"),
  found("copy", "Payment recovery copy", "medium", "started", "Worktree tft-deposit-text"),
  found("photos", "Menu photos load fast", "small", "toDo", "GitHub issue 30"),
  found("home", "Home page", "small", "started", "From 9 commits, two cards merged"),
  found("form", "Booking form", "medium", "started", "From a session on 28 November"),
  found("mail", "Email confirmation", "medium", "toDo", "GitHub issue 29"),
  found("deposit", "Deposit rules", "medium", "verified", "Session 2 December, 12 tests recorded", {
    checks: tests(12),
  }),
  found("availability", "Table availability", "medium", "delivered", "24 November", { partial: true, who: "you" }),
  found("staff", "Staff sign-in", "medium", "delivered", "26 November", { partial: true }),
  ...later.map((title, i) =>
    found(`old-${i}`, title, "small" as const, "delivered", `${2 + (i % 6)} commits in November`),
  ),
];

const base = tableForTwo();

const reviewed: Setup = {
  id: "setup-tft",
  revision: 7,
  idea: null,
  reading: false,
  sources,
  found: tasks,
  corrections: [
    {
      id: "attach-7c2e1d0",
      kind: "attach",
      tasks: ["menu"],
      question: "Is commit 7c2e1d0 part of Menu page?",
      evidence: [
        "Commit: “Load images only when they are on screen” · 5 December, by you",
        "Changes: src/menu/MenuPhoto.tsx, src/layout/Image.tsx",
        "For: It changes the menu folder, two days after the session.",
        "Against: It also changes a shared image part, and no session mentions it.",
      ],
      required: true,
      answer: null,
      unsure: false,
    },
    {
      id: "merge-home",
      kind: "merge",
      tasks: ["home", "old-0"],
      question: "Two cards for the same work: same files, same week.",
      evidence: [
        "For: Both change src/home and were made on 20 November.",
        "Against: The second one also changes the footer.",
      ],
      required: false,
      answer: null,
      unsure: false,
    },
    {
      id: "split-form",
      kind: "split",
      tasks: ["form"],
      question: "One conversation, two pieces of work: the form and the opening hours.",
      evidence: ["For: The commits fall into two folders.", "Against: They were made in one sitting."],
      required: false,
      answer: null,
      unsure: false,
    },
    {
      id: "who-availability",
      kind: "who",
      tasks: ["availability"],
      question: "Shown as your work. The commits say Claude Code wrote it.",
      evidence: ["For: 11 commits name Claude Code as co-author.", "Against: The author field is you."],
      required: false,
      answer: null,
      unsure: false,
    },
  ],
  questions: [
    {
      id: "hold",
      question: "Keep the table when a card is declined?",
      options: ["Yes, for 10 minutes", "No"],
      answer: 0,
      note: null,
    },
    {
      id: "language",
      question: "Is English enough for the first version?",
      options: ["Yes", "Add a language"],
      answer: 0,
      note: null,
    },
  ],
  kind: webKind,
  host: atlas,
  plan: { ...base.plan, changes: [], approvedMs: null },
  delegation: { ...base.delegation, mayChange: ["src/checkout/**", "tests/**"], alwaysAsk: [] },
  team: [
    ...base.team,
    {
      role: "designer",
      count: 1,
      provider: "claude",
      model: "Sonnet 5.6",
      effort: null,
      fallback: [],
      when: "When asked",
      responsibility: "",
      tools: [],
    },
    {
      role: "architect",
      count: 1,
      provider: "claude",
      model: "Opus 5.6",
      effort: null,
      fallback: [],
      when: "When asked",
      responsibility: "",
      tools: [],
    },
    {
      role: "reviewer",
      count: 1,
      provider: "claude",
      model: "Sonnet 5.6",
      effort: null,
      fallback: [],
      when: "When asked",
      responsibility: "",
      tools: [],
    },
  ],
  limits: { ...base.limits, spendUsd: 60 },
  files: [
    {
      path: ".openidea/factory/plan.md",
      text: "# Usable mobile checkout\n\n1. Home page\n2. Menu page\n3. Booking form\n",
      exists: false,
    },
    {
      path: ".openidea/factory/delegation.yaml",
      text: "goal: Usable mobile checkout\nmay-change:\n  - src/checkout/**\n  - tests/**\nprotected:\n  - src/payments/rules/**\n",
      exists: false,
    },
    {
      path: ".openidea/factory/team.yaml",
      text: "lead: { model: fable-5.2 }\nbuilder: { count: 3, model: sonnet-5.6 }\ntester: { count: 2, model: haiku-5.5 }\n",
      exists: false,
    },
    { path: ".openidea/factory/limits.yaml", text: "spend-usd: 60\nmemory-gb: 16\ndisk-gb: 40\n", exists: false },
    {
      path: ".openidea/factory/checks.yaml",
      text: "tests: pnpm test\nbrowser: { width: 375, height: 812 }\n",
      exists: false,
    },
  ],
  skills: [],
  untouched: [
    { what: "tft-menu-photos", why: "4 changed files", bytes: null },
    { what: "tft-deposit-text", why: "2 changed files", bytes: null },
  ],
  external: "none",
  design: { by: "browser", capture: null },
  error: null,
};

/** A source the person left out, or took back. */
export const leftOut = (s: Source, out: boolean): Source =>
  out ? { ...s, state: "skipped", detail: LEFT_OUT, read: 0, total: null } : { ...s, state: "waiting", detail: "" };

export const historyRead = (over: Partial<Setup> = {}): Setup => ({ ...structuredClone(reviewed), ...over });

/** Half-way through the past sessions. */
export const historyReading = (): Setup =>
  historyRead({
    revision: 3,
    reading: true,
    sources: [
      sources[0]!,
      sources[1]!,
      source("sessions", "Past agent sessions", "5 of 9 read. Now: “Menu page, photos and prices”, 3 December", {
        state: "reading",
        read: 5,
        total: 9,
      }),
      source("github", "GitHub issues", "Issues and pull requests of this repository, read only", { state: "waiting" }),
      sources[4]!,
    ],
    found: [
      tasks.find((t) => t.id === "availability")!,
      tasks.find((t) => t.id === "staff")!,
      tasks.find((t) => t.id === "deposit")!,
      tasks.find((t) => t.id === "checkout")!,
    ],
    corrections: [],
  });

export const IDEA = "A booking site for a small restaurant: tables, menu, and a deposit by card.";

/** The Lead's answer to one sentence. */
export const fromIdea = (): Setup =>
  historyRead({
    id: "setup-idea",
    revision: 1,
    idea: IDEA,
    sources: [],
    found: [],
    corrections: [],
    untouched: [],
    questions: [
      {
        id: "who",
        question: "Who is it for?",
        options: ["Guests first", "Staff first", "Both at once"],
        answer: 0,
        note: "Staff get their view later.",
      },
      {
        id: "device",
        question: "Phone first or desktop first?",
        options: ["Phone first", "Desktop first"],
        answer: 0,
        note: "Most guests book on a phone.",
      },
      {
        id: "home",
        question: "Where should it run?",
        options: ["On atlas, a server", "This Mac"],
        answer: 0,
        note: "Work goes on while this Mac sleeps.",
      },
    ],
    plan: { ...reviewed.plan, firstWorking: "A visitor can book a table" },
  });
