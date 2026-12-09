import { describe, expect, it } from "vitest";
import type { AgentEntry, AgentTask } from "@/bindings";
import type { TaskOrganize } from "./organize";
import type { SessionAssetsData } from "./sessionAssetsModel";
import { branchIssueKey } from "@/platform/agentWorkItem";
import {
  currentWorkItem,
  deriveWorkItems,
  linksFromAssets,
  matchWorkItem,
  pendingRequest,
  sessionState,
  switcherItems,
  switcherPreselect,
  type TaskLinks,
} from "./workItems";

function task(id: string, patch: Partial<AgentTask> = {}): AgentTask {
  return {
    id,
    title: id,
    status: "ready",
    isolation: "local",
    provider: "codex",
    model: null,
    cwd: "/project",
    branch: null,
    base: null,
    baseCommit: null,
    error: null,
    createdMs: 0,
    updatedMs: 0,
    config: [],
    commands: [],
    usage: null,
    queue: [],
    ...patch,
  };
}

const NO_ORGANIZE: TaskOrganize = { groups: [], groupOf: {}, pinned: [] };

const issueLink = (key: string, title: string | null = null): TaskLinks => ({
  primary: { kind: "issue", key, title, url: `https://github.com/o/r/issues/${key.slice(1)}`, state: "open" },
  pr: null,
});

describe("branchIssueKey", () => {
  it.each([
    ["agent/8447-exhaustiveness", "#8447"],
    ["fix/8423-recompile", "#8423"],
    ["8423", "#8423"],
    ["eng-212-read-outputs", "ENG-212"],
    ["ENG-212", "ENG-212"],
    ["agent/eng-212", "ENG-212"],
    ["feature/GH-31-docs", "#31"],
    ["fix-8423-windows", "#8423"],
    ["issue_77", "#77"],
  ])("%s → %s", (branch, key) => expect(branchIssueKey(branch)).toBe(key));

  it.each(["main", "feat/hover-card", "release-2", "restructure/monorepo", "2024-05-cleanup", "v2-api", null])(
    "finds no key in %s",
    (branch) => expect(branchIssueKey(branch)).toBeNull(),
  );
});

describe("linksFromAssets", () => {
  const assets = (patch: Partial<SessionAssetsData>): SessionAssetsData => ({
    pullRequests: [],
    createdIssues: [],
    references: [],
    artifacts: [],
    ...patch,
  });
  const ref = (n: number, title = "") => ({
    key: `issue:github.com/o/r#${n}`,
    kind: "issue" as const,
    idLabel: `#${n}`,
    title: title || "o/r",
    url: `https://github.com/o/r/issues/${n}`,
    repo: "o/r",
    hasExplicitTitle: !!title,
    hasExplicitState: false,
  });
  const pr = (n: number, state: "open" | "merged" = "open") => ({
    key: `pr:github.com/o/r#${n}`,
    host: "github.com",
    repo: "o/r",
    number: n,
    idLabel: `#${n}`,
    title: `PR ${n}`,
    state,
    url: `https://github.com/o/r/pull/${n}`,
    githubRepo: "o/r",
    hasExplicitTitle: true,
    hasExplicitState: true,
  });

  it("takes the issue named first (assets list newest first) and the newest PR", () => {
    const links = linksFromAssets(
      assets({ references: [ref(9), ref(8423, "Windows recompile")], pullRequests: [pr(8431)] }),
    );
    expect(links.primary).toMatchObject({ kind: "issue", key: "#8423", title: "Windows recompile" });
    expect(links.pr).toMatchObject({ kind: "pr", key: "#8431", title: "PR 8431" });
  });

  it("falls back to the session's first PR without an issue", () => {
    const links = linksFromAssets(assets({ pullRequests: [pr(12), pr(11, "merged")] }));
    expect(links.primary).toMatchObject({ kind: "pr", key: "#11", state: "merged" });
    expect(links.pr?.key).toBe("#12");
  });

  it("finds nothing without assets", () => {
    expect(linksFromAssets(null)).toEqual({ primary: null, pr: null });
    expect(linksFromAssets(assets({}))).toEqual({ primary: null, pr: null });
  });
});

describe("deriveWorkItems", () => {
  it("places sessions by group, then assets, then branch key, then branch, else Not linked yet", () => {
    const organize: TaskOrganize = { groups: [{ id: "g1", name: "Docs" }], groupOf: { grouped: "g1" }, pinned: [] };
    const tasks = [
      task("grouped", { branch: "agent/1-x" }),
      task("linked", { branch: "agent/2-y" }),
      task("keyed", { branch: "agent/8447-exhaustiveness", isolation: "worktree", cwd: "/p.worktrees/8447" }),
      task("branched", { branch: "restructure/monorepo" }),
      task("loose"),
    ];
    const items = deriveWorkItems(tasks, {
      organize,
      linksOf: (id) => (id === "linked" || id === "grouped" ? issueLink("#8423", "Recompile on Windows") : null),
    });
    const byTask = (id: string) => items.find((i) => i.tasks.some((t) => t.id === id))!;
    expect(byTask("grouped")).toMatchObject({ id: "group:g1", key: "Docs", source: "group", title: "Docs" });
    expect(byTask("linked")).toMatchObject({ key: "#8423", source: "issue", title: "Recompile on Windows" });
    expect(byTask("keyed")).toMatchObject({
      key: "#8447",
      source: "branchKey",
      title: "keyed",
      worktree: "/p.worktrees/8447",
      branch: "agent/8447-exhaustiveness",
    });
    expect(byTask("branched")).toMatchObject({ key: "restructure/monorepo", source: "branch" });
    expect(byTask("loose")).toMatchObject({ id: "none", key: "", source: "none" });
    expect(items.at(-1)!.id).toBe("none");
  });

  it("places a session under the ticket of its workflow before its group, links and branch", () => {
    const organize: TaskOrganize = { groups: [{ id: "g1", name: "Docs" }], groupOf: { a: "g1" }, pinned: [] };
    const items = deriveWorkItems(
      [
        task("a", { branch: "feature/CRT-1-x", workflow: { ticketKey: "crt-719" } }),
        task("b", { branch: "feature/CRT-719-round" }),
      ],
      { organize, linksOf: (id) => (id === "a" ? issueLink("#8423", "Other") : null) },
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: "CRT-719", source: "ticket" });
    expect(items[0]!.tasks.map((t) => t.id).sort()).toEqual(["a", "b"]);
  });

  it("joins a session linked to an issue and one whose branch names it", () => {
    const items = deriveWorkItems(
      [task("a", { branch: "agent/8423-recompile", createdMs: 1 }), task("b", { createdMs: 2 })],
      { organize: NO_ORGANIZE, linksOf: (id) => (id === "b" ? issueLink("#8423", "Recompile") : null) },
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: "#8423", source: "issue", title: "Recompile" });
    expect(items[0]!.tasks.map((t) => t.id).sort()).toEqual(["a", "b"]);
  });

  it("titles an item after its first session when no issue title is known", () => {
    const items = deriveWorkItems(
      [
        task("later", { branch: "agent/5-x", title: "Second", createdMs: 20 }),
        task("first", { branch: "agent/5-y", title: "First", createdMs: 10 }),
      ],
      { organize: NO_ORGANIZE },
    );
    expect(items[0]!.title).toBe("First");
  });

  it("orders items waiting on the user, then running, then ready, then by activity; merged ones drop below", () => {
    const items = deriveWorkItems(
      [
        task("ready", { branch: "agent/1-a", updatedMs: 50 }),
        task("merged", { branch: "agent/2-b", updatedMs: 90 }),
        task("running", { branch: "agent/3-c", status: "running", updatedMs: 10 }),
        task("waiting", { branch: "agent/4-d", status: "needsInput", updatedMs: 1 }),
        task("failed", { branch: "agent/5-e", status: "failed", updatedMs: 99 }),
      ],
      {
        organize: NO_ORGANIZE,
        linksOf: (id) =>
          id === "merged"
            ? { primary: null, pr: { kind: "pr", key: "#20", title: null, url: "u", state: "merged" } }
            : null,
      },
    );
    expect(items.map((i) => i.key)).toEqual(["#4", "#3", "#1", "#5", "#2"]);
    expect(items.find((i) => i.key === "#2")!.pr?.key).toBe("#20");
  });

  it("orders an item's sessions by attention, then most recent", () => {
    const [item] = deriveWorkItems(
      [
        task("old", { branch: "agent/7-a", updatedMs: 1 }),
        task("new", { branch: "agent/7-b", updatedMs: 5 }),
        task("asks", { branch: "agent/7-c", status: "needsInput", updatedMs: 0 }),
      ],
      { organize: NO_ORGANIZE },
    );
    expect(item!.tasks.map((t) => t.id)).toEqual(["asks", "new", "old"]);
  });
});

describe("switcher", () => {
  const items = deriveWorkItems(
    [
      task("a", { branch: "agent/1-alpha", title: "Alpha work", updatedMs: 30 }),
      task("b", { branch: "agent/2-beta", title: "Beta work", status: "running", updatedMs: 20 }),
      task("c", { branch: "eng-212-gamma", title: "Gamma", status: "needsInput", updatedMs: 10 }),
      task("d", { branch: "agent/3-delta", title: "Delta", isolation: "worktree", cwd: "/p.worktrees/3" }),
    ],
    { organize: NO_ORGANIZE },
  );

  it("lists items waiting on the user first", () => {
    expect(switcherItems(items, "").map((i) => i.key)).toEqual(["ENG-212", "#2", "#1", "#3"]);
  });

  it("filters by key, title, branch and session title", () => {
    expect(switcherItems(items, "eng").map((i) => i.key)).toEqual(["ENG-212"]);
    expect(switcherItems(items, "beta").map((i) => i.key)).toEqual(["#2"]);
    expect(switcherItems(items, "agent/3").map((i) => i.key)).toEqual(["#3"]);
    expect(switcherItems(items, "work alpha").map((i) => i.key)).toEqual(["#1"]);
    expect(switcherItems(items, "nothing")).toEqual([]);
    expect(matchWorkItem(items[0]!, "  ")).toBe(true);
  });

  it("preselects the previous item, else the first that isn't the current one", () => {
    const list = switcherItems(items, "");
    expect(switcherPreselect(list, "ref:#1", "ref:ENG-212")).toBe(2);
    expect(switcherPreselect(list, null, "ref:ENG-212")).toBe(1);
    expect(switcherPreselect(list, "ref:gone", null)).toBe(0);
    expect(switcherPreselect([], null, null)).toBe(0);
  });

  it("knows the window's item from its worktree root, else from the conversation shown", () => {
    expect(currentWorkItem(items, "/p.worktrees/3/", "a")?.key).toBe("#3");
    expect(currentWorkItem(items, "/project", "b")?.key).toBe("#2");
    expect(currentWorkItem(items, "/project", null)).toBeNull();
  });
});

describe("session state and requests", () => {
  it("reads merged from the item's PR", () => {
    const pr = { kind: "pr" as const, key: "#9", title: null, url: "u", state: "merged" };
    expect(sessionState(task("t"), { pr })).toBe("merged");
    expect(sessionState(task("t", { status: "running" }), { pr })).toBe("running");
    expect(sessionState(task("t", { status: "needsInput" }), null)).toBe("needsInput");
  });

  it("finds the open question or permission", () => {
    const entries = [
      { type: "permission", id: 1, title: "Run ls", command: "ls", options: [], chosen: "Allow" },
      { type: "permission", id: 2, title: "Run cargo", command: "cargo nextest", options: [], chosen: null },
    ] as unknown as AgentEntry[];
    expect(pendingRequest(entries)).toEqual({ text: "cargo nextest", kind: "permission" });
    const asked = [
      {
        type: "question",
        id: "q",
        title: "Pick",
        questions: [{ question: "Which stack?", options: [] }],
        chosen: null,
      },
    ] as unknown as AgentEntry[];
    expect(pendingRequest(asked)).toEqual({ text: "Which stack?", kind: "question" });
    expect(pendingRequest(null)).toBeNull();
  });
});
