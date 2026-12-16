import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TurnReport } from "../timeline";
import type { RowTask } from "./shared";

const calls = vi.hoisted(() => ({
  diffs: [] as Array<[string[], number]>,
  actions: [] as Array<[string, unknown]>,
}));

vi.mock("./ChangesTab", () => ({
  openTurnDiffs: async (_task: RowTask, files: { path: string }[], at = 0) => {
    calls.diffs.push([files.map((f) => f.path), at]);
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
    {
      path: "/project/docs/architecture.md",
      change: "added",
      added: 128,
      removed: 0,
    },
    { path: "/project/README.md", change: "modified", added: 9, removed: 34 },
    {
      path: "/project/src/Generated.cs",
      change: "modified",
      added: 31,
      removed: 2,
    },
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
const line = (text: RegExp | string) => screen.getByText(text).closest("summary")!;

beforeEach(() => {
  calls.diffs = [];
  calls.actions = [];
});

describe("TurnSummary", () => {
  it("sums up the turn in two lines that open to the most changed files and the checks", () => {
    render(<TurnSummary task={task} report={report()} turn={2} canRollBack />);
    expect(card()).toHaveTextContent(/^1 check passedChanged 5 files\+169 −40$/);
    fireEvent.click(line("Changed 5 files"));
    const files = within(card())
      .getAllByRole("button")
      .filter((b) => b.title.startsWith("/project/"));
    expect(files.map((b) => b.textContent)).toEqual([
      "docs/architecture.md+128",
      "README.md+9−34",
      "src/Generated.cs+31−2",
    ]);
    expect(within(files[0]!).getByRole("img", { name: "Added" })).toBeInTheDocument();
    expect(card()).toHaveTextContent("No tests were run");
    fireEvent.click(line("1 check passed"));
    const checks = within(card()).getByRole("list", { name: "Checks" });
    // The folder the agent moved to first is the task's own: only the command shows.
    expect(
      within(checks)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["pnpm docs:buildpassed"]);
  });

  it("reviews the files it lists, against the turn's start, from the one clicked", () => {
    render(<TurnSummary task={task} report={report()} turn={2} canRollBack />);
    fireEvent.click(line("Changed 5 files"));
    const all = report().files.map((f) => f.path);
    fireEvent.click(screen.getByTitle("/project/README.md"));
    fireEvent.click(screen.getByRole("button", { name: "2 more files" }));
    fireEvent.click(screen.getByRole("button", { name: "Review Changes" }));
    expect(calls.diffs).toEqual([
      [all, 1],
      [all, 3],
      [all, 0],
    ]);
  });

  it("rolls the turn back through the conversation's own action; Fork stays on the reply's line", () => {
    render(<TurnSummary task={task} report={report()} turn={2} canRollBack />);
    fireEvent.click(line("Changed 5 files"));
    fireEvent.click(screen.getByRole("button", { name: "Roll Back This Turn" }));
    expect(screen.queryByRole("button", { name: "Fork" })).toBeNull();
    expect(calls.actions).toEqual([["agents.rollBackToMessage", { task: "T", turn: 2 }]]);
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
      />,
    );
    expect(line("Changed 1 file")).toHaveTextContent("+169 −40");
    // A failure is open from the start.
    expect(line("1 of 1 checks failed")).toBeVisible();
    expect(within(card()).getByRole("listitem")).toHaveTextContent("cargo testfailed");
    fireEvent.click(line("Changed 1 file"));
    expect(screen.queryByText("No tests were run")).toBeNull();
    expect(screen.queryByRole("button", { name: /more file/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Roll Back This Turn" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Fork" })).toBeNull();
  });

  it("without changed files, lists the checks only", () => {
    render(
      <TurnSummary task={task} report={report({ files: [], added: 0, removed: 0 })} turn={0} canRollBack={false} />,
    );
    fireEvent.click(line("1 check passed"));
    expect(screen.queryByText(/^Changed/)).toBeNull();
    expect(within(card()).getByRole("listitem")).toHaveTextContent("pnpm docs:buildpassed");
  });
});
