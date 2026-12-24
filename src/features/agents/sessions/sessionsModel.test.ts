import { describe, expect, it } from "vitest";
import type { AgentTask, AgentWorkStatus } from "@/bindings";
import { deriveWorkItems } from "../workItems";
import { initialRow, recencyOf, sessionGroups, similarSession, taskRow, workOf, type ListInput } from "./sessionsModel";

/** 3 pm on a Thursday: the recency groups count from it. */
const NOW = new Date(2026, 11, 17, 15, 0).getTime();
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function task(id: string, patch: Partial<AgentTask> = {}): AgentTask {
  return {
    id,
    title: id,
    status: "ready",
    isolation: "worktree",
    provider: "claude",
    model: null,
    cwd: `/wt/${id}`,
    branch: `agent/${id}`,
    base: "main",
    baseCommit: "abc1234",
    error: null,
    createdMs: 0,
    updatedMs: 0,
    config: [],
    commands: [],
    usage: null,
    queue: [],
    ...patch,
  } as AgentTask;
}

const status = (id: string, patch: Partial<AgentWorkStatus> = {}): AgentWorkStatus => ({
  task: id,
  worktree: true,
  worktreeRemoved: false,
  branchExists: true,
  unmerged: 0,
  commits: 0,
  target: "main",
  uncommitted: 0,
  ...patch,
});

function input(tasks: AgentTask[], patch: Partial<ListInput> = {}): ListInput {
  return {
    tasks,
    status: new Map(),
    items: [],
    waiting: new Set(),
    current: null,
    previous: null,
    query: "",
    suggestions: [],
    newPlace: "new worktree from main",
    now: NOW,
    ...patch,
  };
}

const shape = (l: ListInput) => sessionGroups(l).map((g) => [g.group, g.rows.map((r) => r.id)]);

describe("sessionGroups", () => {
  it("lists sessions by when they were last worked on, newest first, then suggestions and removed worktrees", () => {
    const tasks = [
      task("ask", { status: "needsInput", updatedMs: NOW - HOUR }),
      task("run", { status: "running", updatedMs: NOW - 10 * 60 * 1000 }),
      task("done", { updatedMs: NOW - 2 * DAY }),
      task("older", { updatedMs: NOW - 20 * DAY }),
      task("gone"),
      task("old", { status: "archived" }),
    ];
    const l = input(tasks, {
      status: new Map([["gone", status("gone", { worktreeRemoved: true })]]),
      suggestions: [{ id: "todo", icon: "todo", text: "Do the TODO", source: "a.cs:3", prompt: "Do it" }],
    });
    expect(shape(l)).toEqual([
      ["today", ["run", "ask"]],
      ["week", ["done"]],
      ["older", ["older"]],
      ["suggestions", ["suggest:todo"]],
      ["removed", ["gone"]],
    ]);
    // Each row keeps its own state, wherever its time puts it.
    expect(sessionGroups(l)[0]!.rows.map((r) => r.kind)).toEqual(["running", "waiting"]);
  });

  it("marks a session waiting on a commit or push it prepared as waiting, and says which", () => {
    const tasks = [task("commit", { status: "running" }), task("push"), task("old", { status: "archived" })];
    const l = input(tasks, {
      awaiting: new Map([
        ["commit", "commit"],
        ["push", "push"],
        ["old", "commit"],
      ]),
    });
    const groups = sessionGroups(l);
    expect(shape(l)).toEqual([["older", ["commit", "push"]]]);
    const rows = groups[0]!.rows;
    expect(rows.map((r) => r.kind)).toEqual(["waiting", "waiting"]);
    expect(rows.map((r) => r.work)).toEqual([
      { label: "Needs you: Commit", tone: "orange" },
      { label: "Needs you: Push", tone: "orange" },
    ]);
  });

  it("keeps a failed session's state on its row", () => {
    const l = input([task("broke", { status: "failed", updatedMs: NOW })]);
    expect(shape(l)).toEqual([["today", ["broke"]]]);
    expect(sessionGroups(l)[0]!.rows[0]!.kind).toBe("failed");
  });

  it("while typing, shows the new session first and the matching sessions under it", () => {
    const l = input([task("Harden login"), task("Cache roadmap")], { query: "login" });
    expect(shape(l)).toEqual([
      ["new", ["new"]],
      ["matching", ["Harden login"]],
    ]);
    expect(sessionGroups(l)[0]!.rows[0]).toMatchObject({ title: "login", place: "new worktree from main" });
  });

  it("names where each session works and tags the current and previous ones", () => {
    const rows = sessionGroups(
      input([task("wt"), task("here", { isolation: "local", branch: null })], { current: "wt", previous: "here" }),
    ).flatMap((g) => g.rows);
    expect(rows.map((r) => [r.id, r.chip, r.place, r.tag])).toEqual([
      ["wt", "worktree", "agent/wt", "current"],
      ["here", "local", "main checkout", "previous"],
    ]);
  });
});

describe("recencyOf", () => {
  it("counts today from midnight and the week as the six days before it", () => {
    const midnight = new Date(2026, 11, 17).getTime();
    expect(recencyOf(midnight, NOW)).toBe("today");
    expect(recencyOf(midnight - 1, NOW)).toBe("week");
    expect(recencyOf(midnight - 6 * DAY, NOW)).toBe("week");
    expect(recencyOf(midnight - 6 * DAY - 1, NOW)).toBe("older");
  });
});

describe("workOf", () => {
  it.each([
    [status("t", { unmerged: 2, commits: 2 }), "Not merged", "orange"],
    [status("t", { commits: 1 }), "Merged", "green"],
    [status("t", { uncommitted: 3 }), "Not committed", "orange"],
    [status("t"), "Nothing to merge", "grey"],
  ])("tells the work apart", (s, label, tone) => {
    expect(workOf(task("t"), s)).toEqual({ label, tone });
  });

  it("has nothing to merge for a session in the main checkout", () => {
    expect(workOf(task("t", { isolation: "local" }), undefined)).toEqual({ label: "Nothing to merge", tone: "grey" });
  });
});

describe("initialRow", () => {
  it("starts on the previous session, else the current one, even when another needs you", () => {
    const tasks = [task("a", { status: "needsInput" }), task("b"), task("c")];
    const groups = sessionGroups(input(tasks, { current: "b" }));
    expect(initialRow(groups, null, "c")).toBe("c");
    expect(initialRow(groups, null, null)).toBe("b");
    expect(initialRow(groups, "a", "c")).toBe("a");
    expect(initialRow(groups, null, "gone")).toBe("b");
  });
});

describe("similarSession", () => {
  it("finds a matching session with unmerged commits", () => {
    const l = input([task("login one"), task("login two")], {
      query: "login",
      status: new Map([["login two", status("login two", { unmerged: 3 })]]),
    });
    expect(similarSession(sessionGroups(l), l.status)?.id).toBe("login two");
  });
});

describe("sessionGroups by ticket", () => {
  const items = (tasks: AgentTask[]) =>
    deriveWorkItems(tasks, { organize: { groups: [], groupOf: {}, pinned: [] } as never });

  it("groups sessions under their workflow ticket, else their branch's key, the latest ticket first", () => {
    const tasks = [
      task("grouped", { branch: "main", isolation: "local", workflow: { ticketKey: "CRT-719" }, updatedMs: 5 }),
      task("branch", { branch: "feature/CRT-719-round", updatedMs: 2 }),
      task("other", { branch: "feature/CRT-670-scra", updatedMs: 9 }),
      task("loose", { branch: "main", isolation: "local", updatedMs: 1 }),
    ];
    const groups = sessionGroups(input(tasks, { items: items(tasks), grouping: "ticket" }));
    expect(groups.map((g) => [g.group, g.ticket?.key ?? null, g.rows.map((r) => r.id)])).toEqual([
      ["ticket", "CRT-670", ["other"]],
      ["ticket", "CRT-719", ["grouped", "branch"]],
      ["noTicket", null, ["loose"]],
    ]);
  });

  it("says the ticket's key once in a group whose title begins with it", () => {
    const tasks = [task("late", { branch: "feature/CRT-719-round", updatedMs: 2 })];
    const titled = (title: string) => items(tasks).map((i) => ({ ...i, title }));
    const ticket = (title: string) =>
      sessionGroups(input(tasks, { items: titled(title), grouping: "ticket" }))[0]!.ticket;
    expect(ticket("CRT-719: Store the round")).toEqual({ key: "CRT-719", title: "Store the round" });
    expect(ticket("[CRT-719]")).toEqual({ key: "CRT-719", title: null });
  });

  it("lists review sessions without a ticket under the workflow's review group", () => {
    const tasks = [
      task("rev", { branch: "pr-8800", isolation: "local", workflow: { tag: "review" }, updatedMs: 3 }),
      task("loose", { branch: "main", isolation: "local", updatedMs: 1 }),
    ];
    const grouped = sessionGroups(
      input(tasks, { items: items(tasks), grouping: "ticket", reviewGroup: "Orders PR Reviews" }),
    );
    expect(grouped.map((g) => [g.group, g.name ?? null, g.rows.map((r) => r.id)])).toEqual([
      ["reviewGroup", "Orders PR Reviews", ["rev"]],
      ["noTicket", null, ["loose"]],
    ]);
    const plain = sessionGroups(input(tasks, { items: items(tasks), grouping: "ticket" }));
    expect(plain.map((g) => g.group)).not.toContain("reviewGroup");
  });

  it("shows only sessions with the chosen tag, without suggestions", () => {
    const tasks = [
      task("research", { workflow: { tag: "research" } }),
      task("review", { workflow: { tag: "review" } }),
      task("none"),
    ];
    const suggestions = [{ id: "todo", icon: "bulb", text: "Fix it", source: "TODO", prompt: "Fix it" }];
    expect(shape(input(tasks, { tag: "research", suggestions }))).toEqual([["older", ["research"]]]);
    expect(shape(input(tasks, { tag: "all", suggestions })).map(([g]) => g)).toEqual(["older", "suggestions"]);
  });
});

describe("taskRow cues", () => {
  const input = { tasks: [], status: new Map(), items: [], waiting: new Set() } as unknown as ListInput;

  it("marks a swarm's coordinator with the team's status, and its members as members", () => {
    const lead = taskRow(
      {
        ...task("c", { swarm: { swarmId: "s", member: "coordinator" } as AgentTask["swarm"] }),
        swarmStatus: "needsInput",
      },
      input,
    );
    expect(lead.swarm).toEqual({ coordinator: true, status: "needsInput" });
    const seat = taskRow(task("m", { swarm: { swarmId: "s", member: "api" } as AgentTask["swarm"] }), input);
    expect(seat.swarm).toEqual({ coordinator: false, status: undefined });
    expect(taskRow(task("plain"), input).swarm).toBeUndefined();
  });

  it("gives a ready session with background work the icon of what runs", () => {
    const bg = [{ id: "b", kind: "local_bash" }] as unknown as AgentTask["background"];
    expect(taskRow(task("r", { background: bg }), input).background).toBe("terminal");
    expect(taskRow(task("x", { status: "running", background: bg }), input).background).toBeUndefined();
  });
});
