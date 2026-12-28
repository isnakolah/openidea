import { beforeEach, describe, expect, it } from "vitest";
import { setLocale, tx } from "@/platform/i18n";
import { card, tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { did, doing, notKept, said } from "./sentences";
import { running, step } from "./testing";
import type { StepVerb, WorkStep } from "./types";

beforeEach(() =>
  useFactory.setState({ factory: tableForTwo({ cards: [card(57, { ticket: "ORD-820" })], setAside: [] }) }),
);

/** With an object where the verb has one. */
const BOTH: Record<StepVerb, [Partial<WorkStep>, string, string]> = {
  read: [{}, "Reads OrderService.cs", "Read OrderService.cs"],
  edit: [{}, "Edits OrderService.cs", "Edited OrderService.cs"],
  write: [{}, "Writes OrderService.cs", "Wrote OrderService.cs"],
  delete: [{}, "Deletes OrderService.cs", "Deleted OrderService.cs"],
  run: [{ object: "shop order" }, "Runs shop order", "Ran shop order"],
  test: [{ object: "dotnet test" }, "Runs the tests", "Ran the tests"],
  check: [{ object: null }, "Checks the criteria", "Checked the criteria"],
  build: [{ object: null }, "Builds the project", "Built the project"],
  open: [{ object: "localhost:5174" }, "Opens localhost:5174", "Opened localhost:5174"],
  look: [{ object: null }, "Looks around", "Looked around"],
  sort: [{ object: null }, "Sorts the changes", "Sorted the changes"],
  commit: [{ object: null, count: 1 }, "Commits the changes", "Made 1 commit"],
  review: [{}, "Reviews OrderService.cs", "Reviewed OrderService.cs"],
  note: [{}, "Writes a note on OrderService.cs", "Left a note on OrderService.cs"],
  plan: [{ object: "#57" }, "Plans ORD-820", "Planned ORD-820"],
  assign: [{ object: "#57" }, "Hands out ORD-820", "Handed out ORD-820"],
  ask: [{ object: null }, "Asks you", "Asked you"],
  answer: [{}, "Answers a question", "Answered a question"],
  handOver: [{}, "Hands over", "Handed over"],
  search: [{ object: "ClosesAt" }, "Searches for ClosesAt", "Searched for ClosesAt"],
  think: [{}, "Thinks it over", "Thought it over"],
  use: [{ object: "Figma" }, "Uses Figma", "Used Figma"],
  repository: [{ object: "payments" }, "Chooses payments", "Chose payments"],
  brief: [{ object: null }, "Writes the brief", "Wrote the brief"],
};

it.each(Object.entries(BOTH))("says %s for now and for later", (verb, [over, now, past]) => {
  const one = step(1, { ...over, verb: verb as StepVerb });
  expect(doing(one, tx)).toBe(now);
  expect(did(one, tx)).toBe(past);
});

it("says every verb without an object, with words", () => {
  for (const verb of Object.keys(BOTH) as StepVerb[]) {
    const one = step(1, { verb, object: null });
    expect(doing(one, tx), verb).toMatch(/^[A-Z]/);
    expect(did(one, tx), verb).toMatch(/^[A-Z]/);
    expect(did(one, tx), verb).not.toMatch(/null/);
  }
});

it("says who is asked", () => {
  const ask = (over: Partial<WorkStep>) => {
    const one = step(1, { verb: "ask", kind: "talk", ...over });
    return [doing(one, tx), did(one, tx)];
  };
  expect(ask({ object: null })).toEqual(["Asks you", "Asked you"]);
  expect(ask({ object: "Lead" })).toEqual(["Asks the Lead", "Asked the Lead"]);
  expect(ask({ object: "tester 2" })).toEqual(["Asks Tester 2", "Asked Tester 2"]);
  // Not known yet who it is.
  expect(ask({ object: null, hidden: true, body: "none", texts: "waiting" })).toEqual([
    "Asks a question",
    "Asked a question",
  ]);
});

it("names the file of a step whose texts are held back, and no more", () => {
  const held = step(1, {
    object: null,
    path: "src/Orders/OrderService.cs",
    hidden: true,
    body: "none",
    texts: "waiting",
  });
  expect(doing(held, tx)).toBe("Edits OrderService.cs");
  expect(did({ ...held, end: "stopped" }, tx)).toBe("Stopped: OrderService.cs");
  expect(doing({ ...held, verb: "run", path: null }, tx)).toBe("Runs a command");
});

describe("what came of it", () => {
  const past = (verb: StepVerb, over: Partial<WorkStep>) => did(step(1, { object: null, verb, ...over }), tx);

  it("counts files", () => {
    expect(past("read", { count: 4 })).toBe("Read 4 files");
    expect(doing(step(1, { verb: "read", count: 4 }), tx)).toBe("Reads 4 files");
  });

  it("counts tests", () => {
    expect(past("test", { tests: { passed: 61, failed: 2, total: 63 }, end: "failed" })).toBe("2 of 63 tests fail");
    expect(past("test", { tests: { passed: 62, failed: 1, total: null } })).toBe("1 of 63 tests fails");
    expect(past("test", { tests: { passed: 63, failed: 0, total: 63 } })).toBe("All 63 tests pass");
    // Two were skipped.
    expect(past("test", { tests: { passed: 61, failed: 0, total: 63 } })).toBe("61 of 63 tests pass");
    expect(past("test", { tests: { passed: 63, failed: 0, total: 63 }, end: "failed" })).toBe("The tests failed");
    expect(past("test", { end: "stopped" })).toBe("Stopped the tests");
  });

  it("counts criteria", () => {
    expect(past("check", { tests: { passed: 2, failed: 1, total: 3 } })).toBe("1 of 3 criteria fails");
    expect(past("check", { tests: { passed: 3, failed: 0, total: 3 } })).toBe("All 3 criteria pass");
  });

  it("counts commits and what stayed out", () => {
    expect(past("sort", { count: 2, of: { done: 3, all: 6 } })).toBe("Made 2 commits, left 3 files out");
    expect(past("sort", { count: 1, of: { done: 3, all: 4 } })).toBe("Made 1 commit, left 1 file out");
    expect(past("sort", { count: 2 })).toBe("Made 2 commits");
    expect(past("sort", { count: 0, of: { done: 0, all: 2 } })).toBe("Left 2 files out");
  });

  it("does not say that something was done when it failed or was stopped", () => {
    expect(past("run", { object: "shop order", end: "failed" })).toBe("shop order failed");
    expect(past("run", { object: "shop order", end: "stopped" })).toBe("Stopped shop order");
    expect(past("build", { end: "failed", count: 2 })).toBe("The build failed, 2 errors");
    expect(past("edit", { object: "Shop.cs", end: "failed" })).toBe("Failed: Shop.cs");
    expect(past("edit", { object: "Shop.cs", end: "stopped" })).toBe("Stopped: Shop.cs");
  });
});

it("gives the object alone for a verb of a newer host", () => {
  const one = step(1, { verb: "translate" as string as StepVerb, object: "menu.json" });
  expect([doing(one, tx), did(one, tx)]).toEqual(["menu.json", "menu.json"]);
  expect(doing({ ...one, object: null }, tx)).toBe("");
});

it("keeps a command as it was written", () => {
  expect(doing(step(1, { verb: "run", object: "echo `git show #57`" }), tx)).toBe("Runs echo `git show #57`");
});

it("goes by whether the step has ended", () => {
  expect(said(step(1, running), tx)).toBe("Edits OrderService.cs");
  expect(said(step(1), tx)).toBe("Edited OrderService.cs");
});

it("says that the texts of a step were given up, and only then", () => {
  const gone = step(1, { object: null, path: "src/OrderService.cs", hidden: true, body: "none", texts: "notKept" });
  expect(notKept(gone, tx)).toBe("Not kept: the secret files could not be read in time");
  expect(did(gone, tx)).toBe("Edited OrderService.cs");
  expect(did({ ...gone, verb: "ask", path: null }, tx)).toBe("Asked a question");
  expect(notKept({ ...gone, texts: "waiting" }, tx)).toBeNull();
  expect(notKept(step(1, { hidden: true }), tx)).toBeNull();
});

it("says the design in the person's language, and leaves a file's name", async () => {
  await setLocale("zh");
  try {
    const of = (over: Partial<WorkStep>) => doing(step(1, { object: "the design", ...over }), tx);
    expect([of({ verb: "read" }), of({ verb: "edit" }), of({ verb: "review" })]).toEqual([
      "正在读取设计",
      "正在编辑设计",
      "正在审查设计",
    ]);
    expect(of({ verb: "edit", object: "design.ts" })).toContain("design.ts");
  } finally {
    await setLocale("en");
  }
});
