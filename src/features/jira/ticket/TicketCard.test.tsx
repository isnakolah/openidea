import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { WorkflowCard } from "@/bindings";
import { registerActions } from "@/platform/actions";

const ipc = vi.hoisted(() => ({
  workflowTicketWorktree: vi.fn(async (..._args: unknown[]) => ({
    status: "ok",
    data: { folder: "CRT-719", branch: "feature/CRT-719-store-round", base: "origin/main" },
  })),
  jiraTransition: vi.fn(async (..._args: unknown[]) => ({
    status: "ok",
    data: { moved: true, status: "In Progress", transition: null },
  })),
  agentSetWorkflow: vi.fn(async (..._args: unknown[]) => ({ status: "ok", data: {} })),
}));
vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return { ...real, isTauri: () => true, commands: { ...real.commands, ...ipc } };
});

import { useProjectWorkflow } from "@/platform/projectWorkflow";
import type { ChatCardProps } from "@/workbench/contributions";
import { jiraActions, startTask } from "../actions";
import { TicketCard } from "./TicketCard";
import { setTicketSummary, ticketTabTitle } from "./ticketTitle";

const card: WorkflowCard = {
  id: "ticket-CRT-719",
  kind: "ticket",
  state: "active",
  updatedMs: 1,
  data: {
    key: "CRT-719",
    summary: "Store the round",
    type: "Story",
    status: "To Do",
    priority: "Major",
    components: [".NET BE API"],
    labels: ["GoLive"],
    assignee: "Dana",
    description: "So that menus (CRT-586) can build on a round. Today it is `orders.cycle`.",
    acceptance: ["one", "two", "three", "four"],
    questions: ["Drop the column now?"],
  },
};

const moved = vi.fn();
let off: () => void;
beforeEach(() => {
  useProjectWorkflow.setState({
    workflow: {
      version: 1,
      jira: { baseUrl: "https://jira.example.org", project: "CRT", transitions: { start: "In Progress" } },
      azureDevops: null,
      worktree: { auto: true, path: "../{repo}.worktrees/{key}", branch: "{type}/{key}-{slug}", base: "origin/main" },
      stages: [
        { id: "ticket", label: "Ticket", skill: null, checks: [] },
        { id: "plan", label: "Plan", skill: null, checks: [] },
      ],
      review: null,
      layers: [],
    },
    error: null,
  });
  off = registerActions([
    ...jiraActions,
    { id: "agents.moveSessionToWorktree", title: "Move", run: ({ arg }) => void moved(arg) },
  ]);
});
afterEach(() => {
  off();
  cleanup();
  vi.clearAllMocks();
});

const show = (surface: ChatCardProps["surface"], shown = card) => {
  const runAction = vi.fn();
  const props: ChatCardProps = { task: "t1", cwd: "/p", card: shown, surface, runAction, fallback: <p>plain</p> };
  render(<TicketCard {...props} />);
  return runAction;
};

describe("ticket card", () => {
  it("opens from its line to the ticket with links, three criteria and the open questions", () => {
    show("chat");
    const line = document.querySelector("summary")!;
    expect(line).toHaveTextContent("CRT-719 Store the roundTo Do");
    fireEvent.click(line);
    expect(screen.getByRole("link", { name: "CRT-586" }).getAttribute("href")).toBe(
      "https://jira.example.org/browse/CRT-586",
    );
    expect(screen.getByText("Story · Major · .NET BE API · GoLive · Dana")).toBeTruthy();
    expect(screen.queryByText("four")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all 4 criteria" }));
    expect(screen.getByText("four")).toBeTruthy();
    expect(screen.getByText("Drop the column now?")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start task" })).toBeNull();
  });

  it("says the key once when the ticket's title begins with it", () => {
    show("chat", { ...card, data: { ...(card.data as object), summary: "CRT-719: Store the round" } });
    expect(document.querySelector("summary")).toHaveTextContent("CRT-719 Store the roundTo Do");
    const input = { kind: "jira.ticket", key: "CRT-719", data: { key: "CRT-719" } };
    setTicketSummary("CRT-719", "[CRT-719] Store the round");
    expect(ticketTabTitle(input)).toBe("CRT-719 · Store the round");
    setTicketSummary("CRT-719", "CRT-719");
    expect(ticketTabTitle(input)).toBe("CRT-719");
  });

  it("asks how to work on it and starts with the choices on click only", async () => {
    const runAction = show("dock");
    expect(screen.getByText("Store the round · 4 acceptance criteria · 1 open question")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("CRT-719 · feature/CRT-719-store-round")).toBeTruthy());
    fireEvent.click(screen.getByRole("radio", { name: /In this checkout/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Move to In Progress" }));
    expect(runAction).not.toHaveBeenCalled();
    expect(ipc.jiraTransition).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    expect(runAction).toHaveBeenLastCalledWith(
      "start",
      expect.objectContaining({
        name: "Start task",
        value: expect.objectContaining({ key: "CRT-719", mode: "guided", worktree: false, transition: false }),
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "More ways to answer" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Start as a pair" }));
    expect(runAction.mock.calls.at(-1)![1]).toMatchObject({ name: "Start as a pair", value: { mode: "pair" } });
  });

  it("falls back to the plain card without a key", () => {
    render(
      <TicketCard
        task="t1"
        cwd="/p"
        card={{ ...card, data: { summary: "x" } }}
        runAction={vi.fn()}
        fallback={<p>plain</p>}
      />,
    );
    expect(screen.getByText("plain")).toBeTruthy();
  });
});

describe("startTask", () => {
  it("moves the ticket, makes the worktree and places the session in the plan stage", async () => {
    const value = {
      key: "CRT-719",
      summary: "Store the round",
      issueType: "Story",
      mode: "guided",
      worktree: true,
      transition: true,
    };
    await startTask({ task: "t1", card, action: "start", value });
    expect(ipc.jiraTransition).toHaveBeenCalledWith(null, "CRT-719", "In Progress");
    expect(moved).toHaveBeenCalledWith({ task: "t1", key: "CRT-719", summary: "Store the round", issueType: "Story" });
    expect(ipc.agentSetWorkflow).toHaveBeenCalledWith("t1", { ticketKey: "CRT-719", tag: "task", stage: "plan" });
  });

  it("leaves Jira and the checkout alone when not chosen", async () => {
    const value = { key: "CRT-719", summary: "", issueType: null, mode: "solo", worktree: false, transition: false };
    await startTask({ task: "t1", card, action: "start", value });
    expect(ipc.jiraTransition).not.toHaveBeenCalled();
    expect(moved).not.toHaveBeenCalled();
    expect(ipc.agentSetWorkflow).toHaveBeenCalledTimes(1);
  });
});
