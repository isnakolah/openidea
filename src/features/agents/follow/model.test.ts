import { describe, expect, it } from "vitest";
import type { AgentEntry, AgentTask } from "@/bindings";
import {
  attributeChange,
  editTargets,
  knownTools,
  lastEditLocation,
  newToolEvents,
  pickFollowedTask,
  readLines,
  type ToolEntry,
} from "./model";

function tool(id: string, patch: Partial<ToolEntry> = {}): ToolEntry {
  return {
    type: "tool",
    id,
    title: id,
    kind: "edit",
    status: "running",
    locations: [],
    output: null,
    diffs: [],
    ...patch,
  };
}

const user = (text = "go"): AgentEntry => ({ type: "user", text, attachments: [] });

function task(id: string, status: AgentTask["status"], updatedMs = 0): AgentTask {
  return { id, status, updatedMs, provider: "claude", title: id } as AgentTask;
}

describe("attribution", () => {
  const entries: AgentEntry[] = [
    user(),
    tool("e1", { status: "running", locations: ["/w/a.ts"], focus: { path: "/w/a.ts", line: 3 } }),
    tool("e2", { status: "completed", endedMs: 10_000, diffs: [{ path: "/w/b.ts", added: 2, removed: 1 }] }),
    tool("r1", { kind: "read", status: "completed", locations: ["/w/c.ts"] }),
    tool("e3", { status: "failed", locations: ["/w/d.ts"] }),
  ];
  const targets = editTargets([{ id: "t1", entries }]);

  it("attributes a change to a file the agent's edit tool is writing", () => {
    expect(attributeChange("/w/a.ts", targets, 99_999)).toBe("t1");
  });

  it("attributes a change shortly after the edit ended, not later", () => {
    expect(attributeChange("/w/b.ts", targets, 12_000)).toBe("t1");
    expect(attributeChange("/w/b.ts", targets, 14_000)).toBeNull();
  });

  it("ignores reads, failed edits and other files", () => {
    expect(attributeChange("/w/c.ts", targets, 10_000)).toBeNull();
    expect(attributeChange("/w/d.ts", targets, 10_000)).toBeNull();
    expect(attributeChange("/w/z.ts", targets, 10_000)).toBeNull();
  });

  it("prefers the task still writing a file over one that finished", () => {
    const both = editTargets([
      { id: "done", entries: [tool("x", { status: "completed", endedMs: 5, locations: ["/w/a.ts"] })] },
      { id: "busy", entries: [tool("y", { status: "pending", locations: ["/w/a.ts"] })] },
    ]);
    expect(both.get("/w/a.ts")).toMatchObject({ task: "busy", running: true });
  });

  it("uses when a finished edit without an end time was first seen", () => {
    const t = editTargets(
      [{ id: "t", entries: [tool("x", { status: "completed", locations: ["/w/a.ts"] })] }],
      () => 500,
    );
    expect(attributeChange("/w/a.ts", t, 3_000)).toBe("t");
    expect(attributeChange("/w/a.ts", t, 3_600)).toBeNull();
  });
});

describe("tool events", () => {
  it("reports each read and edit once, as soon as it names a file", () => {
    const known = new Set<string>();
    const pending = tool("r", { kind: "read", status: "pending" });
    expect(newToolEvents("t", [pending], known)).toEqual([]);
    const located = { ...pending, locations: ["/w/a.ts"] };
    expect(newToolEvents("t", [located], known).map((e) => e.kind)).toEqual(["read"]);
    expect(newToolEvents("t", [located], known)).toEqual([]);
  });

  it("skips other tools and failed calls", () => {
    const known = new Set<string>();
    const events = newToolEvents(
      "t",
      [tool("x", { kind: "execute", locations: ["/w/a.ts"] }), tool("f", { status: "failed", locations: ["/w/a.ts"] })],
      known,
    );
    expect(events).toEqual([]);
    expect(known).toEqual(new Set(["x", "f"]));
  });

  it("starts from now: history is known, a running call is still shown", () => {
    const entries = [
      tool("old", { status: "completed", locations: ["/w/a.ts"] }),
      tool("now", { status: "running", locations: ["/w/b.ts"] }),
    ];
    const known = knownTools(entries);
    expect(newToolEvents("t", entries, known).map((e) => e.entry.id)).toEqual(["now"]);
  });

  it("finds the file the agent changed last, within the current turn, ignoring reads", () => {
    const entries = [
      tool("a", { locations: ["/w/a.ts"] }),
      user(),
      tool("b", { focus: { path: "/w/b.ts", line: 51 } }),
      tool("x", { status: "failed", locations: ["/w/x.ts"] }),
      tool("r", { kind: "read", focus: { path: "/w/r.ts", line: 3 } }),
      tool("c", { kind: "execute" }),
    ];
    expect(lastEditLocation(entries)).toEqual({ path: "/w/b.ts", line: 51 });
    expect(lastEditLocation([user(), tool("r", { kind: "read", locations: ["/w/r.ts"] })])).toBeNull();
    expect(lastEditLocation([...entries, user()])).toBeNull();
  });

  it("reads the line range of a read from its focus and title", () => {
    expect(
      readLines(tool("r", { kind: "read", title: "Read a.ts (16 - 35)", focus: { path: "/a", line: 15 } })),
    ).toEqual({ line: 15, endLine: 34 });
    expect(readLines(tool("r", { kind: "read", title: "Read a.ts", focus: { path: "/a", line: 4 } }))).toEqual({
      line: 4,
      endLine: 4,
    });
    expect(readLines(tool("r", { kind: "read", title: "Read a.ts" }))).toBeNull();
  });
});

describe("followed task", () => {
  it("follows the docked task first", () => {
    expect(pickFollowedTask([task("a", "running", 5), task("b", "ready")], "b", null)).toBe("b");
  });

  it("stays with the task it follows while it runs, else takes the latest running one", () => {
    const tasks = [task("a", "running", 1), task("b", "running", 9)];
    expect(pickFollowedTask(tasks, null, "a")).toBe("a");
    expect(pickFollowedTask(tasks, null, null)).toBe("b");
  });

  it("keeps a finished task (its Done bar) until another one runs", () => {
    expect(pickFollowedTask([task("a", "ready")], null, "a")).toBe("a");
    expect(pickFollowedTask([task("a", "ready"), task("b", "needsInput")], null, "a")).toBe("b");
    expect(pickFollowedTask([task("a", "archived")], null, "a")).toBeNull();
  });

  it("follows only tasks working in the checkout the window shows", () => {
    const at = (id: string, cwd: string, updatedMs: number) =>
      ({ ...task(id, "running", updatedMs), cwd }) as AgentTask;
    const tasks = [at("here", "/p", 1), at("there", "/p.worktrees/x", 9), at("sub", "/p/web", 2)];
    expect(pickFollowedTask(tasks, null, null, "/p")).toBe("sub");
    expect(pickFollowedTask(tasks, null, null, "/p.worktrees/x")).toBe("there");
    // A session elsewhere goes on in the background.
    expect(pickFollowedTask(tasks, "there", null, "/p")).toBe("sub");
    // Its Live view shows it wherever it works.
    expect(pickFollowedTask(tasks, "here", null, "/p", "there")).toBe("there");
    expect(pickFollowedTask(tasks, "here", null, "/p", "gone")).toBe("here");
  });

  it("leaves the tasks of a factory to their own Live view", () => {
    const tasks = [
      { ...task("built", "running", 9), factory: "p" } as unknown as AgentTask,
      task("mine", "running", 1),
    ];
    expect(pickFollowedTask(tasks, null, null)).toBe("mine");
    expect(pickFollowedTask(tasks, null, null, null, "built")).toBe("built");
  });
});
