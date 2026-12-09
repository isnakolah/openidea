import { describe, expect, it } from "vitest";
import type { AgentEntry, AgentTask } from "@/bindings";
import {
  attributeChange,
  changeIndex,
  commandToolWindow,
  editTargets,
  knownTools,
  lastEditLocation,
  locationLabel,
  newToolEvents,
  pickFollowedTask,
  readLines,
  recentEditPlaces,
  runningCommand,
  steppedChange,
  turnChanges,
  turnSummary,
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

  it("lists the places the turn changed, newest first, once per file, without deleted files", () => {
    const entries = [
      tool("old", { locations: ["/w/old.ts"] }),
      user(),
      tool("a1", { focus: { path: "/w/a.ts", line: 1 } }),
      tool("b", { focus: { path: "/w/b.ts", line: 5 } }),
      tool("gone", { locations: ["/w/gone.ts"] }),
      tool("del", { kind: "delete", locations: ["/w/gone.ts"] }),
      tool("x", { status: "failed", locations: ["/w/x.ts"] }),
      tool("a2", { focus: { path: "/w/a.ts", line: 9 } }),
    ];
    expect(recentEditPlaces(entries)).toEqual([
      { path: "/w/a.ts", line: 9 },
      { path: "/w/b.ts", line: 5 },
    ]);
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
  });
});

describe("turnSummary", () => {
  it("counts the files and lines of the last turn's edits", () => {
    const entries = [
      tool("old", { status: "completed", diffs: [{ path: "/w/x.ts", added: 9, removed: 9 }] }),
      user(),
      tool("a", { status: "completed", diffs: [{ path: "/w/a.ts", added: 3, removed: 1 }] }),
      tool("b", {
        status: "completed",
        diffs: [
          { path: "/w/a.ts", added: 2, removed: 0 },
          { path: "/w/b.ts", added: 1, removed: 4 },
        ],
      }),
      tool("f", { status: "failed", diffs: [{ path: "/w/c.ts", added: 5, removed: 5 }] }),
    ];
    expect(turnSummary(entries)).toEqual({ files: 2, added: 6, removed: 5 });
  });
});

describe("turn changes", () => {
  const entries: AgentEntry[] = [
    tool("old", { status: "completed", locations: ["/w/x.ts"] }),
    user(),
    tool("a", { status: "completed", focus: { path: "/w/a.ts", line: 9 } }),
    tool("r", { kind: "read", status: "completed", locations: ["/w/r.ts"] }),
    tool("f", { status: "failed", locations: ["/w/f.ts"] }),
    tool("b", {
      status: "completed",
      locations: ["/w/b.ts"],
      diffs: [
        { path: "/w/b.ts", added: 1, removed: 1, oldText: "x", newText: "y" },
        { path: "/w/other.ts", added: 1, removed: 0, newText: "z" },
      ],
    }),
    tool("c", { status: "running", locations: ["/w/a.ts"] }),
  ];
  const changes = turnChanges(entries);

  it("lists the current turn's edits in order, skipping reads, failures and earlier turns", () => {
    expect(changes.map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(changes[0]).toMatchObject({ path: "/w/a.ts", line: 9, edits: [] });
    expect(changes[1]).toMatchObject({ path: "/w/b.ts", line: null, edits: [{ oldText: "x", newText: "y" }] });
  });

  it("stands on the latest change until the user steps to another", () => {
    expect(changeIndex(changes, null)).toBe(2);
    expect(changeIndex(changes, "a")).toBe(0);
    // A change of an earlier turn: back to the latest.
    expect(changeIndex(changes, "old")).toBe(2);
    expect(changeIndex([], null)).toBe(-1);
  });

  it("steps to the previous and next change, not past either end", () => {
    expect(steppedChange(changes, null, -1)?.id).toBe("b");
    expect(steppedChange(changes, null, 1)).toBeNull();
    expect(steppedChange(changes, "b", 1)?.id).toBe("c");
    expect(steppedChange(changes, "a", -1)).toBeNull();
    expect(steppedChange([], null, -1)).toBeNull();
  });

  it("labels a location by file and 1-based line", () => {
    expect(locationLabel("/w/Foo.cs", 357)).toBe("Foo.cs:358");
    expect(locationLabel("/w/Foo.cs", null)).toBe("Foo.cs");
  });
});

describe("the window a command shows its work in", () => {
  it("is the descriptor's, not a guess from the title", () => {
    expect(commandToolWindow(tool("a", { kind: "execute", title: "Run pnpm build", surface: "run" }))).toBe("run");
    expect(commandToolWindow(tool("b", { kind: "execute", title: "Build project", surface: "build" }))).toBe("build");
    expect(commandToolWindow(tool("c", { kind: "execute", title: "cargo build" }))).toBe("run");
  });
});

describe("the command the bar follows", () => {
  it("is an IDE tool's, never the agent's own shell", () => {
    const run = tool("r", { kind: "execute", title: "Run pnpm test", surface: "run" });
    expect(runningCommand([user(), run])).toBe(run);
    // A native session's own Bash runs outside the IDE's windows: no Run window to show or re-attach to.
    expect(runningCommand([user(), tool("b", { kind: "execute", title: "Bash", command: "pnpm test" })])).toBeNull();
    expect(runningCommand([user(), { ...run, status: "completed" }])).toBeNull();
  });
});
