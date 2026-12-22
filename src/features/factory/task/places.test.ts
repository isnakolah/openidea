import { describe, expect, it } from "vitest";
import type { TaskDetail } from "@/platform/ipc";
import { setNow } from "../shared/format";
import { at } from "../sample/people";
import { task41, task47, task50 } from "../sample/task-others";
import { task42 } from "../sample/task42";
import { traceOf } from "./history";
import { checkState, inFolder, pictureOf, tabKey } from "./places";
import { wayOf } from "./standing";

setNow(at("11:00"));

describe("how far a task is", () => {
  const way = (detail: TaskDetail) => wayOf(detail).map((s) => s.state);

  it("goes from planned to done, one step at a time", () => {
    expect(way(task47())).toEqual(["now", "later", "later", "later"]);
    expect(way(task42("09:30"))).toEqual(["done", "now", "later", "later"]);
    expect(way(task42("10:10"))).toEqual(["done", "done", "now", "later"]);
    expect(way(task41())).toEqual(["done", "done", "done", "done"]);
  });

  it("is being built again after it came back", () => {
    expect(way(task42("10:24"))).toEqual(["done", "now", "later", "later"]);
  });

  it("waits where it stood when it asks", () => {
    expect(way(task50())).toContain("asks");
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

describe("history", () => {
  it("says what was done, in order, without who", () => {
    const trace = traceOf(task42("10:58"));
    expect(trace[0]!.text).toBe("Please implement mobile checkout using the approved layout");
    expect(trace.find((e) => e.candidate === "B" && e.who === "Builder-1")?.text).toBe("Built, try B");
    expect(trace.map((e) => e.atMs)).toEqual([...trace.map((e) => e.atMs)].sort((a, b) => a - b));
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
