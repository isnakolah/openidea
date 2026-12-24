import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AgentTask, WorkflowCard } from "@/bindings";
import { registerAction } from "@/platform/actions";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { StageStepper } from "./StageStepper";
import { shortPath, WorktreeCard } from "./WorktreeCard";

afterEach(cleanup);

const card = (data: unknown): WorkflowCard => ({
  id: "worktree-CRT-7",
  kind: "worktree",
  state: "active",
  data,
  updatedMs: 1,
});

describe("worktree card", () => {
  it("says where the session works now and offers Undo and a new window", () => {
    const runAction = vi.fn();
    render(
      <WorktreeCard
        task="t1"
        cwd="/p"
        surface="chat"
        runAction={runAction}
        fallback={<p>plain</p>}
        card={card({
          path: "/dev/Repo.worktrees/CRT-7",
          branch: "feature/CRT-7-round",
          base: "origin/main",
          ticketKey: "CRT-7",
          mainBranch: "feature/CRT-6-dishes",
        })}
      />,
    );
    const line = document.querySelector("summary")!;
    expect(line).toHaveTextContent("Moved to a worktreeCRT-7");
    fireEvent.click(line);
    expect(screen.getByText("../Repo.worktrees/CRT-7, on feature/CRT-7-round from origin/main.")).toBeTruthy();
    expect(screen.getByText(/Your main checkout on feature\/CRT-6-dishes is untouched\./)).toBeTruthy();
    const opened = vi.fn();
    const off = registerAction({ id: "workflow.card.worktree.openWindow", title: "Open", run: opened });
    fireEvent.click(screen.getByRole("button", { name: "Open in new window" }));
    // Looking at it in a window answers nothing, so the agent isn't told.
    expect(opened).toHaveBeenCalledOnce();
    expect(runAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(runAction).toHaveBeenCalledExactlyOnceWith("undo", { name: "Undo, stay in main checkout" });
    off();
  });

  it("says what Undo did, without buttons", () => {
    render(
      <WorktreeCard
        task="t1"
        cwd="/p"
        surface="chat"
        runAction={vi.fn()}
        fallback={<p>plain</p>}
        card={card({
          path: "/dev/Repo.worktrees/CRT-7",
          branch: "b",
          undone: true,
          removed: true,
        })}
      />,
    );
    expect(screen.getByText("Back in the main checkout")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shortens the folder to its last two parts", () => {
    expect(shortPath("C:\\dev\\Repo.worktrees\\CRT-7")).toBe("../Repo.worktrees/CRT-7");
  });
});

describe("stage stepper", () => {
  const stages = ["ticket", "plan", "build", "pr", "review"].map((id) => ({
    id,
    label: id[0]!.toUpperCase() + id.slice(1),
    skill: null,
    checks: [],
  }));
  const task = (workflow: AgentTask["workflow"]) => ({ id: "t1", workflow }) as unknown as AgentTask;

  it("shows round 2 and the review it returns to", () => {
    useProjectWorkflow.setState({
      workflow: {
        version: 1,
        jira: null,
        azureDevops: null,
        worktree: { auto: true, path: "", branch: "", base: "" },
        stages,
        review: null,
        layers: [],
      },
      error: null,
    });
    render(
      <StageStepper
        task={task({
          ticketKey: "CRT-7",
          tag: "task",
          stage: "build",
          round: 2,
          pr: null,
          worktreeSuggested: false,
        })}
      />,
    );
    expect(screen.getByText("Build · round 2").closest("li")?.getAttribute("aria-current")).toBe("step");
    expect(screen.getByText("Review ↺")).toBeTruthy();
  });

  it("steps a Review session through the review stages", () => {
    useProjectWorkflow.setState({
      workflow: {
        version: 1,
        jira: null,
        azureDevops: null,
        worktree: { auto: true, path: "", branch: "", base: "" },
        stages,
        review: {
          stages: ["intro", "worktree", "prereview", "comments", "send"],
          group: null,
        },
        layers: [],
      },
      error: null,
    });
    render(
      <StageStepper
        task={task({
          ticketKey: "CRT-8",
          tag: "review",
          stage: "comments",
          round: 2,
          pr: null,
          worktreeSuggested: false,
        })}
      />,
    );
    const labels = [...document.querySelectorAll("[data-testid=stage-stepper] li")].map((li) => li.textContent);
    expect(labels).toEqual(["Intro", "Worktree", "Pre-review", "Comments", "Send"]);
    expect(screen.getByText("Comments").closest("li")?.getAttribute("aria-current")).toBe("step");
  });

  it("stays hidden for a session not on a ticket or stage", () => {
    const { container } = render(<StageStepper task={task(null)} />);
    expect(container.textContent).toBe("");
  });
});
