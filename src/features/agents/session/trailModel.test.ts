import { describe, expect, it } from "vitest";
import type { AgentEntry } from "@/bindings";
import { callResult, isIdeCall, surfaceLabel, trailRows, trailTarget } from "./trailModel";

type ToolEntry = Extract<AgentEntry, { type: "tool" }>;

function tool(id: string, patch: Partial<ToolEntry> = {}): ToolEntry {
  return {
    type: "tool",
    id,
    title: id,
    kind: "other",
    status: "completed",
    locations: [],
    output: null,
    diffs: [],
    ...patch,
  } as ToolEntry;
}

describe("the trail", () => {
  it("is one row per call, with the user's messages between turns", () => {
    const entries: AgentEntry[] = [
      { type: "user", text: "\nFix the duplicate title\nmore", attachments: [] } as AgentEntry,
      { type: "agentMessage", text: "Reproducing first." } as unknown as AgentEntry,
      tool("toolu_1", { title: 'grep "TodoCreate"', kind: "search" }),
      tool("toolu_2", { title: "Edit src/Handler.cs", kind: "edit", surface: "editor" }),
    ];
    const rows = trailRows(entries);
    expect(rows.map((r) => r.type)).toEqual(["turn", "call", "call"]);
    expect(rows[0]).toMatchObject({ type: "turn", text: "Fix the duplicate title" });
    expect(rows[2]).toMatchObject({ key: "toolu_2" });
  });

  it("names an IDE call's window and leaves the agent's own tools without one", () => {
    expect(surfaceLabel("editor")).toBe("Editor");
    expect(surfaceLabel("run")).toBe("Run");
    expect(surfaceLabel("commit")).toBe("Commit");
    expect(surfaceLabel("none")).toBeNull();
    expect(surfaceLabel(null)).toBeNull();
    expect(isIdeCall(tool("a", { surface: "build" }))).toBe(true);
    expect(isIdeCall(tool("b"))).toBe(false);
  });

  it("ends a row with running, failed, or what an edit changed", () => {
    expect(callResult(tool("a", { status: "running" }))).toEqual({ text: "running", tone: "running" });
    expect(callResult(tool("a", { status: "failed" })).tone).toBe("failed");
    const diffs = [
      { path: "/w/a.cs", added: 8, removed: 1 },
      { path: "/w/b.cs", added: 1, removed: 1 },
    ] as ToolEntry["diffs"];
    expect(callResult(tool("a", { diffs })).text).toBe("+9 −2");
    expect(callResult(tool("a")).text).toBe("");
  });

  it("jumps to the surface a call worked in", () => {
    const at = { path: "/w/src/Handler.cs", line: 17 };
    expect(trailTarget(tool("a", { surface: "editor", focus: at }))).toEqual({ kind: "file", ...at });
    expect(trailTarget(tool("a", { surface: "run" }))).toEqual({ kind: "toolWindow", id: "run" });
    expect(trailTarget(tool("a", { surface: "build" }))).toEqual({ kind: "toolWindow", id: "build" });
    expect(trailTarget(tool("a", { surface: "commit" }))).toEqual({ kind: "action", id: "vcs.commit" });
    expect(trailTarget(tool("a", { surface: "database" }))).toEqual({ kind: "action", id: "db.showToolWindow" });
    // The agent's own Read: its file.
    expect(trailTarget(tool("a", { kind: "read", locations: ["/w/a.cs"] }))).toEqual({
      kind: "file",
      path: "/w/a.cs",
      line: null,
    });
    // Moved and deleted files (surface project).
    const moved = { path: "/w/b.cs", line: null };
    expect(trailTarget(tool("a", { surface: "project", kind: "move", focus: moved }))).toEqual({
      kind: "file",
      ...moved,
    });
    expect(trailTarget(tool("a", { surface: "project", kind: "delete", focus: moved }))).toEqual({
      kind: "toolWindow",
      id: "project",
    });
    expect(trailTarget(tool("a", { surface: "terminal" }))).toEqual({ kind: "toolWindow", id: "terminal" });
    // Nothing to show.
    expect(trailTarget(tool("a", { surface: "editor" }))).toBeNull();
    expect(trailTarget(tool("a"))).toBeNull();
  });
});
