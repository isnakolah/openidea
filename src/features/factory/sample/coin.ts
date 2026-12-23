/** Task #7 of Coin Run, Score 10 per coin: from candidate A to a restored version, with the clips its Tester recorded. */
import type { Decision, FactorySnapshot, Message, Round, TaskCard, TaskDetail, Version } from "@/platform/ipc";
import { at, busy, member } from "./people";
import { coinCard, coinRun, decision } from "./table";
import { candidate, checksOf, delivery, detailOf, event, proof, say } from "./task-parts";
import { ROOT } from "./task-files";

const BRANCH = "factory/7-score-per-coin";
export const CHECKS = [
  "The first coin gives 10",
  "Collect 3 coins: score should be 30",
  "A restart sets the score back to 0",
];
export const TESTER_SESSION = "sample-coin-tester";

export const coinFiles: Record<string, string> = {
  "Coin.cs": `using Godot;

/// <summary>Gives its worth to whoever touches it, once.</summary>
public partial class Coin : Area2D
{
    [Signal] public delegate void CollectedEventHandler();

    public override void _Ready() => BodyEntered += _ => Collect();

    private void Collect()
    {
        EmitSignal(SignalName.Collected);
        QueueFree();
    }
}
`,
  "ScoreKeeper.cs": `/// <summary>What the player has earned.</summary>
public class ScoreKeeper
{
    public const int PerCoin = 10;

    public int Score { get; private set; }

    public void Collect() => Score += PerCoin;
}
`,
};

// ---------------------------------------------------------------------------------------------
// The game, drawn

interface Look {
  width: number;
  height: number;
  score: number;
  /** Coins the player has. */
  taken: 0 | 1 | 2 | 3;
  perCoin?: number;
  /** Round 2's smaller gap. */
  near?: boolean;
  /** What each coin gave, as the game shows it for a moment. */
  gave?: number[];
}

const COINS = [
  [28, 46],
  [39, 32],
  [50, 46],
] as const;
/** Where the player stands after each coin: from the left and from the bottom, in percent. */
const PLAYER = [
  [14, 22],
  [32, 42],
  [43, 60],
  [59, 56],
] as const;

/** One frame of Coin Run, as the address of an SVG. */
export function coinPicture({ width: w, height: h, score, taken, perCoin = 10, near, gave = [] }: Look): string {
  const x = (percent: number) => (w * percent) / 100;
  const y = (percent: number) => (h * percent) / 100;
  const platform = (left: number, top: number, wide: number) =>
    `<rect x="${x(left)}" y="${y(top)}" width="${x(wide)}" height="14" rx="2" fill="#7a5230"/><rect x="${x(left)}" y="${y(top)}" width="${x(wide)}" height="5" rx="2" fill="#7fbf4d"/>`;
  const label = (text: string, left: number, top: number, wide: number) =>
    `<rect x="${left}" y="${top}" width="${wide}" height="26" rx="6" fill="#000" fill-opacity=".6"/><text x="${left + 10}" y="${top + 17.5}" fill="#fff">${text}</text>`;
  const [left, bottom] = PLAYER[taken];
  const ground = h * 0.78;
  const per = `${perCoin} per coin`;
  const text = `Score ${score}`;
  const wide = (words: string) => words.length * 7.8 + 20;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="ui-monospace, Menlo, monospace" font-size="13" font-weight="600">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd0f0"/><stop offset=".7" stop-color="#cfeefa"/></linearGradient>
<pattern id="g" width="72" height="8" patternUnits="userSpaceOnUse"><rect width="36" height="8" fill="#5b8c3a"/><rect x="36" width="36" height="8" fill="#55843a"/></pattern></defs>
<rect width="${w}" height="${h}" fill="url(#s)"/><rect y="${ground}" width="${w}" height="${h - ground}" fill="url(#g)"/><rect y="${ground}" width="${w}" height="6" fill="#7fbf4d"/>
${platform(24, 58, 20)}${near ? platform(49, 44, 23) : platform(54, 44, 18)}
${COINS.slice(taken)
  .map(
    ([cx, cy]) =>
      `<circle cx="${x(cx) + 8}" cy="${y(cy) + 8}" r="6.5" fill="#f6c945" stroke="#d9a514" stroke-width="3"/>`,
  )
  .join("")}
${gave
  .map((points, i) => {
    const [cx, cy] = COINS[i]!;
    const words = `+${points}`;
    return `<rect x="${x(cx)}" y="${y(cy)}" width="${words.length * 7 + 11}" height="17" rx="4" fill="${points === perCoin ? "#2e7d4f" : "#b9404b"}"/><text x="${x(cx) + 6}" y="${y(cy) + 12.5}" font-size="11" fill="#fff">${words}</text>`;
  })
  .join("")}
<rect x="${x(left)}" y="${h - y(bottom) - 28}" width="22" height="28" rx="4" fill="#d6453d"/><rect x="${x(left)}" y="${h - y(bottom) - 8}" width="22" height="8" rx="3" fill="#a6322c"/>
${label(text, 14, 12, wide(text))}${label(per, w - 14 - wide(per), 12, wide(per))}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const COIN_MS = [3080, 7280, 11_760];
const LENGTH_MS = 14_000;

type Outcome = "passed" | "failed";

/** The clip the Tester's play test records: three coins, one picture after each. */
function clip(
  name: string,
  gave: number[],
  look: Pick<Look, "width" | "height" | "near" | "perCoin">,
  labels: (i: number) => string,
): string {
  const perCoin = look.perCoin ?? 10;
  const sum = (n: number) => gave.slice(0, n).reduce((a, b) => a + b, 0);
  const total = sum(3);
  const second: Outcome = total === perCoin * 3 ? "passed" : "failed";
  const frame = (taken: 0 | 1 | 2 | 3) =>
    coinPicture({ ...look, score: sum(taken), taken, gave: look.near === undefined ? gave.slice(0, taken) : [] });
  return JSON.stringify({
    name,
    width: look.width,
    height: look.height,
    durationMs: LENGTH_MS,
    frames: [{ ms: 0, jpg: frame(0) }, ...COIN_MS.map((ms, i) => ({ ms, jpg: frame((i + 1) as 1 | 2 | 3) }))],
    marks: [
      ...COIN_MS.map((ms, i) => ({ ms, label: labels(i), ok: gave[i] === perCoin ? null : false })),
      ...(second === "failed"
        ? [{ ms: 12_000, label: `${total}, expected ${perCoin * 3}`, ok: false }]
        : [{ ms: 12_000, label: `${total} expected`, ok: null }]),
    ],
    input: [{ at: 0, key: "KeyD", for: 720 }],
    checks: [
      { check: CHECKS[0], outcome: "passed", note: "" },
      {
        check: CHECKS[1],
        outcome: second,
        note: second === "passed" ? String(total) : `${total}, expected ${perCoin * 3}`,
      },
      { check: CHECKS[2], outcome: "passed", note: "" },
    ],
  });
}

const plus = (gave: number[]) => (i: number) => `+${gave[i]}`;
const nth = (i: number) => `Coin ${i + 1}`;

/** Clips by proof digest, drawn for the size the screen gives them. */
export function coinClips(size: { width: number; height: number }, round?: boolean): Record<string, string> {
  const ten = [10, 10, 10];
  return {
    "coin-a": clip("Three coins, score 12", [10, 1, 1], size, plus([10, 1, 1])),
    "coin-b": clip("Three coins, score 30", ten, { ...size, ...(round && { near: false }) }, round ? nth : plus(ten)),
    "coin-c": clip("Three coins, score 60", [20, 20, 20], { ...size, near: true, perCoin: 20 }, nth),
  };
}

const clipA = proof("coin-a", "recording", "Three coins, score 12", "0:14 · fails at 0:12", 12_000);
const clipB = proof("coin-b", "recording", "Three coins, score 30", "0:14 · candidate B");
const clipC = proof("coin-c", "recording", "Three coins, score 60", "0:14 · candidate C");

// ---------------------------------------------------------------------------------------------
// The task

const BUILDER = "sample-coin-builder";
const worked = (session: string, summary: string, minutes: number) => ({
  session,
  summary,
  durationMs: minutes * 60_000,
});

const pinOn = (target: string, x: number, y: number, state: "open" | "answered" | "resolved") => ({
  surface: "clip",
  x,
  y,
  target,
  version: 3,
  momentMs: 12_000,
  still: null,
  state,
});

const talk: [string, Message][] = (
  [
    say("c1", "Lead", "14:02", "@Builder-1 Please make every coin worth 10. Show the score at the top left.", {
      deliveries: [delivery("Builder-1", "Builder-1", "answered", "14:02")],
    }),
    say("c2", "Builder-1", "14:14", "@Tester Candidate A is ready. Please collect the coins and check the score.", {
      kind: "handoff",
      candidate: "A",
      round: 1,
      trail: worked(BUILDER, "Builder 1 worked 12 min · Edited 2 files · Ran 5 commands", 12),
      deliveries: [delivery("Tester", "Tester-1", "pickedUp", "14:15", { reason: "the only Tester" })],
    }),
    event("c3", "14:15", "**Moved to Testing**"),
    say("c4", "Tester-1", "14:17", "Check 1 passed: the first coin gave 10. I am collecting the other two now."),
    say(
      "c5",
      "Tester-1",
      "14:19",
      "Two of three passed. @Builder-1 The first coin gives 10, the next ones give 1. After three coins the score is 12.",
      {
        kind: "result",
        candidate: "A",
        proof: [clipA],
        deliveries: [delivery("Builder-1", "Builder-1", "answered", "14:20", { reason: "after a step on #9" })],
      },
    ),
    event("c6", "14:20", "**Moved back to Building** · sent back once"),
    say(
      "c7",
      "Builder-1",
      "14:26",
      "@Tester-1 Candidate B is ready. Only the first coin used the new value. Now every coin does.",
      {
        kind: "handoff",
        candidate: "B",
        round: 1,
        trail: worked(BUILDER, "Builder 1 worked 5 min · Edited 1 file · Ran 3 commands", 5),
        deliveries: [delivery("Tester-1", "Tester-1", "answered", "14:26")],
      },
    ),
    say("c8", "Tester-1", "14:30", "Three of three passed. Three coins, score 30.", {
      kind: "result",
      candidate: "B",
      proof: [clipB],
    }),
    event("c9", "14:31", "**Version 3** · moved to Done", { kind: "landed" }),
    event("c10", "14:40", "**Round 2** · started from your comment", { kind: "round", round: 2 }),
    say("c11", "You", "14:40", "Make it 20 per coin", { round: 2, pin: pinOn("the score", 0.109, 0.018, "answered") }),
    say("c12", "Builder-1", "14:41", "I am on it. Three coins will then give 60.", { replyTo: "c11" }),
    say("c13", "You", "14:42", "This gap is too wide", { round: 2, pin: pinOn("a platform", 0.54, 0.455, "answered") }),
    say("c14", "Builder-1", "14:44", "@Tester-1 Candidate C is ready. Coins give 20 and the gap is half as wide.", {
      kind: "handoff",
      candidate: "C",
      round: 2,
      trail: worked(BUILDER, "Builder 1 worked 3 min · Edited 2 files · Ran 4 commands", 3),
      deliveries: [delivery("Tester-1", "Tester-1", "answered", "14:44")],
    }),
    say("c15", "Tester-1", "14:46", "Both comments are done. Three coins give 60, and the gap is easy to jump.", {
      kind: "result",
      candidate: "C",
      round: 2,
      proof: [clipC],
    }),
    say("c16", "You", "14:47", "Keep"),
    event("c17", "14:47", "**Version 4** · 20 per coin", { kind: "landed" }),
    say("c18", "You", "15:05", "20 makes the level too easy. Go back to 10 per coin."),
    event("c19", "15:06", "**Version 5** · same as Version 3", { kind: "landed" }),
    say("c20", "Tester-1", "15:07", "Three of three passed on Version 5. Three coins, score 30.", {
      proof: [{ ...clipB, detail: "0:14 · Version 5" }],
    }),
    say(
      "c21",
      "Lead",
      "15:07",
      "The smaller gap was part of round 2, so it went back too. If you want it with 10 per coin, say so and it becomes round 3.",
    ),
  ] as Message[]
).map((m) => [m.id, m]);

/** The conversation up to a message. */
const until = (id: string) => talk.slice(0, talk.findIndex(([known]) => known === id) + 1).map(([, m]) => m);

const A = candidate("A", 1, "4d7e1b2", "Builder-1", "14:14", 2, 24, 3);
const B = candidate("B", 1, "9c03af5", "Builder-1", "14:26", 1, 2, 2);
const C = candidate("C", 2, "e51b88c", "Builder-1", "14:44", 2, 6, 4);
const roundOne: Round = {
  number: 1,
  askedMs: at("14:02"),
  readyMs: at("14:30"),
  asked: [],
  changed: [],
  rechecked: [],
  costUsd: 0.7,
  quick: false,
};
const roundTwo: Round = {
  number: 2,
  askedMs: at("14:40"),
  readyMs: at("14:46"),
  asked: ["Make it 20 per coin", "This gap is too wide"],
  changed: [
    { what: "Score per coin", before: "10", after: "20" },
    { what: "Score after 3 coins", before: "30", after: "60" },
    { what: "Gap to the second platform", before: "Wide", after: "Half as wide" },
  ],
  rechecked: CHECKS,
  costUsd: 0.3,
  quick: true,
};

const people = (testing: boolean) => [
  member("lead", null, { state: "working", activity: "watching all tasks" }),
  member("builder", 1, { ...busy(9, "Moving platform", "14:15"), session: BUILDER }),
  member("tester", 1, { ...(testing && busy(7, "Score 10 per coin", "14:15")), session: TESTER_SESSION }),
];

const task7 = (last: string, card: Partial<TaskCard>, over: Partial<TaskDetail>): TaskDetail =>
  detailOf(coinCard(7, { sinceMs: at("14:15"), ...card }), {
    goal: "Every coin gives 10 points, and the player sees the score.",
    people: people(card.state === "testing"),
    messages: until(last),
    workspace: { state: "ready", path: ROOT, branch: BRANCH, note: null, running: "game" },
    ...over,
  });

const allPassed = checksOf(CHECKS, ["passed", "passed", "passed"], "B", { 1: { note: "30", proof: [clipB] } });
const version3 = {
  version: 3,
  commit: B.commit,
  branch: "main",
  atMs: at("14:31"),
  candidate: "B",
  rechecked: 3,
  unsteady: [],
  suitePassed: null,
  suiteTotal: null,
  recoveryKept: true,
};
const returnedA = { ...A, state: "returned" as const };
const landedB = { ...B, state: "integrated" as const };

export const coinTesting = () =>
  task7(
    "c4",
    { state: "testing", candidate: "A", checksPassed: 1, line: "Candidate A. Collecting three coins now." },
    {
      checks: checksOf(CHECKS, ["passed", "running"], "A", { 1: { note: "1 of 3 coins" } }),
      candidates: [A],
      rounds: [{ ...roundOne, readyMs: null }],
    },
  );

export const coinDone = (last = "c9", rounds: Round[] = [roundOne]) =>
  task7(
    last,
    { state: "done", candidate: "B", version: 3, checksPassed: 3, returns: 1, costUsd: 0.7, sinceMs: at("14:31") },
    { checks: allPassed, candidates: [returnedA, landedB], rounds, landing: version3, timeMs: 29 * 60_000 },
  );

/** Round 2 has begun with the first comment. */
export const coinCommented = (): TaskDetail =>
  coinDone("c12", [roundOne, { ...roundTwo, readyMs: null, changed: [], costUsd: null }]);

export const keepTwenty: Decision = decision("d7", "Keep 20 per coin as Version 4?", at("14:46"), {
  kind: "result",
  task: 7,
  why: "Stop ends round 2 and leaves Version 3 as it is.",
  options: [
    { id: "keep", label: "Keep", detail: null, recommended: true },
    { id: "changes", label: "Ask for Changes", detail: null, recommended: false },
    { id: "stop", label: "Stop", detail: null, recommended: false },
  ],
  proof: [clipC],
  by: "Tester-1",
});

export const coinRound = () =>
  task7(
    "c15",
    { state: "needsYou", candidate: "C", checksPassed: 3, sinceMs: at("14:46") },
    {
      checks: checksOf(CHECKS, ["passed", "passed", "passed"], "C", { 1: { note: "60", proof: [clipC] } }),
      candidates: [returnedA, landedB, { ...C, state: "passed" }],
      rounds: [roundOne, roundTwo],
      landing: version3,
      decisions: [keepTwenty],
    },
  );

export const coinRestored = () =>
  task7(
    "c21",
    { state: "done", candidate: "C", version: 5, checksPassed: 3, returns: 1, costUsd: 1, sinceMs: at("15:06") },
    {
      checks: allPassed,
      candidates: [returnedA, landedB, { ...C, state: "integrated" }],
      rounds: [roundOne, roundTwo],
      landing: { ...version3, version: 4, commit: C.commit, candidate: "C", atMs: at("14:47") },
    },
  );

const version = (
  number: number,
  task: number,
  title: string,
  commit: string,
  time: number,
  over: Partial<Version> = {},
): Version => ({
  number,
  task,
  title,
  commit,
  atMs: time,
  current: false,
  playable: true,
  restores: null,
  neededBy: [],
  ...over,
});

const VERSIONS = [
  version(5, 7, "10 per coin again. The same game as Version 3.", "71f2c0d", at("15:06"), { restores: 3 }),
  version(4, 7, "20 per coin, smaller gap", C.commit, at("14:47")),
  version(3, 7, "10 per coin", B.commit, at("14:31")),
  version(2, 5, "Player movement", "a41c77e", at("11:20")),
  version(1, 3, "First level you can walk through", "09be1d2", at("17:30", -1)),
];

/** Coin Run with #7 as `detail` has it, and versions up to `newest`. */
export function coinRunWith(
  detail: TaskDetail,
  time: string,
  newest: number,
  over: Partial<FactorySnapshot> = {},
): FactorySnapshot {
  const base = coinRun();
  return {
    ...base,
    host: { ...base.host, asOfMs: at(time) },
    cards: base.cards.map((c) => (c.id === 7 ? detail.card : c)),
    members: detail.people,
    versions: VERSIONS.filter((v) => v.number <= newest).map((v) => ({ ...v, current: v.number === newest })),
    decisions: detail.decisions,
    ...over,
  };
}
