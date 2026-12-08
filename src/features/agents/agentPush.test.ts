/** A session's `prepare_push`: it waits for the user until they push or close the dialog, and a late outcome reaches it. */
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  call: vi.fn(async (_p: unknown) => null as unknown),
  prepare: null as null | ((args: { onOutcome: (o: Record<string, unknown>) => void }) => void),
}));
vi.mock("@/platform/ipc", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  call: mocks.call,
}));
vi.mock("@/platform/actions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  executeActionOrThrow: vi.fn(async (_id: string, args: { onOutcome: (o: Record<string, unknown>) => void }) =>
    mocks.prepare?.(args),
  ),
}));
vi.mock("@/bindings", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/bindings")>();
  return {
    ...real,
    commands: { ...real.commands, agentPrompt: (...args: unknown[]) => ({ agentPrompt: args }) },
  };
});

import { latePushText, preparePushForTask } from "./agentPush";
import { useAgents } from "./store";

const arg = (respond: (o: object) => Promise<boolean>) => ({
  agent: { taskId: "t1", provider: "claude", title: "Fix it" },
  repo: "/p",
  remote: "origin",
  branch: "fix",
  respond,
});

afterEach(() => {
  useAgents.setState({ awaitingPush: new Set() });
  mocks.prepare = null;
  mocks.call.mockClear();
});

describe("preparePushForTask", () => {
  it("marks the session as waiting until the user pushes, and answers the tool call", async () => {
    let outcome: (o: Record<string, unknown>) => void = () => {};
    mocks.prepare = (args) => (outcome = args.onOutcome);
    const respond = vi.fn(async () => true);
    await preparePushForTask(arg(respond));
    expect(useAgents.getState().awaitingPush.has("t1")).toBe(true);
    outcome({ outcome: "pushed", detail: "fix → origin/fix" });
    expect(useAgents.getState().awaitingPush.has("t1")).toBe(false);
    await vi.waitFor(() => expect(respond).toHaveBeenCalledWith({ outcome: "pushed", detail: "fix → origin/fix" }));
    expect(mocks.call).not.toHaveBeenCalled();
  });

  it("sends a close that came after the tool call ended as the session's next message", async () => {
    let outcome: (o: Record<string, unknown>) => void = () => {};
    mocks.prepare = (args) => (outcome = args.onOutcome);
    await preparePushForTask(arg(async () => false));
    outcome({ outcome: "declined" });
    await vi.waitFor(() => expect(mocks.call).toHaveBeenCalledTimes(1));
    const [task, prompt] = (mocks.call.mock.calls[0]![0] as { agentPrompt: unknown[] }).agentPrompt;
    expect(task).toBe("t1");
    expect((prompt as { text: string }).text).toMatch(/^The user closed the Push dialog/);
  });

  it("stops waiting when the dialog doesn't open", async () => {
    mocks.prepare = () => {
      throw new Error("The Push dialog did not open");
    };
    await expect(preparePushForTask(arg(async () => true))).rejects.toThrow("did not open");
    expect(useAgents.getState().awaitingPush.has("t1")).toBe(false);
  });

  it("tells each outcome in words", () => {
    expect(latePushText({ outcome: "pushed" })).toMatch(/^The user pushed/);
    expect(latePushText({ outcome: "failed" })).toMatch(/failed/);
  });
});
