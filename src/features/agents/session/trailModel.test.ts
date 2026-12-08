import { describe, expect, it } from "vitest";
import type { AgentEntry } from "@/bindings";
import { callPhase, callResult, isIdeCall, opensGroup, surfaceLabel, trailRows, trailTarget } from "./trailModel";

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
    expect(rows.map((r) => r.type)).toEqual(["turn", "phase", "call", "phase", "call"]);
    expect(rows[0]).toMatchObject({ type: "turn", text: "Fix the duplicate title" });
    expect(rows[4]).toMatchObject({ key: "toolu_2" });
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

const say = (text: string) => ({ type: "agent", text }) as AgentEntry;
const user = (text: string) => ({ type: "user", text, attachments: [] }) as AgentEntry;
const phases = (entries: AgentEntry[]) =>
  trailRows(entries).flatMap((r) => (r.type === "phase" ? [r.phase] : r.type === "say" ? [`"${r.text}"`] : []));

describe("the trail's phases", () => {
  it("are worked out from the tool, not from what the agent says", () => {
    expect(callPhase(tool("a", { kind: "read" }))).toBe("understand");
    expect(callPhase(tool("a", { kind: "search", surface: "find" }))).toBe("understand");
    expect(callPhase(tool("a", { kind: "fetch" }))).toBe("understand");
    expect(callPhase(tool("a", { kind: "edit", surface: "editor" }))).toBe("implement");
    expect(callPhase(tool("a", { kind: "move", surface: "project" }))).toBe("implement");
    expect(callPhase(tool("a", { kind: "delete", surface: "project" }))).toBe("implement");
    expect(callPhase(tool("a", { kind: "execute", surface: "build" }))).toBe("devQa");
    expect(callPhase(tool("a", { kind: "execute", surface: "run" }))).toBe("devQa");
    expect(callPhase(tool("a", { kind: "execute", surface: "terminal" }))).toBe("devQa");
    // Reading test results or run output is part of testing.
    expect(callPhase(tool("a", { kind: "read", surface: "run" }))).toBe("devQa");
    expect(callPhase(tool("a", { kind: "fetch", surface: "http" }))).toBe("devQa");
    expect(callPhase(tool("a", { kind: "other", surface: "commit", title: "Prepare commit" }))).toBe("commit");
    expect(callPhase(tool("a", { kind: "other", surface: "git", title: "Prepare push" }))).toBe("commit");
    // No phase: a branch switch, a preview, the to-do list.
    expect(callPhase(tool("a", { kind: "other", surface: "git", title: "Check out main" }))).toBeNull();
    expect(callPhase(tool("a", { kind: "read", surface: "preview" }))).toBeNull();
    expect(callPhase(tool("a", { kind: "other" }))).toBeNull();
  });

  it("open a group when the phase changes; Understand only opens a turn", () => {
    expect(opensGroup("understand", null)).toBe(true);
    expect(opensGroup("understand", "implement")).toBe(false);
    expect(opensGroup("implement", "devQa")).toBe(true);
    expect(opensGroup("implement", "implement")).toBe(false);
    expect(opensGroup(null, "implement")).toBe(false);
  });

  it("group a task as the Main board does, with an edit after a test starting a new Implement group", () => {
    const entries: AgentEntry[] = [
      user("Duplicate title returns 500"),
      say("Reproducing first."),
      tool("grep", { kind: "search" }),
      tool("read", { kind: "read" }),
      say("Cause: nothing catches the unique index."),
      tool("e1", { kind: "edit", surface: "editor" }),
      tool("e2", { kind: "edit", surface: "editor" }),
      tool("build", { kind: "execute", surface: "build" }),
      tool("test", { kind: "execute", surface: "run", status: "failed" }),
      say("One failing: case."),
      tool("results", { kind: "read", surface: "run" }),
      tool("e3", { kind: "edit", surface: "editor" }),
      tool("look", { kind: "read" }),
      tool("rerun", { kind: "execute", surface: "run" }),
      tool("prep", { kind: "other", surface: "commit", title: "Prepare commit" }),
      say("Ready to commit."),
    ];
    expect(phases(entries)).toEqual([
      "understand",
      '"Reproducing first."',
      "implement",
      '"Cause: nothing catches the unique index."',
      "devQa",
      '"One failing: case."',
      "implement",
      "devQa",
      "commit",
      '"Ready to commit."',
    ]);
  });

  it("put a phase's heading before what the agent said just before it", () => {
    const rows = trailRows([user("go"), tool("r", { kind: "read" }), say("Fixing it."), tool("e", { kind: "edit" })]);
    expect(rows.map((r) => r.type)).toEqual(["turn", "phase", "call", "phase", "say", "call"]);
  });

  it("start each turn's groups afresh", () => {
    const entries = [user("one"), tool("e1", { kind: "edit" }), user("two"), tool("e2", { kind: "edit" })];
    expect(phases(entries)).toEqual(["implement", "implement"]);
  });
});
