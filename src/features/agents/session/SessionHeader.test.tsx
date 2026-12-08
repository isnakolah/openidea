import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { AgentEntry, AgentTask } from "@/bindings";
import styles from "../Session.module.css";
import { SessionHeader, abbreviateCount, shortDuration } from "./SessionHeader";

const task: AgentTask = {
  id: "s1",
  title: "Caching",
  provider: "claude",
  model: null,
  status: "running",
  isolation: "worktree",
  cwd: "/wt/caching",
  branch: "lets-explore-how-to-improve-caching",
  base: null,
  baseCommit: null,
  error: null,
  createdMs: 1,
  updatedMs: 1,
  config: [],
  commands: [],
  usage: { used: 14_000, size: 200_000, cost: null },
  queue: [],
};

describe("the session header", () => {
  it("abbreviates large counts and keeps small ones whole", () => {
    expect(abbreviateCount(312)).toBe("312");
    expect(abbreviateCount(2540)).toBe("2.5k");
    expect(abbreviateCount(2000)).toBe("2k");
    expect(abbreviateCount(12_400)).toBe("12k");
    expect(abbreviateCount(1_250_000)).toBe("1.2M");
  });

  it("shows the turn's time at a glance", () => {
    expect(shortDuration(42_000)).toBe("42s");
    expect(shortDuration(21 * 60_000 + 58_000)).toBe("21m");
    expect(shortDuration(65 * 60_000)).toBe("1h 05m");
  });

  it("holds the context and the turn's time once, and names the worktree", () => {
    const entries: AgentEntry[] = [
      {
        type: "user",
        text: "Go",
        attachments: [],
        images: [],
        sentMs: Date.now() - 21 * 60_000,
        doneMs: null,
        steered: false,
      } as AgentEntry,
    ];
    render(<SessionHeader task={task} head={null} entriesRevision={0} entries={entries} onFocusComposer={() => {}} />);
    expect(screen.getAllByRole("button", { name: /^Context window/ })).toHaveLength(1);
    expect(screen.getByText("21m")).toHaveAttribute("data-tooltip", "Time working");
    const worktree = screen.getByRole("button", { name: "Worktree" });
    expect(worktree.querySelector(`.${styles.worktreeText}`)).toHaveTextContent("Worktree");
  });

  it("says which tools a Claude Code session works with", () => {
    const { unmount } = render(
      <SessionHeader
        task={{ ...task, toolProfile: "workbench" }}
        head={null}
        entriesRevision={0}
        entries={[]}
        onFocusComposer={() => {}}
      />,
    );
    expect(screen.getByTestId("tool-profile")).toHaveTextContent("Edits and commands: IDE only");
    unmount();
    render(
      <SessionHeader
        task={{ ...task, toolProfile: "native" }}
        head={null}
        entriesRevision={0}
        entries={[]}
        onFocusComposer={() => {}}
      />,
    );
    expect(screen.getByTestId("tool-profile")).toHaveTextContent("Own tools");
  });

  it("names no tool profile for another agent", () => {
    render(
      <SessionHeader
        task={{ ...task, provider: "codex" }}
        head={null}
        entriesRevision={0}
        entries={[]}
        onFocusComposer={() => {}}
      />,
    );
    expect(screen.queryByTestId("tool-profile")).toBeNull();
  });
});
