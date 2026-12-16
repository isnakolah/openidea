import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AgentTask, WorkflowCard } from "@/bindings";
import { registerActions } from "@/platform/actions";

const ipc = vi.hoisted(() => ({
  agentPrompt: vi.fn(async (..._args: unknown[]) => ({
    status: "ok",
    data: null,
  })),
  agentSetWorkflow: vi.fn(async (..._args: unknown[]) => ({
    status: "ok",
    data: {},
  })),
}));
vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return { ...real, commands: { ...real.commands, ...ipc } };
});
vi.mock("../Markdown", () => ({
  Markdown: ({ text }: { text: string }) => <p>{text}</p>,
}));

import { useAgents } from "../store";
import { workflowActions } from "../sessions/workflowActions";
import { registerChatCardRenderer } from "@/workbench/contributions";
import { SuggestionCard } from "./SuggestionCard";
import { cardRequest, useCardAnswers } from "../requests/cardAnswers";
import { suggestionAsks } from "../requests/cardAsks";
import { WorkflowCardRequest } from "./WorkflowCardEntry";

const card = (data: unknown, patch: Partial<WorkflowCard> = {}): WorkflowCard => ({
  id: "s1",
  kind: "suggestion",
  state: "active",
  data,
  updatedMs: 1,
  ...patch,
});

let off: () => void;
beforeEach(() => {
  const offActions = registerActions(workflowActions);
  const offRenderer = registerChatCardRenderer("suggestion", SuggestionCard, suggestionAsks);
  off = () => {
    offActions();
    offRenderer();
  };
  useAgents.setState({
    tasks: new Map([
      [
        "t1",
        {
          id: "t1",
          isolation: "local",
          workflow: null,
        } as unknown as AgentTask,
      ],
    ]),
  });
});
afterEach(() => {
  off();
  cleanup();
  useCardAnswers.setState({ answers: new Map(), reopened: new Set(), busy: new Set() });
  vi.clearAllMocks();
});

const show = (c: WorkflowCard) => render(<WorkflowCardRequest task={{ id: "t1", cwd: "/p" }} card={c} />);

describe("suggestion card", () => {
  it("groups the chat under the ticket with the tag it suggests, then tells the agent", async () => {
    show(
      card({
        text: "This chat mentions CRT-636. Group it there as Research?",
        ticketKey: "CRT-636",
        tag: "research",
      }),
    );
    expect(screen.getByText("This chat mentions CRT-636. Group it there as Research?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Not now" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Group as Research" }));
    await waitFor(() => expect(ipc.agentPrompt).toHaveBeenCalled());
    expect(ipc.agentSetWorkflow).toHaveBeenCalledWith("t1", {
      ticketKey: "CRT-636",
      tag: "research",
    });
    await waitFor(() => expect([...useCardAnswers.getState().answers.values()][0]?.label).toBe("Group as Research"));
  });

  it("asks once before moving to a worktree: either answer is remembered", async () => {
    show(card({ text: "Move to a worktree for CRT-636?", ticketKey: "CRT-636" }));
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    await waitFor(() =>
      expect(ipc.agentSetWorkflow).toHaveBeenCalledWith("t1", {
        worktreeSuggested: true,
      }),
    );
    cleanup();
    useAgents.setState({
      tasks: new Map([
        [
          "t1",
          {
            id: "t1",
            isolation: "local",
            workflow: { worktreeSuggested: true },
          } as unknown as AgentTask,
        ],
      ]),
    });
    const again = card({ text: "Move to a worktree for CRT-636?", ticketKey: "CRT-636" });
    expect(cardRequest(again, "t1", null)).toBeNull();
  });

  it("uses the card's own buttons when the agent gave some", () => {
    const runAction = vi.fn();
    render(
      <SuggestionCard
        task="t1"
        cwd="/p"
        surface="dock"
        card={card({ text: "Group?", ticketKey: "CRT-1", tag: "task" }, { actions: [{ id: "group", label: "Yes" }] })}
        runAction={runAction}
        fallback={null}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect(runAction).toHaveBeenCalledWith("group");
    expect(ipc.agentPrompt).not.toHaveBeenCalled();
  });
});
