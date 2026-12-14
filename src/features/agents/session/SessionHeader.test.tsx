import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentEntry, AgentTask, ProjectInfo } from "@/bindings";
import { useProject } from "@/platform/project";
import { registerSessionHeaderItem } from "@/workbench/contributions";
import styles from "../Session.module.css";
import { useAgents } from "../store";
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

  it("puts start items before the agent's name and inline items after the facts", () => {
    const offStart = registerSessionHeaderItem({
      id: "t.start",
      placement: "start",
      component: () => <i>StartItem</i>,
    });
    const offInline = registerSessionHeaderItem({
      id: "t.inline",
      component: () => <i>InlineItem</i>,
    });
    render(<SessionHeader task={task} head={null} entriesRevision={0} entries={[]} onFocusComposer={() => {}} />);
    const header = screen.getByTestId("session-header").textContent ?? "";
    expect(header.indexOf("StartItem")).toBeLessThan(header.indexOf("claude"));
    expect(header.indexOf("InlineItem")).toBeGreaterThan(header.indexOf("claude"));
    offStart();
    offInline();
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

  describe("for a session that works through the IDE in a worktree", () => {
    afterEach(() => useProject.setState({ project: null }));
    const workbench = { ...task, toolProfile: "workbench" as const };
    const at = (root: string) =>
      useProject.setState({
        project: {
          root,
          name: "caching",
          workspace: null,
        } as unknown as ProjectInfo,
      });

    it("names the worktree it works in when this window shows it", () => {
      at("/wt/caching");
      render(
        <SessionHeader task={workbench} head={null} entriesRevision={0} entries={[]} onFocusComposer={() => {}} />,
      );
      expect(screen.getByTestId("session-worktree-place")).toHaveTextContent("caching");
      expect(screen.queryByRole("button", { name: /^Show worktree/ })).toBeNull();
    });

    it("offers to move the window onto the worktree when it shows another checkout", () => {
      at("/p/main");
      render(
        <SessionHeader task={workbench} head={null} entriesRevision={0} entries={[]} onFocusComposer={() => {}} />,
      );
      expect(screen.getByRole("button", { name: "Show worktree caching here" })).toHaveTextContent("Show Here");
    });
  });

  describe("for a session waiting on what it prepared", () => {
    afterEach(() =>
      useAgents.setState({
        awaitingCommit: new Set(),
        awaitingPush: new Set(),
      }),
    );

    it("says a commit waits, with the way to the Commit window", () => {
      useAgents.setState({ awaitingCommit: new Set([task.id]) });
      render(<SessionHeader task={task} head={null} entriesRevision={0} entries={[]} onFocusComposer={() => {}} />);
      expect(screen.getByRole("button", { name: "Needs you: Commit" })).toHaveAttribute(
        "data-tooltip",
        "Waiting for you · press Commit in the Commit window",
      );
    });

    it("says a push waits in the Push dialog", () => {
      useAgents.setState({ awaitingPush: new Set([task.id]) });
      render(<SessionHeader task={task} head={null} entriesRevision={0} entries={[]} onFocusComposer={() => {}} />);
      expect(screen.getByTestId("session-awaiting")).toHaveTextContent("Needs you: Push");
    });
  });
});
