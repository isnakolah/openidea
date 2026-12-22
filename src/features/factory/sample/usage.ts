/** What #52 used, for the Usage view: done but for a question (`TaskUsage`), and while it is tested again. */
import { executeAction } from "@/platform/actions";
import type {
  Decision,
  LoadedUse,
  Role,
  Round,
  SessionUse,
  TaskDetail,
  TaskState,
  TaskUse,
  ToolUse,
  TurnUse,
  UsageRecord,
} from "@/platform/ipc";
import { setNow } from "../shared/format";
import { at } from "./people";
import type { Scene, Scenes } from "./scene";
import { card, meter, tableForTwo } from "./table";
import { detailOf } from "./task-parts";

const TASK = 52;
const MINUTE = 60_000;

type Who = "Builder-1" | "Tester-1" | "Lead" | "Reviewer";

/** What each of them used in all: thousands of tokens from the cache, and dollars. */
const AGENTS: Record<Who, { role: Role; model: string; all: number; cached: number; usd: number }> = {
  "Builder-1": { role: "builder", model: "Opus 5.6", all: 231, cached: 148, usd: 1.52 },
  "Tester-1": { role: "tester", model: "Sonnet 5.6", all: 96, cached: 52, usd: 0.48 },
  Lead: { role: "lead", model: "Opus 5.6", all: 58, cached: 31, usd: 0.44 },
  Reviewer: { role: "reviewer", model: "Sonnet 5.6", all: 27, cached: 9, usd: 0.16 },
};

/** Who, where the task was, thousands of tokens, minutes, and minutes nobody worked before it. */
type Step = readonly [who: Who, state: TaskState, again: boolean, tokens: number, minutes: number, rest?: number];

const STEPS: readonly Step[] = [
  ["Lead", "planned", false, 10, 1],
  ["Lead", "planned", false, 12, 2],
  ["Builder-1", "building", false, 24, 9, 2],
  ["Builder-1", "building", false, 31, 7],
  ["Builder-1", "building", false, 22, 5],
  ["Builder-1", "building", false, 38, 8],
  ["Builder-1", "building", false, 35, 4],
  ["Tester-1", "testing", false, 19, 4],
  ["Tester-1", "testing", false, 15, 3],
  ["Tester-1", "testing", false, 18, 3],
  ["Builder-1", "building", true, 30, 6],
  ["Builder-1", "building", true, 22, 4],
  ["Builder-1", "building", true, 19, 3],
  ["Tester-1", "testing", true, 17, 3],
  ["Tester-1", "testing", true, 14, 2],
  ["Tester-1", "testing", true, 13, 2],
  ["Reviewer", "review", false, 15, 2, 8],
  ["Reviewer", "review", false, 12, 1],
  ["Lead", "review", false, 14, 1],
  ["Lead", "review", false, 11, 0.5],
  ["Lead", "review", false, 11, 0.5],
  ["Builder-1", "review", false, 10, 1],
];

/** Calls in all, thousands of tokens they returned, and the steps that made them. */
type Tool = readonly [name: string, server: string | null, calls: number, tokens: number, steps: readonly number[]];

const TOOLS: readonly Tool[] = [
  ["Read", null, 48, 96, [2, 3, 3, 5, 5, 5, 4, 7, 10, 16]],
  ["Run Tests", null, 12, 71, [6, 7, 8, 9, 13, 14]],
  ["Edit", null, 22, 34, [3, 4, 5, 6, 10, 11, 12]],
  ["Search", null, 31, 28, [2, 3, 4, 5, 10, 16, 17]],
  ["API Flow", null, 6, 19, [8, 9, 15]],
  ["board", "openidea", 23, 5, [0, 1, 6, 9, 12, 15, 18, 19, 20, 21]],
  ["work_item", "Azure DevOps", 6, 3, [0, 1, 18]],
];

const server = (name: string, used: boolean, tokens: number, builtin = false): LoadedUse => ({
  kind: "server",
  name,
  used,
  tokens,
  builtin,
});
const loaded: LoadedUse[] = [
  server("openidea", true, 2000, true),
  server("Azure DevOps", true, 1000),
  server("Jira", false, 3000),
  server("Browser", false, 3000),
  { kind: "skill", name: "pr", used: true, tokens: 700, builtin: false },
  { kind: "skill", name: "verify", used: true, tokens: 700, builtin: false },
  { kind: "skill", name: "review-style", used: false, tokens: 600, builtin: false },
  { kind: "memory", name: "CLAUDE.md", used: true, tokens: 2600, builtin: false },
  { kind: "memory", name: "Order rules", used: true, tokens: 900, builtin: false },
  { kind: "memory", name: "Test data", used: true, tokens: 500, builtin: false },
  { kind: "plugin", name: "http-flows", used: true, tokens: 0, builtin: false },
];

const START = at("13:30");

function toolsOf(step: number): ToolUse[] {
  return TOOLS.flatMap(([name, by, calls, tokens, steps]) => {
    // The calls go round the steps that make them; a step named twice makes twice as many.
    const here = Array.from({ length: calls }, (_, i) => steps[i % steps.length]).filter((s) => s === step).length;
    if (here === 0) return [];
    const returned = Math.round((here * tokens * 1000) / calls);
    return [{ name, server: by, calls: here, failed: 0, ms: here * 6000, tokens: returned }];
  });
}

function turnsOf(done: number, running: boolean): { who: Who; turn: TurnUse }[] {
  let clock = START;
  const numbers: Partial<Record<Who, number>> = {};
  return STEPS.slice(0, done + (running ? 1 : 0)).map(([who, state, again, thousands, minutes, rest = 0], i) => {
    const startedMs = clock + rest * MINUTE;
    clock = startedMs + minutes * MINUTE;
    const runs = running && i === done;
    const number = (numbers[who] = (numbers[who] ?? 0) + 1);
    const { all, cached, usd } = AGENTS[who];
    const part = thousands / all;
    const tools = toolsOf(i);
    const made = tools.flatMap((t) => Array.from({ length: t.calls }, () => t));
    const gap = (minutes * MINUTE) / (made.length + 1);
    const fromCache = Math.round(cached * part * 1000);
    const turn: TurnUse = {
      number,
      startedMs,
      endedMs: runs ? null : clock,
      state,
      again,
      tokens: runs ? null : { fresh: thousands * 900 - Math.round(fromCache * 0.9), cached: fromCache, output: 0 },
      costUsd: runs ? null : usd * part,
      modelMs: minutes * MINUTE * 0.72,
      toolMs: minutes * MINUTE * 0.28,
      waitMs: 0,
      tools,
      calls: made.map((t, k) => ({
        name: t.name,
        server: t.server,
        atMs: startedMs + (k + 1) * gap,
        ms: Math.min(gap, t.ms / t.calls),
        waitMs: 0,
        failed: false,
      })),
      leftOut: 0,
    };
    // What was written makes up the rest.
    if (turn.tokens) turn.tokens.output = thousands * 1000 - turn.tokens.fresh - fromCache;
    return { who, turn };
  });
}

function usageOf(done: number, running: boolean): TaskUse {
  const turns = turnsOf(done, running);
  const sessions = (Object.keys(AGENTS) as Who[]).flatMap((who): SessionUse[] => {
    const mine = turns.filter((t) => t.who === who).map((t) => t.turn);
    if (mine.length === 0) return [];
    return [
      {
        session: `sample-${who}`,
        member: who,
        role: AGENTS[who].role,
        provider: "claude",
        model: AGENTS[who].model,
        turns: mine,
        context: {
          used: 86_000,
          size: 200_000,
          compactAt: 160_000,
          parts: [
            { part: "system", tokens: 18_000 },
            { part: "servers", tokens: 9_000 },
            { part: "memory", tokens: 12_000 },
            { part: "conversation", tokens: 47_000 },
          ],
        },
        loaded,
      },
    ];
  });
  return {
    sessions,
    machine: { cores: 0.8, coresPeak: 2.1, memoryGb: 1.1, memoryPeakGb: 1.9, diskGb: 1.2, diskPeakGb: 1.2 },
    serversOff: [],
    startedMs: START + 3 * MINUTE,
    doneMs: null,
    costUsd: turns.reduce((n, t) => n + (t.turn.costUsd ?? 0), 0),
    atLeast: false,
  };
}

const round = (number: number, time: string, asked: string): Round => ({
  number,
  askedMs: at(time),
  readyMs: null,
  asked: [asked],
  changed: [],
  rechecked: [],
  costUsd: null,
  quick: false,
});

const question: Decision = {
  id: "opens-at",
  kind: "choice",
  task: TASK,
  question: "Add opensAt to the refusal?",
  recommendation: null,
  why: null,
  impact: [],
  options: [],
  proof: [],
  diff: null,
  blocks: [TASK],
  by: "Lead",
  askedMs: at("14:38"),
  state: "answered",
  answer: null,
  answeredMs: at("14:46"),
  revision: 1,
};

/** #52 after `done` turns, with the next one still at work when `running`. */
export const usageDetail = (done: number = STEPS.length, running = false): TaskDetail =>
  detailOf(
    card(TASK, {
      title: "Refuse orders after closing",
      state: running ? "testing" : "review",
      people: [running ? "Tester-1" : "Builder-1"],
      checksTotal: 3,
      checksPassed: running ? 1 : 3,
      checksFailed: running ? 1 : 0,
      candidate: "B",
      returns: 1,
      sinceMs: START,
    }),
    {
      goal: "The API refuses an order that comes in after closing time, and says when it opens again.",
      rounds: [round(1, "13:33", "Refuse orders after closing"), round(2, "14:18", "The refusal has no opening time")],
      decisions: running ? [] : [question],
      workspace: {
        state: "ready",
        path: "/home/dev/orders.worktrees/CRT-733",
        branch: "fix/CRT-733-refuse-late-orders",
        note: null,
        running: null,
      },
      usage: usageOf(done, running),
    },
  );

const trace = JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans: [{ name: `Task #${TASK}` }] }] }] });

function scene(time: string, detail: TaskDetail, dark: boolean): Scene {
  const base = tableForTwo();
  const waited: UsageRecord = {
    atMs: at("13:33"),
    kind: "wait",
    text: `#${TASK} waited for a Builder`,
    task: TASK,
    bytes: null,
  };
  return {
    factory: {
      ...base,
      cards: [...base.cards.filter((c) => c.id !== TASK), detail.card],
      host: { ...base.host, asOfMs: at(time) },
      limits: { ...base.limits, cpuCores: 4, memoryGb: 4, diskGb: 40 },
      usage: {
        ...base.usage,
        cpuCores: meter(1.8, 4),
        memoryGb: meter(2.9, 4),
        diskGb: meter(3.8, 40),
        record: [waited],
      },
    },
    tasks: { [TASK]: detail },
    texts: { [`${TASK}:trace`]: trace },
    dark,
    open: async () => {
      setNow(at(time));
      await executeAction("factory.board.open");
      await executeAction("factory.usage.open", { task: TASK });
    },
  };
}

export const usageScenes: Scenes = {
  TaskUsage: () => scene("14:52", usageDetail(), true),
  // 13 turns ended, the Tester is at work again.
  TaskUsageLight: () => scene("14:33", usageDetail(13, true), false),
};
