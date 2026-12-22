import { describe, expect, it } from "vitest";
import { setNow } from "../shared/format";
import { at } from "../sample/people";
import { ROOT } from "../sample/task-files";
import { task41, task43Away, task47, task50 } from "../sample/task-others";
import { BRANCH, task42 } from "../sample/task42";
import { phases } from "./Conversation";
import { traceOf } from "./history";
import { offerFor } from "./offer";
import { awayBecause, checkState, inFolder, openingOf, pageOf, pictureOf, tabKey } from "./places";
import { CHUNK, earlier, including, newest, sticks } from "./window";

const on = { connected: true };
const off = { connected: false };
setNow(at("11:00"));

describe("where a task opens", () => {
  it("follows the Builder in the worktree while it is built", () => {
    expect(openingOf(task42("09:30"), on)).toEqual({
      type: "checkout",
      path: ROOT,
      target: BRANCH,
      follow: "Builder-1",
    });
  });

  it("goes to the candidate and its Tester while it is tested", () => {
    const detail = task42("10:10");
    expect(openingOf(detail, on)).toMatchObject({ type: "checkout", follow: "Tester-1" });
    expect(pageOf(detail, on)).toBe("candidate");
  });

  it("opens a page without leaving this checkout for the others", () => {
    for (const detail of [task47(), task41(), task50()]) expect(openingOf(detail, on)).toEqual({ type: "page" });
    expect([task47(), task41(), task50()].map((d) => pageOf(d, on))).toEqual(["brief", "done", "decision"]);
  });

  it("shows what the Tester saw when it came back", () => {
    expect(pageOf(task42("10:24"), on)).toBe("returned");
  });

  it("stays here and says why when the place can't be reached", () => {
    const away = task43Away();
    expect(openingOf(away, off)).toEqual({ type: "page" });
    expect([awayBecause(away, off), pageOf(away, off)]).toEqual(["host", "away"]);
    const gone = { ...away, workspace: { ...away.workspace, state: "reclaimed" as const, path: null } };
    expect([awayBecause(gone, on), pageOf(gone, on)]).toEqual(["reclaimed", "away"]);
  });
});

describe("candidates", () => {
  it("does not lend one candidate's result to another", () => {
    const [, second] = task42("10:14").checks;
    expect([checkState(second!, "A"), checkState(second!, "B")]).toEqual(["failed", "notRun"]);
  });

  it("finds the picture of the one asked for", () => {
    const detail = task42("10:58");
    expect([pictureOf(detail, "A")?.digest, pictureOf(detail, "B")?.digest]).toEqual(["checkout-a", "checkout-b"]);
  });

  it("has one tab for each comparison", () => {
    const tab = { task: 42, view: "changes" as const, letter: "B" };
    expect(tabKey({ ...tab, against: "A" })).not.toBe(tabKey({ ...tab, against: null }));
  });
});

describe("the offer to go along", () => {
  it("comes when the task moves on, not when it is opened", () => {
    const testing = task42("09:59");
    expect(offerFor(undefined, testing)).toBeNull();
    expect(offerFor(testing, testing)).toBeNull();
    expect(offerFor(task42("09:30"), testing)).toEqual({
      task: 42,
      state: "testing",
      member: "Tester-1",
      candidate: "A",
    });
    expect(offerFor(task42("10:55"), task42("10:58"))).toBeNull();
  });
});

describe("history", () => {
  it("says who did what, with what it left behind", () => {
    const trace = traceOf(task42("10:58"));
    expect(trace[0]!.text).toBe("Lead asked Builder 1: Please implement mobile checkout using the approved layout");
    expect(trace.find((e) => e.candidate === "B" && e.who === "Builder-1")?.text).toBe(
      "Builder 1 handed over candidate B",
    );
    expect(trace.map((e) => e.atMs)).toEqual([...trace.map((e) => e.atMs)].sort((a, b) => a - b));
  });

  it("adds up building, testing and merging to the whole time", () => {
    const parts = phases(task42("10:58"));
    expect(parts.map((p) => [p.phase, p.ms / 60_000])).toEqual([
      ["building", 46],
      ["testing", 18],
      ["building", 25],
      ["testing", 14],
      ["merging", 3],
    ]);
  });
});

describe("protected files", () => {
  it("covers a file and everything under a folder", () => {
    expect(inFolder("src/payments/rules/hold.ts", "src/payments/rules/**")).toBe(true);
    expect(inFolder("src/payments/rules.ts", "src/payments/rules/**")).toBe(false);
    expect(inFolder("a.ts", "a.ts")).toBe(true);
  });

  it("reads a pattern as the factory does", () => {
    const covered: [string, string][] = [
      ["src/pay/card.ts", "src/pay"],
      ["src/pay/card.ts", "./src/pay/"],
      ["src/pay/card.ts", "src/*/card.ts"],
      ["src/pay/deep/card.test.ts", "**/*.test.ts"],
      ["card.test.ts", "**/*.test.ts"],
      ["db/001.sql", "db/00?.{sql,txt}"],
      ["src/a.ts", "src/[ab].ts"],
    ];
    for (const [file, pattern] of covered) expect(inFolder(file, pattern), pattern).toBe(true);
    const open: [string, string][] = [
      ["src/payments.ts", "src/pay"],
      ["src/pay/deep/card.ts", "src/*/card.ts"],
      ["src/c.ts", "src/[ab].ts"],
      ["srcXa.ts", "src.a.ts"],
    ];
    for (const [file, pattern] of open) expect(inFolder(file, pattern), pattern).toBe(false);
  });
});

describe("a long conversation", () => {
  it("opens on the newest and brings the ones before on demand", () => {
    const shown = newest(1_000);
    expect(shown.from).toBe(1_000 - CHUNK);
    expect(earlier(shown).from).toBe(1_000 - 2 * CHUNK);
    expect(including(shown, 100).from).toBe(90);
    expect(including(shown, 990)).toBe(shown);
  });

  it("goes along only at the end and while nothing is written", () => {
    expect([sticks(true, false), sticks(true, true), sticks(false, false)]).toEqual([true, false, false]);
  });
});
