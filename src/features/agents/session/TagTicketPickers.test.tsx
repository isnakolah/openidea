import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AgentTask } from "@/bindings";
import { useProjectWorkflow } from "@/platform/projectWorkflow";

const executeAction = vi.hoisted(() => vi.fn());
vi.mock("@/platform/actions", async (original) => ({
  ...(await original<typeof import("@/platform/actions")>()),
  executeAction,
}));

import { registerTicketSearchProvider } from "@/workbench/contributions";
import { useAgents } from "../store";
import { TagTicketPickers } from "./TagTicketPickers";

const task = (patch: Partial<AgentTask> = {}) =>
  ({
    id: "t1",
    title: "t1",
    status: "ready",
    branch: "feature/CRT-636-dishes",
    workflow: null,
    ...patch,
  }) as AgentTask;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  useProjectWorkflow.setState({ workflow: null, error: null });
});

const enable = () =>
  useProjectWorkflow.setState({
    workflow: {
      version: 1,
      jira: null,
      azureDevops: null,
      worktree: {} as never,
      stages: [],
      review: null,
      layers: [],
    },
    error: null,
  });

describe("Tag and Ticket pickers", () => {
  it("show nothing in a project without a workflow", () => {
    const { container } = render(<TagTicketPickers task={task()} />);
    expect(container.textContent).toBe("");
  });

  it("tag the chat and group it under the branch's ticket", () => {
    enable();
    useAgents.setState({ tasks: new Map([["t1", task()]]) });
    render(<TagTicketPickers task={task()} />);
    fireEvent.click(screen.getByRole("button", { name: "Tag" }));
    expect(screen.getAllByText("Tag this chat").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("option", { name: /Research/ }));
    expect(executeAction).toHaveBeenCalledWith("agents.setSessionTag", {
      task: "t1",
      tag: "research",
    });

    fireEvent.click(screen.getByRole("button", { name: "Ticket" }));
    fireEvent.click(screen.getByRole("option", { name: /CRT-636/ }));
    expect(executeAction).toHaveBeenCalledWith("agents.groupUnderTicket", {
      task: "t1",
      key: "CRT-636",
    });
  });

  it("mark the status of the tickets a search finds, and find them by it", async () => {
    enable();
    const off = registerTicketSearchProvider({
      id: "test",
      search: async () => [
        { key: "CRT-7", summary: "Print the menu", status: "Ready to ship", category: "indeterminate" },
        { key: "CRT-8", summary: "Refund a deposit", status: "Code Review" },
        { key: "CRT-9", summary: "Without a status" },
      ],
    });
    render(<TagTicketPickers task={task({ branch: null })} />);
    fireEvent.click(screen.getByRole("button", { name: "Ticket" }));
    const type = (value: string) => fireEvent.change(screen.getByRole("textbox"), { target: { value } });
    const mark = (row: HTMLElement) => row.querySelector<HTMLElement>("[data-status]");
    type("CRT");
    const known = await screen.findByRole("option", { name: /CRT-7/ });
    expect(mark(known)!.dataset.status).toBe("progress");
    expect(within(known).getByText("Ready to ship")).toBeInTheDocument();
    expect(mark(screen.getByRole("option", { name: /CRT-8/ }))!.dataset.status).toBe("review");
    expect(mark(screen.getByRole("option", { name: /CRT-9/ }))).toBeNull();
    type("code review");
    expect(screen.getByRole("option", { name: /CRT-8/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /CRT-7/ })).toBeNull();
    off();
  });

  it("name the workflow's review group for a review without a ticket", () => {
    useProjectWorkflow.setState({
      workflow: {
        version: 1,
        jira: null,
        azureDevops: null,
        worktree: {} as never,
        stages: [],
        review: { stages: [], group: "Orders PR Reviews" },
        layers: [],
      },
      error: null,
    });
    render(<TagTicketPickers task={task({ branch: "pr-8800", workflow: { tag: "review" } })} />);
    expect(screen.getByRole("button", { name: "Ticket" })).toHaveTextContent("Orders PR Reviews");
  });

  it("take a typed key, and refuse text that isn't one", () => {
    enable();
    render(<TagTicketPickers task={task({ workflow: { ticketKey: "CRT-1", tag: "task" } })} />);
    expect(screen.getByRole("button", { name: "Tag" })).toHaveTextContent("Task");
    fireEvent.click(screen.getByRole("button", { name: "Ticket" }));
    const search = screen.getByRole("textbox");
    fireEvent.change(search, { target: { value: "nope" } });
    expect(screen.getByRole("option", { name: /Type a key such as CRT-123/ })).toBeTruthy();
    fireEvent.keyDown(search, { key: "Enter" });
    expect(executeAction).not.toHaveBeenCalled();
    fireEvent.change(search, { target: { value: "crt-42" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(executeAction).toHaveBeenCalledWith("agents.groupUnderTicket", {
      task: "t1",
      key: "CRT-42",
    });
  });
});
