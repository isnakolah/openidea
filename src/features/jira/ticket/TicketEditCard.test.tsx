import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { WorkflowCard } from "@/bindings";
import { registerAction } from "@/platform/actions";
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
  it("asks whether to update Jira; Undo edit is a second choice, so Escape never undoes", () => {
    const runAction = vi.fn();
    const dismiss = vi.fn();
    const diffs = vi.fn();
    const off = registerAction({ id: "workflow.card.ticketEdit.showDiff", title: "Show diff", run: diffs });
    const props = { task: "t1", cwd: "/repo", runAction, fallback: null };
    render(<TicketEditCard {...props} card={card()} surface="dock" dismiss={dismiss} />);
    expect(screen.getByRole("region", { name: "Update CRT-719 in Jira?" })).toBeInTheDocument();
    expect(screen.getByText("9 is about a draft alone in its round.")).toBeInTheDocument();
    // Looking at the change answers nothing.
    fireEvent.click(screen.getByRole("button", { name: "Show diff" }));
    expect(diffs).toHaveBeenCalledOnce();
    expect(runAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Update in Jira" }));
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(dismiss).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "More ways to decline" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Undo edit" }));
    expect(runAction.mock.calls.map((c) => c[0])).toEqual(["update", "undo"]);
    cleanup();
    off();
    render(<TicketEditCard {...props} card={card("done")} surface="chat" />);
    expect(document.querySelector("summary")).toHaveTextContent("Edited CRT-719Acceptance criteria");
    expect(screen.queryByRole("button", { name: "Undo edit" })).toBeNull();
  });

  it("counts the update as backed out of when the tab's dialog is closed", async () => {
    const update = vi.fn(async () => false);
    const off = registerOpenTicket("CRT-719", { showDiff: vi.fn(), undo: async () => {}, update });
    const cancel = vi.fn();
    const run = jiraActions.find((a) => a.id === "workflow.card.ticketEdit.update")!;
    await act(() => run.run({ arg: { task: "t1", card: card(), cancel } } as never));
    expect(cancel).toHaveBeenCalledOnce();
    update.mockResolvedValue(true);
    await act(() => run.run({ arg: { task: "t1", card: card(), cancel } } as never));
    expect(cancel).toHaveBeenCalledOnce();
    off();
  });

  it("runs the open ticket tab's Show diff and Undo from its buttons' actions", async () => {
    const showDiff = vi.fn();
    const undo = vi.fn(async () => {});
    const off = registerOpenTicket("CRT-719", { showDiff, undo, update: async () => true });
    const run = (id: string) =>
      jiraActions.find((a) => a.id === id)!.run({ arg: { task: "t1", card: card() } } as never);
    await act(() => run("workflow.card.ticketEdit.showDiff"));
    await act(() => run("workflow.card.ticketEdit.undo"));
    expect(showDiff).toHaveBeenCalledOnce();
    expect(undo).toHaveBeenCalledOnce();
    off();
  });
});
