import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { AgentEntry, AgentTask, Workflow_Serialize } from "@/bindings";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { useAgents } from "../store";
import { StageStepper } from "./StageStepper";

const stages = ["ticket", "plan", "build", "prereview", "pr", "merge"].map((id) => ({
  id,
  label: id === "merge" ? "Merge" : id,
}));
const workflow = {
  version: 1,
  jira: null,
  azureDevops: null,
  stages,
  review: null,
} as unknown as Workflow_Serialize;
const task = {
  id: "t1",
  title: "x",
  workflow: { ticketKey: "CRT-719", stage: "merge", round: 1 },
} as AgentTask;
const completedCard = {
  type: "card",
  card: {
    id: "done",
    kind: "completed",
    state: "active",
    data: {},
    actions: [],
    updatedMs: 1,
  },
} as unknown as AgentEntry;

afterEach(() => {
  cleanup();
  useProjectWorkflow.setState({ workflow: null, error: null });
  useAgents.setState({ entries: new Map() });
});

describe("StageStepper", () => {
  it("reads Merge until the PR completed card is in the conversation, then Merged with every stage done", () => {
    useProjectWorkflow.setState({ workflow, error: null });
    render(<StageStepper task={task} />);
    expect(screen.getByText("Merge").closest("li")?.getAttribute("aria-current")).toBe("step");
    cleanup();
    useAgents.setState({ entries: new Map([["t1", [completedCard]]]) });
    render(<StageStepper task={task} />);
    expect(screen.queryByText("Merge")).toBeNull();
    expect(screen.getByText("Merged").closest("li")?.getAttribute("aria-current")).toBeNull();
  });
});
