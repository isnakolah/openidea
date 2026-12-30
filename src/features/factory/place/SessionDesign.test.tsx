import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commands, type AgentEntry, type AgentTask, type Message } from "@/platform/ipc";
import { at } from "../sample/people";
import { tableForTwo } from "../sample/table";
import { say } from "../sample/task-parts";
import { useFactory } from "../store";
import { SessionDesign } from "./SessionDesign";

vi.mock("../shared/DesignPeek", () => ({
  DesignPeek: ({ of, spot }: { of: string; spot: string }) => <i data-testid={of}>{spot}</i>,
}));

const BEGAN = at("10:00");
const OFFERED = { spot: "pay-place/checkout-b/usual", shelf: "next" as const };
const task = (over: Partial<AgentTask> = {}) =>
  ({
    id: "s1",
    status: "ready",
    updatedMs: at("10:06"),
    factory: { project: "orders", member: "Designer-1", role: "designer", task: null },
    ...over,
  }) as AgentTask;
const DREW: AgentEntry[] = [
  { type: "user", text: "Draw the tip.", attachments: [], sentMs: BEGAN },
  {
    type: "tool",
    id: "t1",
    title: "factory: design_draw",
    kind: "other",
    status: "completed",
    locations: [],
    output: "Drew checkout-tip/checkout/usual, 300×344.",
    diffs: [],
    attribution: { mcpTool: "design_draw" },
  },
  { type: "agent", text: "It is drawn." },
];

const wrote = (...leadTalk: Message[]) => useFactory.setState({ factory: tableForTwo({ leadTalk }) });
const read = vi.spyOn(commands, "agentConversation");
const shown = () => screen.queryByTestId("session:s1");

beforeEach(() => {
  read.mockReset().mockResolvedValue({ status: "ok", data: { entries: DREW, images: [] } });
  wrote();
});
afterEach(() => {
  cleanup();
  useFactory.setState(useFactory.getInitialState(), true);
});

it("shows what the member's message of the turn carries, without reading the conversation", async () => {
  wrote(say("m1", "Designer-1", "10:05", "Which one?", { design: OFFERED }));
  await act(async () => void render(<SessionDesign task={task()} since={BEGAN} />));
  expect(shown()).toHaveTextContent(OFFERED.spot);
  expect(read).not.toHaveBeenCalled();
});

it("shows it once the record has it, and nothing for a turn that only read", async () => {
  const message = say("m1", "Designer-1", "10:05", "It has two states.");
  wrote(message);
  await act(async () => void render(<SessionDesign task={task()} since={BEGAN} />));
  expect(shown()).toBeNull();
  expect(read).not.toHaveBeenCalled();
  act(() => wrote({ ...message, design: OFFERED }));
  expect(shown()).toHaveTextContent(OFFERED.spot);
});

it("reads what was drawn from the steps when the turn left no message", async () => {
  wrote(say("m0", "Designer-1", "09:50", "Before.", { design: OFFERED }));
  render(<SessionDesign task={task()} since={BEGAN} />);
  await waitFor(() => expect(shown()).toHaveTextContent("checkout-tip/checkout/usual"));
  expect(read).toHaveBeenCalledTimes(1);
});

it("is not there while the turn runs, nor in a session without a seat", async () => {
  const { rerender } = render(<SessionDesign task={task({ status: "running" })} since={BEGAN} />);
  await act(async () => rerender(<SessionDesign task={task({ factory: null })} since={BEGAN} />));
  expect(shown()).toBeNull();
  expect(read).not.toHaveBeenCalled();
});
