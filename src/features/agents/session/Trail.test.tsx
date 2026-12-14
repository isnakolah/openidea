import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentEntry, AgentTask } from "@/bindings";
import { useAgents } from "../store";
import { Trail } from "./Trail";

const task = {
  id: "t1",
  status: "running",
  provider: "claude",
  title: "Fix",
} as AgentTask;
const tool = (id: string, kind: string, surface: string | null, title = id) =>
  ({
    type: "tool",
    id,
    title,
    kind,
    surface,
    status: "completed",
    locations: [],
    output: null,
    diffs: [],
  }) as AgentEntry;

afterEach(() => useAgents.setState({ awaitingCommit: new Set() }));

describe("Trail", () => {
  it("groups the calls by phase, with what the agent said, and says when a prepared commit waits", () => {
    useAgents.setState({ awaitingCommit: new Set(["t1"]) });
    const entries: AgentEntry[] = [
      { type: "user", text: "Fix it", attachments: [] } as AgentEntry,
      tool("grep", "search", null, 'grep "x"'),
      { type: "agent", text: "Fixing the handler." } as AgentEntry,
      tool("edit", "edit", "editor", "Edit a.ts"),
      tool("test", "execute", "run", "Run tests"),
      tool("prep", "other", "commit", "Prepare commit"),
    ];
    render(<Trail task={task} entries={entries} />);
    expect(screen.getAllByTestId("trail-phase").map((p) => p.textContent)).toEqual([
      "Understand",
      "Implement",
      "Dev QA",
      "Commit",
    ]);
    expect(screen.getByText("Fixing the handler.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Press Commit in the Commit window.");
  });
});
