// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SAMPLES } from "./samples";
import { scoreOf, table, worse, type FlowScore } from "./score";

const good: FlowScore = { found: 1, firstTry: 0.8, falseAlarms: 0, secondsPerFlow: 60, tokensPerFlow: 20_000 };

describe("the score of built flows", () => {
  it("counts per flow and per planted bug", () => {
    const counted = { bugs: 6, found: 5, proposed: 4, firstTry: 3, alarms: 1, ms: 240_000, tokens: 80_000 };
    expect(scoreOf(counted)).toEqual({ ...good, found: 0.83, firstTry: 0.75, falseAlarms: 0.25 });
  });

  it("is zero, not an error, when nothing was built", () => {
    const none = { bugs: 6, found: 0, proposed: 0, firstTry: 0, alarms: 0, ms: 5000, tokens: 100 };
    expect(scoreOf(none)).toMatchObject({ found: 0, firstTry: 0 });
  });

  it("gets worse by more than one run differs from the next", () => {
    expect(worse({ a: good }, { a: { ...good, found: 0.92, secondsPerFlow: 80 } })).toEqual([]);
    expect(worse({ a: good }, { a: { ...good, found: 0.5 } })).toEqual(["Planted bugs found: 50%, was 100%"]);
    expect(worse({ a: good }, { a: { ...good, falseAlarms: 0.2, tokensPerFlow: 50_000 } })).toEqual([
      "False alarms: 20%, was 0%",
      "Tokens per flow: 50000, was 20000",
    ]);
  });

  it("compares only the samples both runs had", () => {
    expect(worse({ a: good, b: { ...good, found: 0 } }, { a: good })).toEqual([]);
    expect(worse({ b: good }, { a: good })).toHaveLength(1);
  });

  it("is a table with a row per API", () => {
    expect(table({ aspnet: good }).split("\n")[2]).toBe("| aspnet | 100% | 80% | 0% | 60 s | 20000 |");
  });
});

describe.each(SAMPLES)("the $id sample", ({ dir, bugs }) => {
  it.each(bugs)("can have its bug planted: $what", ({ file, find, replace }) => {
    const path = join(dir, file);
    expect(existsSync(path)).toBe(true);
    const text = readFileSync(path, "utf8");
    expect(text.split(find)).toHaveLength(2);
    expect(text.replace(find, replace)).not.toBe(text);
  });
});
