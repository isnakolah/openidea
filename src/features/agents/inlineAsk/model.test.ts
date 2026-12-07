import { describe, expect, it } from "vitest";
import type { AgentTask } from "@/bindings";
import { askMessage, askTargets } from "./model";

const task = (id: string, status: AgentTask["status"], cwd: string | null, updatedMs: number) =>
  ({ id, status, cwd, updatedMs }) as unknown as AgentTask;

describe("askMessage", () => {
  it("puts the question first, then the reference and the problems", () => {
    expect(askMessage(" Why does this fail? ", "@src/a.ts#L3-5", ["Error: x is undefined"])).toBe(
      "Why does this fail?\n\n@src/a.ts#L3-5\n\nProblems on these lines:\n- Error: x is undefined",
    );
  });

  it("leaves out what is missing", () => {
    expect(askMessage("Explain", null, [])).toBe("Explain");
  });
});

describe("askTargets", () => {
  it("prefers the docked session, then sessions in the file's folder, newest first", () => {
    const tasks = [
      task("a", "running", "/w/other", 5),
      task("b", "running", "/w/proj", 1),
      task("c", "ready", "/w/proj", 3),
      task("d", "archived", "/w/proj", 9),
      task("e", "failed", null, 9),
      task("f", "needsInput", null, 2),
    ];
    expect(askTargets(tasks, "f", "/w/proj/src/x.ts").map((t) => t.id)).toEqual(["f", "c", "b", "a"]);
  });
});
