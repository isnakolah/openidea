import { describe, expect, it } from "vitest";
import type { Delegation } from "@/platform/ipc";
import { tableForTwo } from "../sample/table";
import {
  agentsOf,
  chosenOf,
  isQuick,
  stepsOf,
  stepsTaken,
  withLanding,
  withStep,
  withWay,
  workflowSaid,
  type StepId,
  type WorkflowFacts,
} from "./workflow";

const base: Delegation = { ...tableForTwo().delegation, branch: "main", autoLand: false, landing: { type: "merge" } };
const quick = withWay(base, "quick");
const full = withWay(base, "withChecks");
const byPull = withLanding(full, { type: "pullRequest", target: null });

const facts = (delegation: Delegation, more: Partial<WorkflowFacts> = {}): WorkflowFacts => ({
  delegation,
  tests: "npm test",
  jira: false,
  canOpenPullRequests: true,
  ...more,
});
const on = (delegation: Delegation): StepId[] =>
  stepsOf(facts(delegation))
    .filter((s) => s.on)
    .map((s) => s.id);
const step = (delegation: Delegation, id: StepId, more: Partial<WorkflowFacts> = {}) =>
  stepsOf(facts(delegation, more)).find((s) => s.id === id)!;

describe("what the workflow is", () => {
  it("is with checks in a factory that is older than the steps", () => {
    const { steps: _, ...old } = base;
    expect(chosenOf(old)).toBe("withChecks");
    expect(agentsOf(old)).toBe(4);
    expect(workflowSaid(facts({ ...old, autoLand: true }))).toEqual({
      value: "With checks",
      rest: "into main by itself",
    });
  });

  it.each<[string, Delegation, string, string, number]>([
    ["quick", quick, "Quick", "you look, into main", 1],
    ["with checks", full, "With checks", "you look, into main", 4],
    ["with checks, by itself", withStep(full, "look", false), "With checks", "into main by itself", 4],
    ["by pull request", byPull, "With checks", "by pull request to main", 4],
    ["steps of their own", withStep(full, "commits", false), "Your own steps", "you look, into main", 3],
  ])("says %s", (_, delegation, value, rest, agents) => {
    expect(workflowSaid(facts(delegation))).toEqual({ value, rest });
    expect(agentsOf(delegation)).toBe(agents);
  });

  it("names where a pull request goes", () => {
    const to = withLanding(full, { type: "pullRequest", target: "develop" });
    expect(workflowSaid(facts(to)).rest).toBe("by pull request to develop");
    expect(step(to, "lands").note).toBe("Pull request to develop");
  });
});

describe("the steps", () => {
  it("takes the ones of the way", () => {
    expect(on(quick)).toEqual(["ask", "build", "look", "suite", "lands"]);
    expect(on(full)).toEqual(["ask", "checks", "build", "commits", "test", "look", "suite", "lands"]);
  });

  it("says where a task is asked for, what runs and where it lands", () => {
    expect(step(quick, "ask", { jira: true }).note).toBe("On the board");
    expect(step(byPull, "ask", { jira: true }).note).toBe("A ticket in Jira");
    expect(step(quick, "suite").note).toBe("npm test, once, with it in main");
    expect(step(quick, "suite", { tests: null }).note).toBe("A build, once, with it in main");
    expect(step(quick, "lands").note).toBe("In main");
  });

  it("claims nothing about a command that is not known", () => {
    expect(step(quick, "suite", { tests: undefined }).note).toBe("Once, with it in main");
  });

  it("has every step on by pull request, and none can be taken off", () => {
    const partly = { ...byPull, steps: { checks: false, commits: true, test: false } };
    for (const delegation of [byPull, partly, withLanding(quick, { type: "pullRequest", target: null })]) {
      expect(on(delegation)).toEqual(["ask", "checks", "build", "commits", "test", "look", "suite", "lands"]);
      expect(chosenOf(delegation)).toBe("withChecks");
      expect(agentsOf(delegation)).toBe(4);
      expect(workflowSaid(facts(delegation)).value).toBe("With checks");
      for (const id of ["checks", "commits", "test", "look"] as const) {
        expect(step(delegation, id).fixed).toBe("A pull request needs every step.");
        expect(withStep(delegation, id, false).steps).toEqual(full.steps);
      }
    }
  });

  it("puts every step on when it lands by pull request, and keeps them on the way back", () => {
    const out = withLanding(withStep(full, "commits", false), { type: "pullRequest", target: null });
    expect(out.steps).toEqual(full.steps);
    expect(withWay(out, "quick").steps).toEqual(full.steps);
    const back = withLanding(out, { type: "merge" });
    expect(back.steps).toEqual(full.steps);
    for (const id of ["checks", "commits", "test", "look"] as const) expect(step(back, id).fixed).toBeNull();
  });

  it("tells only the ones a task takes, and who reviews a pull request", () => {
    expect(stepsTaken(facts(quick)).map((s) => s.name)).toEqual([
      "You ask",
      "Build",
      "You look",
      "Whole suite",
      "Lands",
    ]);
    const out = stepsTaken(facts(byPull, { jira: true }));
    expect(out[0]!.note).toBe("On the board, or a ticket in Jira");
    expect(out.at(-1)).toMatchObject({ name: "Pull request", note: "To main, reviewed by people" });
  });

  it("can't be changed where nothing else would do", () => {
    const fixed = (delegation: Delegation) =>
      stepsOf(facts(delegation))
        .filter((s) => s.tick && s.fixed !== null)
        .map((s) => s.id);
    expect(fixed(quick)).toEqual(["build", "look", "suite"]);
    expect(fixed(full)).toEqual(["build", "suite"]);
    expect(step(quick, "look").fixed).toBe("Nobody else looks at a quick task");
  });
});

describe("changing it", () => {
  it("ties a test to its checks, and looking to nobody testing", () => {
    expect(withStep(quick, "test", true).steps).toEqual({ checks: true, commits: false, test: true });
    const byItself = withStep(full, "look", false);
    expect(byItself.autoLand).toBe(true);
    const off = withStep(byItself, "checks", false);
    expect(off).toMatchObject({ steps: { checks: false, commits: true, test: false }, autoLand: false });
    expect(withStep(byItself, "test", false)).toMatchObject({ steps: { checks: true, test: false }, autoLand: false });
    expect(withStep(quick, "look", false)).toEqual(quick);
    expect(withStep(quick, "suite", false)).toEqual(quick);
  });

  it("is of neither way when a tick fits none, and quick again when the last one goes", () => {
    const own = withStep(quick, "commits", true);
    expect(chosenOf(own)).toBeNull();
    expect(isQuick(withStep(own, "commits", false))).toBe(true);
  });

  it("keeps where it lands when the way changes, and lets the person look after pull requests", () => {
    expect(withWay(byPull, "withChecks")).toEqual(byPull);
    expect(isQuick({ ...byPull, steps: quick.steps })).toBe(false);
    expect(withLanding(byPull, { type: "merge" })).toMatchObject({ autoLand: false, landing: { type: "merge" } });
  });
});
