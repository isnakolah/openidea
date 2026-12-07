import { describe, expect, it } from "vitest";
import type { AgentTask } from "@/bindings";
import { changelistName, endedLocalTurns } from "./taskChangelists";

const task = (id: string, status: AgentTask["status"], isolation: AgentTask["isolation"] = "local") =>
  ({ id, status, isolation, title: `Task ${id}`, automation: null }) as unknown as AgentTask;

describe("endedLocalTurns", () => {
  it("finds local tasks whose turn just ended", () => {
    const before = new Map([
      ["a", task("a", "running")],
      ["b", task("b", "running", "worktree")],
      ["c", task("c", "ready")],
      ["d", task("d", "starting")],
    ]);
    const after = new Map([
      ["a", task("a", "ready")],
      ["b", task("b", "ready", "worktree")],
      ["c", task("c", "ready")],
      ["d", task("d", "running")],
      ["e", task("e", "ready")],
    ]);
    expect(endedLocalTurns(before, after).map((t) => t.id)).toEqual(["a"]);
  });
});

describe("changelistName", () => {
  it("uses the session title, shortened", () => {
    expect(changelistName(task("a", "ready"))).toBe("Task a");
    const long = { ...task("b", "ready"), title: "x".repeat(80) };
    expect(changelistName(long)).toHaveLength(60);
  });
});
