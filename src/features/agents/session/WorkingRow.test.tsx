/** The end of the conversation while a prepared commit waits for the user. */
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentTask } from "@/bindings";
import { useAgents } from "../store";
import { WorkingRow } from "./WorkingRow";

const task = {
  id: "t1",
  status: "running",
  provider: "claude",
  title: "Fix",
} as AgentTask;

afterEach(() => useAgents.setState({ awaitingCommit: new Set(), awaitingPush: new Set() }));

describe("WorkingRow", () => {
  it("says the session waits for the user to commit, with a way to the Commit window", () => {
    useAgents.setState({ awaitingCommit: new Set(["t1"]) });
    render(<WorkingRow task={task} entries={[]} subagent={null} />);
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for you");
    expect(screen.getByRole("status")).toHaveTextContent("Press Commit in the Commit window.");
    expect(screen.getByRole("button", { name: "Open Commit" })).toBeInTheDocument();
  });

  it("says the session waits for the user to push in the Push dialog, even after its turn ended", () => {
    useAgents.setState({ awaitingPush: new Set(["t1"]) });
    render(<WorkingRow task={{ ...task, status: "ready" }} entries={[]} subagent={null} />);
    expect(screen.getByRole("status")).toHaveTextContent("Press Push in the Push dialog.");
  });
});
