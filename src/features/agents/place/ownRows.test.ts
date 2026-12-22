import { describe, expect, it } from "vitest";
import type { AgentTask, AgentWorkStatus } from "@/bindings";
import { compareRow, sessionRow } from "./keys";
import { ownRows, sameRows, waited, type OwnRowsInput } from "./ownRows";
import { NOW, copy, session } from "./testAgents";

const DAY = 86_400_000;
const rows = (tasks: OwnRowsInput["tasks"], over: Partial<OwnRowsInput> = {}) =>
  ownRows({
    tasks,
    entries: new Map(),
    unread: new Set(),
    awaitingCommit: new Set(),
    awaitingPush: new Set(),
    status: new Map(),
    current: null,
    paused: () => false,
    external: [],
    now: NOW,
    ...over,
  });
const brief = (list: ReturnType<typeof rows>) => list.map((r) => `${r.group} ${r.mark} ${r.key}`);

describe("the rows of your own sessions", () => {
  it("put what needs you first, then what goes on or is of today, then the rest", () => {
    const list = rows([
      session("old", { updatedMs: NOW - 3 * DAY }),
      session("today"),
      session("busy", { status: "running", createdMs: NOW }),
      session("asks", { status: "needsInput", updatedMs: NOW - 12 * 60_000 }),
      session("shelved", { status: "archived" }),
    ]);
    expect(brief(list)).toEqual([
      "needs asks session:asks",
      "now working session:busy",
      "now done session:today",
      "finished done session:shelved",
      "finished done session:old",
    ]);
    expect(list[0]).toMatchObject({ note: "asks you", end: "12 min" });
    expect(list[2]!.note).toBe("your chat");
  });

  it("say what a prepared commit or push waits for, and name the branch of one in a worktree", () => {
    const list = rows([session("c"), session("p"), copy("w")], {
      awaitingCommit: new Set(["c"]),
      awaitingPush: new Set(["p"]),
    });
    expect(list.map((r) => r.note).sort()).toEqual(["asks you to commit", "asks you to push", "w"]);
  });

  it("keep a failed and an unread session in sight, however old", () => {
    const old = { updatedMs: NOW - 9 * DAY };
    expect(
      brief(rows([session("f", { status: "failed", ...old }), session("u", old)], { unread: new Set(["u"]) })),
    ).toEqual(["now failed session:f", "now unread session:u"]);
  });

  it("fold a session whose worktree went away, unless it is the one shown", () => {
    const status = new Map([["w", { task: "w", worktree: true, worktreeRemoved: true } as unknown as AgentWorkStatus]]);
    expect(rows([copy("w")], { status })[0]!.group).toBe("finished");
    expect(rows([copy("w")], { status, current: "w" })[0]!.group).toBe("now");
  });

  it("list a comparison as one row with its attempts under it", () => {
    const batch = (index: number, role = "attempt") =>
      ({ id: "b", index, role, label: null, total: 2 }) as unknown as NonNullable<ReturnType<typeof session>["batch"]>;
    const list = rows([
      session("two", { title: "Fix it", batch: batch(1), status: "running" }),
      session("one", { title: "Fix it", batch: batch(0) }),
    ]);
    expect(list[0]).toMatchObject({ key: compareRow("b"), title: "Fix it", mark: "working", note: "2 attempts" });
    expect(list.slice(1).map((r) => [r.key, r.parent])).toEqual([
      [sessionRow("one"), compareRow("b")],
      [sessionRow("two"), compareRow("b")],
    ]);
  });

  it("list a swarm's members under their coordinator, and one that asks on top", () => {
    const swarm = (member: string) => ({ swarmId: "s", member }) as unknown as ReturnType<typeof session>["swarm"];
    const list = rows([
      session("lead", { swarm: swarm("coordinator"), updatedMs: NOW - 3 * DAY }),
      session("a", { swarm: swarm("frontend"), status: "running" }),
      session("b", { swarm: swarm("backend"), status: "needsInput" }),
    ]);
    expect(brief(list)).toEqual(["needs asks session:b", "now waiting session:lead", "now working session:a"]);
    expect(list[2]).toMatchObject({ title: "frontend", parent: "session:lead" });
  });

  it("show a coordinator of today as waiting only while its team works", () => {
    const swarm = (member: string) => ({ swarmId: "s", member }) as unknown as ReturnType<typeof session>["swarm"];
    const team = (status: AgentTask["status"]) =>
      brief(
        rows([session("lead", { swarm: swarm("coordinator") }), session("a", { swarm: swarm("frontend"), status })]),
      );
    expect(team("running")).toEqual(["now waiting session:lead", "now working session:a"]);
    expect(team("ready")).toEqual(["now done session:lead", "now done session:a"]);
  });

  it("are the same rows only when nothing they say changed", () => {
    expect(sameRows(rows([session("a")]), rows([session("a")]))).toBe(true);
    expect(sameRows(rows([session("a")]), rows([session("a", { title: "b" })]))).toBe(false);
  });

  it("say how long something waits in minutes, then hours", () => {
    expect(waited(NOW - 90_000, NOW)).toBe("2 min");
    expect(waited(NOW - 3 * 3_600_000, NOW)).toBe("3 h");
  });
});
