import { afterEach, describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import type { AgentEntry, AgentTask, Workflow_Serialize } from "@/bindings";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { useAgents } from "../store";
import { useWorkflowTitle } from "./useWorkflowTitle";

const stages = ["ticket", "plan", "build", "prereview", "pr", "review"].map((id) => ({ id, label: id }));
const workflow = { version: 1, jira: null, azureDevops: null, stages, review: null } as unknown as Workflow_Serialize;
const task = {
  id: "t1",
  title: "Store the certification round",
  workflow: { ticketKey: "CRT-719", stage: "review", round: 1 },
} as AgentTask;
const completedCard = {
  type: "card",
  card: { id: "done", kind: "completed", state: "active", data: {}, actions: [], updatedMs: 1 },
} as unknown as AgentEntry;

afterEach(() => {
  useProjectWorkflow.setState({ workflow: null, error: null });
  useAgents.setState({ entries: new Map() });
});

describe("useWorkflowTitle", () => {
  it("keeps the title outside a workflow project", () => {
    expect(renderHook(() => useWorkflowTitle(task)).result.current).toBe("Store the certification round");
  });

  it("derives the stage, and Done once the conversation has a PR completed card", () => {
    useProjectWorkflow.setState({ workflow, error: null });
    const { result, rerender } = renderHook(() => useWorkflowTitle(task));
    expect(result.current).toBe("[CRT-719] 6/6 Store the certification round");
    useAgents.setState({ entries: new Map([["t1", [completedCard]]]) });
    rerender();
    expect(result.current).toBe("[CRT-719] Done · Store the certification round");
  });
});
