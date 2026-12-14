import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { WorkflowCard } from "@/bindings";
import { registerAction } from "@/platform/actions";
import {
  chatCardActionId,
  registerChatCardRenderer,
  type ChatCardActionArgs,
  type ChatCardProps,
} from "@/workbench/contributions";

const agentPrompt = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ status: "ok", data: null })));
vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return { ...real, commands: { ...real.commands, agentPrompt } };
});

import { WorkflowCardEntry } from "./WorkflowCardEntry";

afterEach(() => {
  cleanup();
  agentPrompt.mockClear();
});

const card = (patch: Partial<WorkflowCard> = {}): WorkflowCard => ({
  id: "d1",
  kind: "decision",
  stage: "plan",
  title: "Which store?",
  state: "active",
  data: { question: "Which store?", options: [] },
  actions: [
    { id: "a", label: "Option A", primary: true },
    { id: "b", label: "Option B", primary: false },
  ],
  updatedMs: 1,
  ...patch,
});

describe("workflow cards", () => {
  it("draw a plain card with the title, state and buttons when no renderer has the kind", () => {
    render(<WorkflowCardEntry task="t1" cwd="/p" card={card()} />);
    expect(screen.getByText("Which store?")).toBeTruthy();
    expect(screen.getByText("In progress")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Option A" })).toBeTruthy();
    cleanup();
    render(<WorkflowCardEntry task="t1" cwd="/p" card={card({ state: "done", title: null, kind: "checks" })} />);
    expect(screen.getByText("Checks")).toBeTruthy();
    expect(screen.getByText("Done")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("draw a kind through its registered renderer", () => {
    const seen: ChatCardProps[] = [];
    const off = registerChatCardRenderer("decision", (props) => {
      seen.push(props);
      return <div>custom {props.card.id}</div>;
    });
    render(<WorkflowCardEntry task="t1" cwd="/p" card={card()} />);
    expect(screen.getByText("custom d1")).toBeTruthy();
    expect(seen[0]).toMatchObject({ task: "t1", cwd: "/p" });
    off();
    cleanup();
    render(<WorkflowCardEntry task="t1" cwd="/p" card={card()} />);
    expect(screen.queryByText("custom d1")).toBeNull();
  });

  it("run the button's IDE action, then tell the agent which button was chosen", async () => {
    const order: string[] = [];
    const run = vi.fn((_c: { arg?: unknown }) => {
      order.push("action");
    });
    agentPrompt.mockImplementation(async () => {
      order.push("prompt");
      return { status: "ok", data: null };
    });
    const off = registerAction({
      id: chatCardActionId("decision", "b"),
      title: "Choose B",
      run,
    });
    render(<WorkflowCardEntry task="t1" cwd="/p" card={card()} />);
    fireEvent.click(screen.getByRole("button", { name: "Option B" }));
    await waitFor(() => expect(agentPrompt).toHaveBeenCalled());
    expect(run.mock.calls[0]![0].arg).toMatchObject({
      task: "t1",
      action: "b",
      card: { id: "d1" },
    });
    expect(order).toEqual(["action", "prompt"]);
    const [task, prompt, now] = agentPrompt.mock.calls[0]!;
    expect(task).toBe("t1");
    expect(prompt).toMatchObject({
      text: 'Chose "Option B" on the decision card "Which store?" (id d1).',
      files: [],
    });
    expect(now).toBe(false);
    off();

    agentPrompt.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Option A" }));
    await waitFor(() => expect(agentPrompt).toHaveBeenCalledTimes(1));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("let a renderer fall back to the plain card and send a choice it drew itself", async () => {
    const off = registerChatCardRenderer("decision", ({ fallback, runAction }) => (
      <div>
        {fallback}
        <button
          onClick={() =>
            runAction("choose", {
              name: "Backfill",
              note: "option b",
              value: "b",
            })
          }
        >
          pick
        </button>
      </div>
    ));
    const run = vi.fn((_c: { arg?: unknown }) => {});
    const offAction = registerAction({
      id: chatCardActionId("decision", "choose"),
      title: "Choose",
      run,
    });
    render(<WorkflowCardEntry task="t1" cwd="/p" card={card()} ticketKey="CRT-1" />);
    expect(screen.getByText("In progress")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "pick" }));
    await waitFor(() => expect(agentPrompt).toHaveBeenCalled());
    expect(run.mock.calls[0]![0].arg).toMatchObject({
      action: "choose",
      value: "b",
    });
    expect(agentPrompt.mock.calls[0]![1]).toMatchObject({
      text: 'Chose "Backfill" on the decision card "Which store?" (id d1): option b.',
    });
    offAction();
    off();
  });

  it("don't tell the agent when the action cancels or fails", async () => {
    const run = vi.fn(({ arg }: { arg?: unknown }) => (arg as ChatCardActionArgs).cancel?.());
    const off = registerAction({
      id: chatCardActionId("decision", "b"),
      title: "Choose B",
      run,
    });
    const failing = registerAction({
      id: chatCardActionId("decision", "a"),
      title: "Choose A",
      run: async () => {
        throw new Error("no network");
      },
    });
    render(<WorkflowCardEntry task="t1" cwd="/p" card={card()} />);
    fireEvent.click(screen.getByRole("button", { name: "Option B" }));
    await waitFor(() => expect(run).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Option A" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(agentPrompt).not.toHaveBeenCalled();
    off();
    failing();
  });
});
