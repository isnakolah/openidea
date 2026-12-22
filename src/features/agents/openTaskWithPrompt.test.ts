import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTask } from "@/bindings";
import type { ComposerDraft } from "./composerModel";
import { TOOL_WINDOW } from "./model";
import { composerDraft, openTaskWithPrompt, useAgents } from "./store";
import { installTaskWindowRouting } from "./taskWindowRouting";

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  openInput: vi.fn(),
  closeInput: vi.fn(),
  show: vi.fn(),
}));
vi.mock("@/platform/ipc", async (original) => ({
  ...(await original<typeof import("@/platform/ipc")>()),
  call: mocks.call,
}));
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  editorService: () => ({ openInput: mocks.openInput, closeInput: mocks.closeInput, openTabs: () => [] }),
  toolWindowService: () => ({ show: mocks.show }),
}));

const task = { id: "t", title: "Review me", status: "ready" } as AgentTask;
const PROMPT = "Summarize the diff";

beforeEach(() => {
  mocks.call.mockReset();
  mocks.openInput.mockReset();
  mocks.closeInput.mockReset();
  mocks.show.mockReset();
  useAgents.setState({
    tasks: new Map([["t", task]]),
    composers: new Map(),
    docked: null,
    homeOpen: true,
    lastTask: null,
    focus: null,
  });
});

describe("openTaskWithPrompt (plugins' agents.start-task handoff)", () => {
  it("prefills and focuses the docked conversation in the Agents tool window", () => {
    openTaskWithPrompt("t", PROMPT);
    expect(useAgents.getState().docked).toBe("t");
    expect(mocks.show).toHaveBeenCalledWith(TOOL_WINDOW, true);
    expect(mocks.openInput).not.toHaveBeenCalled();
    expect(useAgents.getState().homeOpen).toBe(false);
    expect(composerDraft("t").text).toBe(PROMPT);
    expect(useAgents.getState().focus).toEqual({ key: "t", seq: 1 });
    expect(mocks.call).not.toHaveBeenCalled();
  });

  it("writes the prompt into the window that shows the task instead of opening it here", () => {
    let remote: ComposerDraft = { text: "", files: [], images: [] };
    const update = vi.fn((key: string, patch: Partial<ComposerDraft>) => {
      if (key !== "t") return false;
      remote = { ...remote, ...patch };
      return true;
    });
    const stop = installTaskWindowRouting(() => true, undefined, { read: () => remote, update });
    try {
      openTaskWithPrompt("t", PROMPT);
      expect(mocks.openInput).not.toHaveBeenCalled();
      expect(remote.text).toBe(PROMPT);
      expect(useAgents.getState().composers.has("t")).toBe(false);
      expect(mocks.call).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });
});
