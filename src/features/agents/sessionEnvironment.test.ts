import { describe, expect, it } from "vitest";
import type { AgentTask } from "@/bindings";
import {
  detectTicket,
  intendedCheckout,
  isTrunk,
  planWindow,
  pullDecision,
  ticketBranch,
  worktreeFolder,
  worktreesDirOf,
} from "./sessionEnvironment";

const task = (patch: Partial<AgentTask> = {}) =>
  ({
    id: "t1",
    title: "[ORD-719] Store the certification round in its own table",
    status: "ready",
    isolation: "local",
    cwd: "/r/Orders",
    branch: "feature/ORD-636-cfi-farms-list",
    workflow: null,
    ...patch,
  }) as AgentTask;

const MAIN = { path: "/r/Orders", branch: "feature/ORD-636-cfi-farms-list", main: true };

describe("the ticket a session names", () => {
  it("reads the key of a [KEY] chat name and tags it as the task or a review", () => {
    expect(detectTicket(task())).toEqual({ key: "ORD-719", tag: "task" });
    expect(detectTicket(task({ title: "[ORD-511] PR 4021 · Sam O. · Add pagination" }))).toEqual({
      key: "ORD-511",
      tag: "review",
    });
    expect(detectTicket(task({ title: "ord-12: look at logs" }))).toEqual({ key: "ORD-12", tag: null });
  });

  it("falls back to the branch, and leaves a session that has a ticket or tag alone", () => {
    expect(detectTicket(task({ title: "Fix the farms list" }))).toEqual({ key: "ORD-636", tag: null });
    expect(detectTicket(task({ workflow: { ticketKey: "ORD-1" } }))).toBeNull();
    expect(detectTicket(task({ workflow: { tag: "research" } }))).toEqual({ key: "ORD-719", tag: null });
    expect(detectTicket(task({ title: "Explore", branch: "main" }))).toBeNull();
  });
});

describe("the checkout a session is attached to", () => {
  it("is its worktree when it has one", () => {
    const t = task({ isolation: "worktree", cwd: "/r/Orders.worktrees/ORD-719", branch: "feature/ORD-719-x" });
    expect(intendedCheckout(t, { prBranch: "other" })).toEqual({
      kind: "worktree",
      path: "/r/Orders.worktrees/ORD-719",
      branch: "feature/ORD-719-x",
    });
  });

  it("is the PR's source branch first", () => {
    expect(intendedCheckout(task(), { prBranch: "feature/ORD-719-certification-round-table" })).toEqual({
      kind: "branch",
      branch: "feature/ORD-719-certification-round-table",
      source: "pr",
    });
  });

  it("ignores a shared-checkout branch of another ticket and finds the ticket's own", () => {
    const branches = [
      { name: "origin/feature/ORD-719-certification-round-table", remote: true, lastCommitMs: 5 },
      { name: "feature/ORD-636-cfi-farms-list", remote: false, lastCommitMs: 9 },
    ];
    expect(intendedCheckout(task(), { branches })).toEqual({
      kind: "branch",
      branch: "feature/ORD-719-certification-round-table",
      source: "ticket",
    });
    expect(intendedCheckout(task())).toBeNull();
  });

  it("is the session's own topic branch of the same ticket, never the trunk", () => {
    expect(intendedCheckout(task({ branch: "feature/ORD-719-x" }))).toMatchObject({
      branch: "feature/ORD-719-x",
      source: "task",
    });
    expect(intendedCheckout(task({ title: "Explore", branch: "feature/other" }))).toMatchObject({ source: "task" });
    expect(intendedCheckout(task({ title: "Explore", branch: "main" }), { prBranch: "main" })).toBeNull();
    expect(isTrunk("origin/master")).toBe(true);
  });

  it("prefers a local ticket branch over a remote one", () => {
    const branches = [
      { name: "origin/fix/ORD-7-a", remote: true, lastCommitMs: 9 },
      { name: "feature/ORD-7-b", remote: false, lastCommitMs: 1 },
    ];
    expect(ticketBranch(branches, "ORD-7")).toBe("feature/ORD-7-b");
    expect(ticketBranch(branches, "ORD-8")).toBeNull();
  });
});

describe("what the window does", () => {
  const branch = { kind: "branch", branch: "feature/ORD-719-round", source: "pr" } as const;

  it("stays when it shows the checkout already", () => {
    const wt = { kind: "worktree", path: "/r/Orders.worktrees/ORD-719", branch: null } as const;
    expect(planWindow(wt, { shown: ["/r/Orders.worktrees/ORD-719/"], worktrees: [], ticketKey: null })).toEqual({
      kind: "stay",
      path: "/r/Orders.worktrees/ORD-719",
    });
    const onIt = [{ ...MAIN, branch: "feature/ORD-719-round" }];
    expect(planWindow(branch, { shown: ["/r/Orders"], worktrees: onIt, ticketKey: "ORD-719" })).toEqual({
      kind: "stay",
      path: "/r/Orders",
    });
  });

  it("moves the session into a new worktree for a branch no checkout has, leaving the shared checkout alone", () => {
    expect(planWindow(branch, { shown: ["/r/Orders"], worktrees: [MAIN], ticketKey: "ORD-719" })).toEqual({
      kind: "moveSession",
      branch: "feature/ORD-719-round",
      folder: "ORD-719",
    });
  });

  it("reuses a managed worktree on the branch, and only shows one elsewhere", () => {
    const managed = { path: "/r/Orders.worktrees/round", branch: "feature/ORD-719-round", main: false };
    expect(planWindow(branch, { shown: ["/r/Orders"], worktrees: [MAIN, managed], ticketKey: null })).toEqual({
      kind: "moveSession",
      branch: "feature/ORD-719-round",
      folder: "round",
    });
    const own = { path: "/elsewhere/round", branch: "feature/ORD-719-round", main: false };
    expect(planWindow(branch, { shown: ["/r/Orders"], worktrees: [MAIN, own], ticketKey: null })).toEqual({
      kind: "show",
      path: "/elsewhere/round",
      branch: "feature/ORD-719-round",
    });
  });

  it("names folders after the ticket, else the branch", () => {
    expect(worktreeFolder(null, "feature/Some Branch")).toBe("feature-some-branch");
    expect(worktreesDirOf("/r/Orders")).toBe("/r/Orders.worktrees");
  });
});

describe("when to pull", () => {
  const info = { head: "feature/x", upstream: "origin/feature/x", ahead: 0, behind: 2, operation: null };

  it("fast-forwards a clean checkout that is behind", () => {
    expect(pullDecision(info, 0, false)).toEqual({ kind: "pull", commits: 2 });
    expect(pullDecision({ ...info, behind: 0 }, 3, true)).toEqual({ kind: "upToDate" });
  });

  it("refuses with local changes, local commits, an operation or a running turn", () => {
    expect(pullDecision(info, 1, false)).toEqual({ kind: "localChanges", commits: 2 });
    expect(pullDecision({ ...info, operation: "merge" }, 0, false)).toEqual({ kind: "localChanges", commits: 2 });
    expect(pullDecision({ ...info, ahead: 1 }, 0, false)).toEqual({ kind: "diverged", commits: 2 });
    expect(pullDecision(info, 0, true)).toEqual({ kind: "busy", commits: 2 });
  });

  it("does nothing without an upstream or on a detached HEAD", () => {
    expect(pullDecision({ ...info, upstream: null }, 0, false)).toEqual({ kind: "noUpstream" });
    expect(pullDecision({ ...info, head: null }, 0, false)).toEqual({ kind: "noUpstream" });
    expect(pullDecision(null, 0, false)).toEqual({ kind: "noUpstream" });
  });
});
