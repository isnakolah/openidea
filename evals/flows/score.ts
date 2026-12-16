/** How well Claude builds flows, and whether that got worse. */

export interface FlowScore {
  /** Planted bugs at least one flow noticed, 0–1. */
  found: number;
  /** Flows that were good the first time they were proposed, 0–1. */
  firstTry: number;
  /** Flows that fail though the API is right, 0–1. */
  falseAlarms: number;
  secondsPerFlow: number;
  tokensPerFlow: number;
}
export type Scores = Record<string, FlowScore>;

/** What one sample's run counted. */
export interface Counted {
  bugs: number;
  found: number;
  proposed: number;
  firstTry: number;
  alarms: number;
  ms: number;
  tokens: number;
}

const round = (n: number) => Math.round(n * 100) / 100;

export function scoreOf(c: Counted): FlowScore {
  const flows = Math.max(1, c.proposed);
  return {
    found: round(c.found / Math.max(1, c.bugs)),
    firstTry: round(c.firstTry / flows),
    falseAlarms: round(c.alarms / flows),
    secondsPerFlow: Math.round(c.ms / 1000 / flows),
    tokensPerFlow: Math.round(c.tokens / flows),
  };
}

const average = (scores: Scores, of: keyof FlowScore) => {
  const all = Object.values(scores);
  return all.reduce((n, s) => n + s[of], 0) / Math.max(1, all.length);
};

/** One run differs from the next, so only a change bigger than this counts. */
const SLACK = { found: 0.1, firstTry: 0.15, falseAlarms: 0.05, cost: 0.5 };

/** Why `now` is worse than `before`, over the samples both have; empty when it isn't. */
export function worse(before: Scores, now: Scores): string[] {
  const both = Object.keys(before).filter((k) => now[k]);
  if (!both.length) return ["No sample was tested that the saved score has."];
  const only = (s: Scores): Scores => Object.fromEntries(both.map((k) => [k, s[k]!]));
  const [was, is] = [only(before), only(now)];
  const percent = (n: number) => `${Math.round(n * 100)}%`;
  const out: string[] = [];
  const compare = (
    of: keyof FlowScore,
    name: string,
    bad: (a: number, b: number) => boolean,
    show: (n: number) => string,
  ) => {
    const [a, b] = [average(was, of), average(is, of)];
    if (bad(a, b)) out.push(`${name}: ${show(b)}, was ${show(a)}`);
  };
  compare("found", "Planted bugs found", (a, b) => b < a - SLACK.found, percent);
  compare("firstTry", "Good on the first try", (a, b) => b < a - SLACK.firstTry, percent);
  compare("falseAlarms", "False alarms", (a, b) => b > a + SLACK.falseAlarms, percent);
  compare(
    "secondsPerFlow",
    "Time per flow",
    (a, b) => b > a * (1 + SLACK.cost),
    (n) => `${Math.round(n)} s`,
  );
  compare(
    "tokensPerFlow",
    "Tokens per flow",
    (a, b) => b > a * (1 + SLACK.cost),
    (n) => String(Math.round(n)),
  );
  return out;
}

export function table(scores: Scores): string {
  const percent = (n: number) => `${Math.round(n * 100)}%`;
  return [
    "| API | Planted bugs found | Good on the first try | False alarms | Time per flow | Tokens per flow |",
    "| --- | --- | --- | --- | --- | --- |",
    ...Object.entries(scores).map(
      ([id, s]) =>
        `| ${id} | ${percent(s.found)} | ${percent(s.firstTry)} | ${percent(s.falseAlarms)} | ${s.secondsPerFlow} s | ${s.tokensPerFlow} |`,
    ),
  ].join("\n");
}
