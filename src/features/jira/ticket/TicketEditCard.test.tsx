import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { WorkflowCard } from "@/bindings";
import { jiraActions } from "../actions";
import { registerOpenTicket } from "./openTickets";
import { TicketEditCard } from "./TicketEditCard";

const card = (state: WorkflowCard["state"] = "active"): WorkflowCard => ({
  id: "edit-1",
  kind: "ticketEdit",
  title: null,
  state,
  data: { ticketKey: "CRT-719", summary: "9 is about a draft alone in its round.", fields: ["Acceptance criteria"] },
  actions: [],
  updatedMs: 1,
});

afterEach(cleanup);

describe("the ticketEdit card", () => {
  it("says what changed and offers Show diff and Undo while active", () => {
    const runAction = vi.fn();
    render(<TicketEditCard task="t1" cwd="/repo" card={card()} runAction={runAction} fallback={null} />);
    expect(screen.getByText("9 is about a draft alone in its round.")).toBeInTheDocument();
    expect(screen.getByText("Acceptance criteria")).toBeInTheDocument();
    expect(screen.getByText(/Nothing is sent to Jira/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show diff" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(runAction.mock.calls.map((c) => c[0])).toEqual(["showDiff", "undo"]);
    cleanup();
    render(<TicketEditCard task="t1" cwd="/repo" card={card("done")} runAction={runAction} fallback={null} />);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("runs the open ticket tab's Show diff and Undo from its buttons' actions", async () => {
    const showDiff = vi.fn();
    const undo = vi.fn(async () => {});
    const off = registerOpenTicket("CRT-719", { showDiff, undo });
    const run = (id: string) =>
      jiraActions.find((a) => a.id === id)!.run({ arg: { task: "t1", card: card() } } as never);
    await act(() => run("workflow.card.ticketEdit.showDiff"));
    await act(() => run("workflow.card.ticketEdit.undo"));
    expect(showDiff).toHaveBeenCalledOnce();
    expect(undo).toHaveBeenCalledOnce();
    off();
  });
});
