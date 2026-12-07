import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { AgentChange, AgentEntry, AgentTask } from "@/bindings";
import styles from "../Session.module.css";
import { SessionStatus, abbreviateCount, shortDuration } from "./SessionStatus";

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

describe("the session status line", () => {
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

  it("holds the context and the turn's time once, and both change counts", () => {
    const change: AgentChange = {
      path: "/wt/caching/a.cs",
      relPath: "a.cs",
      kind: "modified",
      added: 2540,
      removed: 312,
      oldPath: null,
      repo: null,
    };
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
    render(
      <SessionStatus
        task={task}
        head={null}
        changes={[change]}
        commits={[]}
        entries={entries}
        effortAnnouncement={null}
        onOpenChanges={() => {}}
      />,
    );
    const chip = screen.getByRole("button", { name: "1 changed file +2540 −312" });
    expect(chip.querySelector(`.${styles.countFull}`)).toHaveTextContent("+2540");
    expect(chip.querySelector(`.${styles.countShort}`)).toHaveTextContent("+2.5k");
    expect(chip).toHaveTextContent("−312");
    expect(screen.getAllByRole("button", { name: /^Context window/ })).toHaveLength(1);
    expect(screen.getByText("21m")).toHaveAttribute("data-tooltip", "Time working");
    const worktree = screen.getByRole("button", { name: "Worktree" });
    expect(worktree.querySelector(`.${styles.worktreeText}`)).toHaveTextContent("Worktree");
  });
});
