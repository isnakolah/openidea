import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TurnReport } from "../timeline";
import type { RowTask } from "./shared";

const calls = vi.hoisted(() => ({
  changes: [] as string[],
  diffs: [] as Array<[string, string]>,
  actions: [] as Array<[string, unknown]>,
}));

vi.mock("./ChangesTab", () => ({
  openTaskChanges: (task: string) => calls.changes.push(task),
  openChangeDiff: async (task: RowTask, path: string, scope: string) => {
    calls.diffs.push([path, scope]);
    return task;
  },
}));
vi.mock("@/platform/actions", async (original) => ({
  ...(await original<typeof import("@/platform/actions")>()),
  executeAction: async (id: string, arg: unknown) => {
    calls.actions.push([id, arg]);
  },
}));

import { TurnSummary } from "./TurnSummary";

const task: RowTask = {
  id: "T",
  provider: "codex",
  cwd: "/project",
  status: "ready",
  error: null,
  isolation: "local",
  branch: null,
  base: null,
  capabilities: { fork: true, rollback: true },
};

const report = (over: Partial<TurnReport> = {}): TurnReport => ({
  prompt: 4,
  files: [
    { path: "/project/docs/architecture.md", change: "added", added: 128, removed: 0 },
    { path: "/project/README.md", change: "modified", added: 9, removed: 34 },
    { path: "/project/src/Generated.cs", change: "modified", added: 31, removed: 2 },
    { path: "/project/src/a.cs", change: "modified", added: 1, removed: 1 },
    { path: "/project/old.cs", change: "deleted", added: 0, removed: 3 },
  ],
  added: 169,
  removed: 40,
  commands: 2,
  checks: [{ command: "cd /project && pnpm docs:build", kind: "check", passed: true }],
  tookMs: 32 * 60_000,
  ...over,
});

const card = () => screen.getByRole("region", { name: "Turn summary" });

beforeEach(() => {
  calls.changes = [];
  calls.diffs = [];
  calls.actions = [];
});

describe("TurnSummary", () => {
  it("sums up the turn: time, totals, the most changed files and what it checked", () => {
    render(<TurnSummary task={task} report={report()} turn={2} canRollBack canFork />);
    expect(within(card()).getByText("Finished in 32m 00s")).toBeInTheDocument();
    expect(card()).toHaveTextContent("5 files +169 −40");
    const files = within(card())
      .getAllByRole("button")
      .filter((b) => b.title.startsWith("/project/"));
    expect(files.map((b) => b.textContent)).toEqual([
      "docs/architecture.md+128",
      "README.md+9−34",
      "src/Generated.cs+31−2",
    ]);
    expect(within(files[0]!).getByRole("img", { name: "Added" })).toBeInTheDocument();
    const checks = within(card()).getByRole("list", { name: "Checks" });
    // The folder the agent moved to first is the task's own: only the command shows.
    expect(
      within(checks)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["pnpm docs:buildpassed", "No tests were run"]);
  });

  it("opens a file's diff of this turn, and the task's changes for the rest", () => {
    render(<TurnSummary task={task} report={report()} turn={2} canRollBack canFork />);
    fireEvent.click(screen.getByTitle("/project/README.md"));
    expect(calls.diffs).toEqual([["/project/README.md", "turn"]]);
    fireEvent.click(screen.getByRole("button", { name: "2 more files" }));
    fireEvent.click(screen.getByRole("button", { name: "Review Changes" }));
    expect(calls.changes).toEqual(["T", "T"]);
  });

  it("rolls the turn back and forks after it through the conversation's own actions", () => {
    render(<TurnSummary task={task} report={report()} turn={2} canRollBack canFork />);
    fireEvent.click(screen.getByRole("button", { name: "Roll Back This Turn" }));
    fireEvent.click(screen.getByRole("button", { name: "Fork" }));
    expect(calls.actions).toEqual([
      ["agents.rollBackToMessage", { task: "T", turn: 2 }],
      ["agents.forkReply", { task: "T", turn: 2 }],
    ]);
  });

  it("says how tests went when they ran, and leaves out what the agent can't do", () => {
    render(
      <TurnSummary
        task={task}
        report={report({
          files: report().files.slice(0, 1),
          checks: [{ command: "cargo test", kind: "test", passed: false }],
          tookMs: null,
        })}
        turn={0}
        canRollBack={false}
        canFork={false}
      />,
    );
    expect(within(card()).getByText("Finished")).toBeInTheDocument();
    expect(card()).toHaveTextContent("1 file +169 −40");
    expect(within(card()).getByRole("listitem")).toHaveTextContent("cargo testfailed");
    expect(screen.queryByText("No tests were run")).toBeNull();
    expect(screen.queryByRole("button", { name: /more file/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Roll Back This Turn" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Fork" })).toBeNull();
  });

  it("without changed files, lists the checks only", () => {
    render(
      <TurnSummary
        task={task}
        report={report({ files: [], added: 0, removed: 0 })}
        turn={0}
        canRollBack={false}
        canFork={false}
      />,
    );
    expect(screen.queryByRole("button", { name: "Review Changes" })).toBeNull();
    expect(screen.queryByText("No tests were run")).toBeNull();
    expect(within(card()).getByRole("listitem")).toHaveTextContent("pnpm docs:buildpassed");
  });
});
