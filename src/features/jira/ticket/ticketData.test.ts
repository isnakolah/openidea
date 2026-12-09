import { describe, expect, it } from "vitest";
import type { WorkflowCard } from "@/bindings";
import { searchJql, startNote, startStage, statusTone, ticketView, transitionTarget } from "./ticketData";

const card = (data: unknown): WorkflowCard => ({ id: "ticket-CRT-1", kind: "ticket", state: "active", data });

describe("ticketView", () => {
  it("reads the agent's ticket data", () => {
    const t = ticketView(
      card({
        key: "crt-719",
        summary: " Store the round ",
        type: "Story",
        components: [".NET BE API", 3, ""],
        acceptance: ["one", "two"],
        questions: ["why?"],
      }),
    );
    expect(t?.key).toBe("CRT-719");
    expect(t?.summary).toBe("Store the round");
    expect(t?.components).toEqual([".NET BE API"]);
    expect(t?.acceptance).toEqual(["one", "two"]);
    expect(t?.labels).toEqual([]);
  });

  it("reads the sources the agent found: web pages and files, nothing else", () => {
    const t = ticketView(
      card({
        key: "CRT-1",
        summary: "S",
        found: [
          { label: "Scopes design", url: "https://confluence/x" },
          { file: { path: "src/Scope.cs", line: 12 } },
          { label: "unsafe", url: "javascript:alert(1)" },
          { label: "nothing" },
          "text",
        ],
      }),
    );
    expect(t?.found).toEqual([
      { label: "Scopes design", url: "https://confluence/x", file: null },
      { label: "src/Scope.cs", url: null, file: { path: "src/Scope.cs", line: 12 } },
    ]);
  });

  it("rejects data without a key or a summary", () => {
    expect(ticketView(card({ summary: "x" }))).toBeNull();
    expect(ticketView(card({ key: "not a key", summary: "x" }))).toBeNull();
    expect(ticketView(card(null))).toBeNull();
  });
});

describe("Start task", () => {
  it("enters the plan stage, else the one after the ticket", () => {
    expect(startStage([{ id: "ticket" }, { id: "plan" }])).toBe("plan");
    expect(startStage([{ id: "ticket" }, { id: "design" }])).toBe("design");
    expect(startStage(null)).toBe("plan");
  });

  it("tells the agent what was chosen", () => {
    expect(startNote("CRT-1", { mode: "pair", worktree: true, transition: false }, "In Progress")).toBe(
      "Work on CRT-1 in Pair mode. The IDE moves this session into the ticket's worktree. The Jira status stays as it is. Plan the work next.",
    );
  });

  it("maps a workflow step to a status", () => {
    expect(transitionTarget({ start: "Doing" }, "start")).toBe("Doing");
    expect(transitionTarget({}, "merged")).toBe("Testing");
    expect(transitionTarget(null, "ship")).toBeNull();
  });

  it("colours statuses by category", () => {
    expect(statusTone("To Do")).toBe("todo");
    expect(statusTone("In Progress")).toBe("progress");
    expect(statusTone("Done")).toBe("done");
  });
});

describe("searchJql", () => {
  it("looks a key up directly", () => {
    expect(searchJql(" crt-719 ", "CRT")).toBe("key = CRT-719");
  });

  it("searches summaries in the workflow's project, recent first", () => {
    expect(searchJql("round table", "CRT")).toBe('project = "CRT" AND summary ~ "round table*" ORDER BY updated DESC');
    expect(searchJql("", "CRT")).toBe('project = "CRT" ORDER BY updated DESC');
    expect(searchJql('a "quoted" (x)', null)).toBe('summary ~ "a  quoted   x*" ORDER BY updated DESC');
  });
});
