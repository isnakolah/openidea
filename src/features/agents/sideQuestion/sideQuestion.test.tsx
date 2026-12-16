import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { AgentTask } from "@/bindings";
import { useProject } from "@/platform/project";
import { useAgents } from "../store";
import { SideQuestions } from "./SideQuestions";
import { askAside, askBtw, canAskAside, parseBtw } from "./store";

const backend = vi.hoisted(() => ({ side: vi.fn(), cancel: vi.fn(), prompt: vi.fn(), alone: vi.fn() }));
vi.mock("../oneShot", () => ({ runOneShot: backend.alone }));
vi.mock("@/platform/ipc", async (original) => ({
  ...(await original<typeof import("@/platform/ipc")>()),
  commands: {
    agentSideQuestion: backend.side,
    cancelRequest: backend.cancel,
    agentPrompt: backend.prompt,
  },
}));
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  editorService: () => ({ openTabs: () => [], activeInput: () => null, activePath: () => null }),
}));

const task = (id: string, provider = "claude", sideQuestion = false) =>
  ({
    id,
    provider,
    status: "running",
    cwd: "/w",
    projectRoot: "/w",
    isolation: "local",
    queue: [],
    updatedMs: 1,
    capabilities: { sideQuestion },
  }) as unknown as AgentTask;

beforeEach(() => {
  for (const f of Object.values(backend)) f.mockReset();
  backend.cancel.mockResolvedValue(undefined);
  useAgents.setState({
    providers: [{ id: "claude", name: "Claude" } as never, { id: "codex", name: "Codex" } as never],
    tasks: new Map([task("t")].map((t) => [t.id, t])),
    lastComposer: "t",
    composers: new Map(),
    changes: new Map(),
    turnChanges: new Map(),
    entries: new Map(),
  });
});

it("reads /btw messages", () => {
  expect(parseBtw("/btw why is this here?")).toBe("why is this here?");
  expect(parseBtw("  /BTW\nwhy? ")).toBe("why?");
  expect(parseBtw("/btw")).toBe("");
  expect(parseBtw("/btween x")).toBeNull();
  expect(parseBtw("why /btw")).toBeNull();
});

it("is offered by agents that answer aside", () => {
  expect(canAskAside(task("a"))).toBe(true);
  expect(canAskAside(task("a", "codex"))).toBe(false);
  expect(canAskAside(task("a", "codex", true))).toBe(true);
  expect(canAskAside({ ...task("a"), status: "archived" })).toBe(false);
});

it("shows the answer above the composer until dismissed, outside the conversation", async () => {
  let answer = (_: unknown) => {};
  backend.side.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  render(<SideQuestions task={task("t")} />);
  act(() => void askBtw("t", "why?"));
  const card = screen.getByRole("region", { name: "Side question" });
  expect(card).toHaveTextContent("Answering on the side…");
  await act(async () => answer({ status: "ok", data: "Because of the cache." }));
  expect(card).toHaveTextContent("Because of the cache.");
  expect(backend.prompt).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("region", { name: "Side question" })).toBeNull();
  expect(backend.cancel).not.toHaveBeenCalled();
});

it("stops the answer when dismissed early, and shows why there is none", async () => {
  backend.side.mockReturnValue(new Promise(() => {}));
  render(<SideQuestions task={task("t")} />);
  act(() => void askBtw("t", "why?"));
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(backend.cancel).toHaveBeenCalledWith(backend.side.mock.calls[0]![2]);

  backend.side.mockResolvedValue({ status: "error", error: { kind: "internal", message: "no answer" } });
  act(() => void askBtw("t", "why?"));
  await waitFor(() => expect(screen.getByRole("region")).toHaveTextContent("no answer"));
  backend.prompt.mockResolvedValue({ status: "ok", data: null });
  await userEvent.click(screen.getByRole("button", { name: "Ask in Chat" }));
  expect(backend.prompt).toHaveBeenCalledWith("t", expect.objectContaining({ text: "why?" }), false);
  await waitFor(() => expect(screen.queryByRole("region")).toBeNull());
});

it("doesn't answer for a chat whose agent can't", async () => {
  const onAnswer = vi.fn();
  backend.side.mockResolvedValue({ status: "ok", data: "Yes." });
  useAgents.setState({ tasks: new Map([["t", task("t", "codex")]]) });
  await askAside({ text: "why?", onAnswer });
  expect(onAnswer).not.toHaveBeenCalled();
  useAgents.setState({ tasks: new Map([["t", task("t")]]) });
  await askAside({ text: "why?", onAnswer });
  expect(onAnswer).toHaveBeenCalledWith("Yes.");
});

it("asks a hidden task when no chat is open, and only when it may", async () => {
  const onAnswer = vi.fn();
  backend.alone.mockResolvedValue('{"title": "x"}');
  useProject.setState({ project: { root: "/w", name: "w" } as never });
  useAgents.setState({
    tasks: new Map(),
    providers: [{ id: "claude", name: "Claude", installed: true, config: [] } as never],
  });
  await askAside({ text: "why?", onAnswer });
  expect(backend.alone).not.toHaveBeenCalled();
  await askAside({ text: "why?", alone: "why, alone?", onAnswer });
  expect(backend.alone).toHaveBeenCalledWith(
    expect.objectContaining({ prompt: "why, alone?", provider: "claude", projectRoot: "/w", toolless: false }),
  );
  expect(onAnswer).toHaveBeenCalledWith('{"title": "x"}');
  expect(backend.prompt).not.toHaveBeenCalled();
});
