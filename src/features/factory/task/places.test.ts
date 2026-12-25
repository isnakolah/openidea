import { describe, expect, it } from "vitest";
import { setLocale } from "@/platform/i18n";
import type { PullRequest, TaskCheck, TaskDetail, TaskHold } from "@/platform/ipc";
import { setNow } from "../shared/format";
import { at } from "../sample/people";
import { tableForTwo } from "../sample/table";
import { task41, task47 } from "../sample/task-others";
import { proof } from "../sample/task-parts";
import { task42 } from "../sample/task42";
import { checkState, inFolder, pictureOf, tabKey, tabOf, taskInput, TICKET_KIND, ticketInput } from "./places";
import { didFor, facesOf, isStuck, stageOf, troubleOf, worksOf } from "./standing";

setNow(at("11:00"));

it("reads a tab saved on the Live view of before as the overview", () => {
  expect(tabOf({ data: { task: 42, view: "live" } })).toEqual({ task: 42, view: "place" });
  const { data } = taskInput({ task: 42, view: "links" });
  expect(tabOf({ data })).toBe(data);
});

describe("where a task is", () => {
  const review = { state: "open" } as PullRequest;
  const asking = (detail: TaskDetail, over: Partial<TaskDetail["card"]> = {}): TaskDetail => ({
    ...detail,
    card: { ...detail.card, state: "needsYou", ...over },
  });

  it("is its column of the board", () => {
    const stages = [task47(), task42("09:30"), task42("10:10"), task42("10:24"), task41()].map(stageOf);
    expect(stages).toEqual(["planned", "building", "testing", "building", "done"]);
  });

  it("is where it stopped when it asks", () => {
    expect(stageOf(asking(task47()))).toBe("planned");
    expect(stageOf(asking(task42("09:30")))).toBe("building");
    expect(stageOf(asking(task42("10:10")))).toBe("testing");
    expect(stageOf(asking(task42("10:58"), { pullRequest: review }))).toBe("review");
    // The record of its way knows better than what there is of it.
    const moves = (["planned", "building", "testing", "review", "needsYou"] as const).map((state) => ({
      state,
      atMs: 0,
    }));
    expect(stageOf({ ...asking(task47()), moves })).toBe("review");
  });
});

describe("what keeps a task", () => {
  const factory = tableForTwo();
  const hold = (reason: TaskHold["reason"]) => ({ reason, text: "Why.", sinceMs: at("10:20") });
  const conflict = { branch: "main", files: ["a.ts"], atMs: at("10:20") };
  const silence = { member: "Tester-1", sinceMs: at("10:20"), restarts: 0 };
  const troubled = (over: Partial<TaskDetail>, card: Partial<TaskDetail["card"]> = {}) => {
    const detail = task42("10:10");
    return troubleOf({ ...detail, ...over, card: { ...detail.card, ...card } }, factory);
  };

  it("is nothing while it goes on by itself, also when it waits for its turn", () => {
    expect(troubled({})).toBeNull();
    expect(troubled({}, { hold: hold("capacity") })).toBeNull();
  });

  it("is what the person can do something about, the most urgent first", () => {
    expect(troubled({ silence })).toMatchObject({ kind: "silent", role: "tester" });
    expect(troubled({ silence }, { hold: hold("failedRestarts") })).toMatchObject({ kind: "held" });
    expect(troubled({ silence, conflict }, { hold: hold("blocked") })).toMatchObject({ kind: "merge" });
    const away = { ...factory, host: { ...factory.host, connected: false } };
    expect(troubleOf({ ...task42("10:10"), conflict }, away)).toEqual({ kind: "offline", host: "atlas" });
  });

  it("is being stuck when nobody works on it although somebody should", () => {
    expect(isStuck(troubled({ silence }))).toBe(true);
    expect(isStuck(troubled({}, { hold: hold("failedRestarts") }))).toBe(true);
    expect(isStuck(troubled({}, { hold: hold("setAside") }))).toBe(false);
    expect(isStuck(troubled({ conflict }))).toBe(false);
  });
});

describe("what was done for a check", () => {
  const factory = tableForTwo();
  const done = (detail: TaskDetail, i: number) => didFor(detail.checks[i]!, detail, factory);

  it("is who built it and how it went, with what each opens", () => {
    const lines = done(task42("10:24"), 1);
    expect(lines.map((d) => d.role)).toEqual(["builder", "tester", "tester"]);
    expect(lines[0]).toMatchObject({ text: "Built in try A", opens: { candidate: "A" } });
    expect(lines[1]!.opens).toHaveProperty("proof");
    expect(lines[2]!.text).toContain("sits on top of Pay");
    expect(lines[2]!.opens).toEqual({ check: "check-2" });
  });

  it("is nothing before it was tried", () => {
    expect(done(task42("09:30"), 0)).toEqual([]);
  });

  it("names its test, or why there is none", () => {
    const detail = task42("10:24");
    const [first, ...rest] = detail.checks;
    const tested = (over: Partial<TaskCheck>) => done({ ...detail, checks: [{ ...first!, ...over }, ...rest] }, 0)[1];
    expect(tested({ test: "checkout.test.ts" })).toMatchObject({ role: "builder", text: "Its test: checkout.test.ts" });
    expect(tested({ untested: "A matter of taste" })!.text).toContain("A matter of taste");
  });

  it("names what was recorded in the person's language", async () => {
    const detail = task42("10:24");
    const played = proof("p-did", "log", "Play tests on the merged result");
    await setLocale("zh");
    try {
      const lines = done({ ...detail, checks: [{ ...detail.checks[1]!, proof: [played] }] }, 0);
      expect(lines.find((d) => d.key === "p-did")!.text).toBe("对合并结果的试玩测试");
    } finally {
      await setLocale("en");
    }
  });

  it("says what a call answered instead of what it should", () => {
    const detail = task42("10:24");
    const failed = (note: string, expected: string) =>
      done({ ...detail, checks: [{ ...detail.checks[1]!, note, expected }] }, 0).at(-1)!.text;
    expect(failed("201 Created", "409 Conflict")).toBe("Got 201, expected 409. Sent back to the Builder");
    expect(failed("The button is hidden", "It shows")).toBe("The button is hidden");
  });

  it("shows the faces of those who did something for it alone, at the time it was tried", () => {
    const detail = task42("10:24");
    const did = (over: Partial<TaskCheck>) => done({ ...detail, checks: [{ ...detail.checks[1]!, ...over }] }, 0);
    expect(facesOf(did({}))).toEqual(["tester"]);
    expect(facesOf(did({ test: "checkout.test.ts" }))).toEqual(["builder", "tester"]);
    expect(did({ atMs: at("10:02") }).at(-1)!.atMs).toBe(at("10:02"));
  });

  it("counts for the try that is there now", () => {
    expect(worksOf(task42("10:24")).map((w) => w.state)).toContain("failed");
    expect(worksOf(task42("10:41")).map((w) => w.state)).not.toContain("failed");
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
});

describe("the tab of a task", () => {
  it("is one, whatever it shows", () => {
    expect(tabKey({ task: 42, view: "changes" })).toBe(tabKey({ task: 42, view: "place" }));
    expect(tabKey({ task: 42, view: "place" })).not.toBe(tabKey({ task: 41, view: "place" }));
  });

  it("of a ticket without a card is named by its key", () => {
    expect(ticketInput("CRT-820")).toEqual({
      kind: TICKET_KIND,
      key: "factory.ticket:CRT-820",
      data: { key: "CRT-820" },
    });
  });

  it("is one for each proof of no task", () => {
    const [a, b] = [proof("a", "log", "A"), proof("b", "log", "B")];
    expect(tabKey({ task: 0, view: "proof", proof: a })).not.toBe(tabKey({ task: 0, view: "proof", proof: b }));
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
