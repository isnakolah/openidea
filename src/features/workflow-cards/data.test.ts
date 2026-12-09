import { describe, expect, it } from "vitest";
import {
  plansCommits,
  readBackToBuild,
  readChecks,
  readCommits,
  readCompleted,
  readDecision,
  readFileRef,
  readFindings,
  readPlan,
  readTarget,
  readTicketKey,
} from "./data";

describe("workflow card data", () => {
  it("reads file references as objects or path:line text", () => {
    expect(readFileRef({ path: "a/B.cs", line: 24 })).toEqual({ path: "a/B.cs", line: 24 });
    expect(readFileRef("a/B.cs:24")).toEqual({ path: "a/B.cs", line: 24 });
    expect(readFileRef("Migrations/")).toEqual({ path: "Migrations/" });
    expect(readFileRef({ path: "x", line: -3 })).toEqual({ path: "x" });
    expect(readFileRef({ line: 3 })).toBeNull();
    expect(readFileRef(42)).toBeNull();
    expect(readTarget("https://dev.azure.com/x")).toEqual({ url: "https://dev.azure.com/x" });
    expect(readTarget({ path: "out.log" })).toEqual({ file: { path: "out.log" } });
    expect(readTicketKey("CRT-719")).toBe("CRT-719");
    expect(readTicketKey("crt 719")).toBeUndefined();
  });

  it("reads a plan, leaving out malformed steps", () => {
    const plan = readPlan({
      steps: [
        { text: "Round table", files: [{ path: "Migrations/" }], current: true },
        { text: "AutoInclude", file: "ScopeConfiguration.cs:24", done: true },
        { files: [] },
        "Cover each path in tests",
      ],
    });
    expect(plan?.steps.map((s) => s.text)).toEqual(["Round table", "AutoInclude", "Cover each path in tests"]);
    expect(plan?.steps[1]).toMatchObject({ done: true, files: [{ path: "ScopeConfiguration.cs", line: 24 }] });
    expect(readPlan({ steps: [] })).toBeNull();
    expect(readPlan({ steps: "one" })).toBeNull();
    expect(readPlan(null)).toBeNull();
  });

  it("reads a decision only with its question and an option", () => {
    const d = readDecision({
      question: "How to fill old rows?",
      options: [{ id: "a", label: "Backfill", recommended: true }, { id: "b" }],
      chosen: "zz",
    });
    expect(d).toEqual({
      question: "How to fill old rows?",
      options: [{ id: "a", label: "Backfill", description: undefined, recommended: true }],
      chosen: undefined,
    });
    expect(readDecision({ question: "Q", options: [{ id: "a", label: "A" }], index: 2, total: 3 })).toMatchObject({
      index: 2,
      total: 3,
    });
    expect(
      readDecision({ question: "Q", options: [{ id: "a", label: "A" }], index: 4, total: 3 })?.index,
    ).toBeUndefined();
    expect(readDecision({ question: "Q", options: [] })).toBeNull();
    expect(readDecision({ options: [{ id: "a", label: "A" }] })).toBeNull();
  });

  it("reads checks with lenient statuses and output links", () => {
    const c = readChecks({
      checks: [
        { id: "build", label: "dotnet build", status: "passed" },
        { id: "unit", label: "Unit tests", status: "FAIL", output: "https://ci/run/1" },
        { label: "lint", status: "green", output: { path: "lint.log", line: 3 } },
        "nope",
      ],
    });
    expect(c?.checks.map((x) => x.status)).toEqual(["passed", "failed", "pending"]);
    expect(c?.checks[1]!.output).toEqual({ url: "https://ci/run/1" });
    expect(c?.checks[2]).toMatchObject({ id: "2", output: { file: { path: "lint.log", line: 3 } } });
    expect(readChecks({ checks: {} })).toBeNull();
  });

  it("reads findings with verdict and severity aliases", () => {
    const f = readFindings({
      verdict: "Ready after two fixes.",
      base: "origin/main",
      checkCount: 13,
      findings: [
        { id: "f1", severity: "medium", text: "Tests check Cycle", file: { path: "T.cs", line: 41 } },
        { id: "f2", severity: "info", text: "A note", fixed: true },
        { severity: "major" },
      ],
    });
    expect(f?.findings.map((x) => [x.id, x.severity, x.fixed])).toEqual([
      ["f1", "major", false],
      ["f2", "info", true],
    ]);
    expect(f).toMatchObject({ verdict: "Ready after two fixes.", base: "origin/main", checkCount: 13 });
    expect(readFindings({})).toEqual({ findings: [], verdict: undefined, base: undefined, checkCount: undefined });
    expect(readFindings({ findings: 3 })).toBeNull();
  });

  it("reads commits with file counts", () => {
    const c = readCommits({
      commits: [
        { sha: "abc", subject: "Add table", files: 4 },
        { subject: "Tests", files: ["a", "b"] },
      ],
    });
    expect(c?.commits.map((x) => x.files)).toEqual([4, 2]);
    expect(c?.commits.map((x) => x.paths)).toEqual([undefined, ["a", "b"]]);
    expect(plansCommits(c!)).toBe(true);
    expect(plansCommits(readCommits({ commits: [{ sha: "abc", subject: "Made", files: ["a"] }] })!)).toBe(false);
    expect(readCommits({ commits: [{ sha: "x" }] })).toBeNull();
  });

  it("reads checklists with done, running and todo items", () => {
    const b = readBackToBuild({
      round: 2,
      ticketKey: "CRT-719",
      pr: { provider: "azureDevOps", id: "8768", url: "https://dev.azure.com/p/_git/r/pullrequest/8768" },
      checklist: [
        { text: "Add the round check", done: true, file: { path: "T.cs", line: 42 } },
        { text: "Run the scope tests", status: "running" },
        { text: "Push" },
      ],
    });
    expect(b?.checklist.map((i) => i.status)).toEqual(["done", "running", "todo"]);
    expect(b?.pr).toEqual({ id: "8768", url: "https://dev.azure.com/p/_git/r/pullrequest/8768" });
    expect(readBackToBuild({ checklist: [] })).toBeNull();
    expect(readCompleted(null)).toEqual({ checklist: [] });
    expect(readCompleted({ checklist: "x" })).toBeNull();
    expect(readCompleted({ pr: { id: 5 }, ticketKey: "bad key" })).toMatchObject({
      pr: { id: "5" },
      ticketKey: undefined,
    });
  });
});
