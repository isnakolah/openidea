/** What #52 used, for the Usage view: before its pull request, while it is tested again, and before it went back. */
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
import { lateOrders, lateOrdersFailed } from "./activity";
import { workScenes } from "./board";
import { flowScenes } from "./flows";
import { at } from "./people";
import type { Scene, Scenes } from "./current";
import { meter } from "./table";

const TASK = 52;
const MINUTE = 60_000;

type Who = "Builder-1" | "Tester-1" | "Lead" | "Reviewer";

const TEAM: Record<Who, { role: Role; model: string }> = {
  "Builder-1": { role: "builder", model: "Opus 5.6" },
  "Tester-1": { role: "tester", model: "Sonnet 5.6" },
  Lead: { role: "lead", model: "Opus 5.6" },
  Reviewer: { role: "reviewer", model: "Sonnet 5.6" },
};

/** Who, where the task was, thousands of tokens, minutes, and minutes nobody worked before it. */
type Step = readonly [who: Who, state: TaskState, again: boolean, tokens: number, minutes: number, rest?: number];

/** Thousands of tokens the calls returned in all, and how many calls each step made. */
type Tool = readonly [name: string, server: string | null, tokens: number, calls: Readonly<Record<number, number>>];

interface Story {
  start: number;
  steps: readonly Step[];
  tools: readonly Tool[];
  /** What each used in all: thousands of tokens from the cache, and dollars. */
  sums: Record<Who, { cached: number; usd: number }>;
}

/** The whole way, sent back once. */
const LATER: Story = {
  start: at("13:30"),
  steps: [
    ["Lead", "planned", false, 10, 1],
    ["Lead", "planned", false, 12, 2],
    ["Builder-1", "building", false, 30, 9, 2],
    ["Builder-1", "building", false, 20, 5],
    ["Builder-1", "building", false, 26, 6],
    ["Builder-1", "building", false, 34, 8],
    ["Builder-1", "building", false, 28, 5],
    ["Tester-1", "testing", false, 16, 4],
    ["Tester-1", "testing", false, 24, 4],
    ["Lead", "testing", false, 15, 1],
    ["Tester-1", "testing", false, 16, 3],
    ["Builder-1", "building", true, 10, 3],
    ["Builder-1", "building", true, 13, 3],
    ["Builder-1", "building", true, 38, 6],
    ["Tester-1", "testing", true, 13, 3],
    ["Lead", "testing", true, 14, 1],
    ["Tester-1", "testing", true, 15, 3],
    ["Tester-1", "testing", true, 12, 2],
    ["Reviewer", "review", false, 13, 1, 8],
    ["Reviewer", "review", false, 14, 0.5],
    ["Builder-1", "review", false, 32, 1],
    ["Lead", "review", false, 7, 0.5],
  ],
  tools: [
    ["Read", null, 96, { 2: 8, 3: 5, 4: 5, 5: 6, 6: 3, 11: 3, 12: 2, 13: 9, 18: 4, 19: 3 }],
    ["Run Tests", null, 71, { 6: 1, 7: 2, 8: 2, 10: 2, 13: 1, 14: 1, 16: 2, 17: 1 }],
    ["Edit", null, 34, { 2: 1, 3: 4, 4: 3, 5: 5, 6: 3, 11: 2, 12: 1, 13: 2, 20: 1 }],
    ["Search", null, 28, { 2: 9, 3: 4, 4: 4, 5: 3, 6: 2, 11: 1, 13: 5, 18: 2, 19: 1 }],
    ["API Flow", null, 19, { 8: 1, 10: 2, 14: 1, 16: 1, 17: 1 }],
    ["board", "openidea", 5, { 0: 3, 1: 3, 6: 1, 9: 3, 10: 1, 13: 1, 15: 3, 17: 1, 19: 1, 20: 2, 21: 4 }],
    ["work_item", "Azure DevOps", 3, { 0: 2, 1: 2, 21: 2 }],
  ],
  sums: {
    "Builder-1": { cached: 148, usd: 1.52 },
    "Tester-1": { cached: 52, usd: 0.48 },
    Lead: { cached: 31, usd: 0.44 },
    Reviewer: { cached: 9, usd: 0.16 },
  },
};

/** The Tester has just found it wrong: nobody has worked on it again yet. */
const EARLIER: Story = {
  start: at("13:54"),
  steps: [
    ["Lead", "planned", false, 9, 1],
    ["Lead", "planned", false, 13, 2],
    ["Builder-1", "building", false, 21, 6, 2],
    ["Builder-1", "building", false, 12, 3],
    ["Builder-1", "building", false, 17, 4],
    ["Builder-1", "building", false, 26, 5],
    ["Builder-1", "building", false, 18, 4, 4],
    ["Builder-1", "building", false, 13, 3],
    ["Builder-1", "building", false, 31, 7],
    ["Tester-1", "testing", false, 28, 5],
    ["Lead", "testing", false, 13, 1],
    ["Reviewer", "review", false, 16, 2, 1],
    ["Tester-1", "testing", false, 30, 8],
  ],
  tools: [
    ["Read", null, 58, { 2: 5, 3: 2, 4: 3, 5: 4, 6: 3, 7: 1, 8: 9, 11: 2 }],
    ["Run Tests", null, 43, { 6: 1, 7: 1, 8: 1, 9: 2, 12: 2 }],
    ["Edit", null, 20, { 3: 2, 4: 2, 5: 3, 6: 2, 7: 2, 8: 2 }],
    ["Search", null, 17, { 2: 6, 3: 2, 4: 3, 5: 3, 8: 4, 11: 1 }],
    ["API Flow", null, 11, { 9: 2, 12: 2 }],
    ["board", "openidea", 3, { 0: 3, 1: 3, 8: 1, 9: 1, 10: 3, 11: 1, 12: 1 }],
    ["work_item", "Azure DevOps", 2, { 0: 2, 1: 2 }],
  ],
  sums: {
    "Builder-1": { cached: 89, usd: 0.91 },
    "Tester-1": { cached: 31, usd: 0.29 },
    Lead: { cached: 19, usd: 0.26 },
    Reviewer: { cached: 5, usd: 0.1 },
  },
};

const server = (name: string, used: boolean, tokens: number, builtin = false): LoadedUse => ({
  kind: "server",
  name,
  used,
  tokens,
  builtin,
});
const loadedAs = (kind: LoadedUse["kind"], name: string, used: boolean, tokens: number): LoadedUse => ({
  kind,
  name,
  used,
  tokens,
  builtin: false,
});
const loaded: LoadedUse[] = [
  server("openidea", true, 2000, true),
  server("Jira", false, 3000),
  server("Azure DevOps", true, 1000),
  server("Browser", false, 3000),
  loadedAs("skill", "pr", true, 700),
  loadedAs("skill", "verify", true, 700),
  loadedAs("skill", "review-style", false, 600),
  loadedAs("memory", "CLAUDE.md", true, 2600),
  loadedAs("memory", "Order rules", true, 900),
  loadedAs("memory", "Test data", true, 500),
  loadedAs("memory", "Table plan", false, 0),
  loadedAs("memory", "Menu photos", false, 0),
  loadedAs("plugin", "http-flows", true, 1000),
];

const add = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

function toolsOf({ tools }: Story, step: number): ToolUse[] {
  return tools.flatMap(([name, by, tokens, calls]) => {
    const here = calls[step] ?? 0;
    if (here === 0) return [];
    const returned = Math.round((here * tokens * 1000) / add(Object.values(calls)));
    return [{ name, server: by, calls: here, failed: 0, ms: here * 6000, tokens: returned }];
  });
}

function turnsOf(story: Story, done: number, running: boolean): { who: Who; turn: TurnUse }[] {
  let clock = story.start;
  const numbers: Partial<Record<Who, number>> = {};
  return story.steps.slice(0, done + (running ? 1 : 0)).map(([who, state, again, thousands, minutes, rest = 0], i) => {
    const startedMs = clock + rest * MINUTE;
    clock = startedMs + minutes * MINUTE;
    const runs = running && i === done;
    const number = (numbers[who] = (numbers[who] ?? 0) + 1);
    const { cached, usd } = story.sums[who];
    const part = thousands / add(story.steps.filter((s) => s[0] === who).map((s) => s[3]));
    const tools = toolsOf(story, i);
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

function usageOf(story: Story, done: number, running: boolean): TaskUse {
  const turns = turnsOf(story, done, running);
  const sessions = (Object.keys(TEAM) as Who[]).flatMap((who): SessionUse[] => {
    const mine = turns.filter((t) => t.who === who).map((t) => t.turn);
    if (mine.length === 0) return [];
    return [
      {
        session: `sample-${who}`,
        member: who,
        role: TEAM[who].role,
        provider: "claude",
        model: TEAM[who].model,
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
    startedMs: story.start + 3 * MINUTE,
    doneMs: null,
    costUsd: add(turns.map((t) => t.turn.costUsd ?? 0)),
    atLeast: false,
  };
}

const round: Round = {
  number: 1,
  askedMs: at("13:33"),
  readyMs: null,
  asked: ["Refuse orders after closing"],
  changed: [],
  rechecked: [],
  costUsd: null,
  quick: false,
};

/** A question of the Lead that was answered: the time in between waited for the person. */
const answered = (asked: string, answer: string): Decision => ({
  id: "own-page",
  kind: "choice",
  task: TASK,
  question: "Does the refusal get a page of its own?",
  recommendation: null,
  why: null,
  impact: [],
  options: [],
  proof: [],
  diff: null,
  blocks: [TASK],
  by: "Lead",
  askedMs: at(asked),
  state: "answered",
  answer: null,
  answeredMs: at(answer),
  revision: 1,
});

/** What all the work on #52 used: 412k tokens and $2.60, as its overview says too. */
export const lateUse = (): TaskUse => usageOf(LATER, LATER.steps.length, false);

/** `of` with what it used, sent back once. */
const withUse = (of: TaskDetail, usage: TaskUse, decisions: Decision[]): TaskDetail => ({
  ...of,
  card: { ...of.card, returns: 1, costUsd: usage.costUsd },
  rounds: [round],
  decisions,
  usage,
});

/** #52 after `done` turns, with the next one still at work when `running`. */
export function usageDetail(done: number = LATER.steps.length, running = false): TaskDetail {
  const usage = usageOf(LATER, done, running);
  if (!running) return withUse(lateOrders(), usage, [...lateOrders().decisions, answered("14:41", "14:49")]);
  return withUse(lateOrdersFailed(), usage, []);
}

/** #52 at the moment the Tester finds it wrong. */
export const failedUsageDetail = (): TaskDetail =>
  withUse(lateOrdersFailed(), usageOf(EARLIER, EARLIER.steps.length, false), [answered("14:17", "14:21")]);

const usedBy = (of: Scene, usage: TaskUse): Scene => ({
  ...of,
  tasks: { ...of.tasks, [TASK]: { ...of.tasks![TASK]!, usage } },
});

/** The Flows view, with what #52 had used by then. */
export const usedFlowScenes: Scenes = {
  Flow: () => usedBy(flowScenes.Flow!(), failedUsageDetail().usage!),
  FlowLight: () => usedBy(flowScenes.FlowLight!(), lateUse()),
};

const trace = JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans: [{ name: `Task #${TASK}` }] }] }] });

/** The board of every scene, with `detail` as its #52. */
function scene(time: string, detail: TaskDetail, dark: boolean): Scene {
  const base = workScenes.Main!().factory!;
  const waited: UsageRecord = {
    atMs: detail.usage!.startedMs!,
    kind: "wait",
    text: `#${TASK} waited for a Builder`,
    task: TASK,
    bytes: null,
  };
  return {
    factory: {
      ...base,
      cards: base.cards.map((c) => (c.id === TASK ? { ...c, ...detail.card, order: c.order } : c)),
      decisions: base.decisions.filter((d) => d.task !== TASK || detail.card.state === "needsYou"),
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
  TaskUsage: () => {
    const { tasks, flowRuns } = flowScenes.FlowLight!();
    return { ...scene("14:52", { ...usageDetail(), flows: tasks![TASK]!.flows }, true), flowRuns };
  },
  TaskUsageLight: () => scene("14:52", failedUsageDetail(), false),
  // 14 turns ended, and the Tester is at work again.
  TaskUsageRunning: () => scene("14:34", usageDetail(14, true), false),
};
