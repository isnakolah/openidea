/** A session's `prepare_commit`: it waits for the user until they act, and a late outcome reaches it. */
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

import { prepareCommitForTask } from "./taskChangelists";
import { useAgents } from "./store";

const arg = (respond: (o: object) => Promise<boolean>) => ({
  agent: { taskId: "t1", provider: "claude", title: "Fix it" },
  files: ["/p/a.txt"],
  message: "Fix it",
  respond,
});

afterEach(() => {
  useAgents.setState({ awaitingCommit: new Set() });
  mocks.prepare = null;
  mocks.call.mockClear();
});

describe("prepareCommitForTask", () => {
  it("marks the session as waiting until the user commits, and answers the tool call", async () => {
    let outcome: (o: Record<string, unknown>) => void = () => {};
    mocks.prepare = (args) => (outcome = args.onOutcome);
    const respond = vi.fn(async () => true);
    await prepareCommitForTask(arg(respond) as never);
    expect(useAgents.getState().awaitingCommit.has("t1")).toBe(true);
    outcome({ outcome: "committed", hash: "abc" });
    expect(useAgents.getState().awaitingCommit.has("t1")).toBe(false);
    await vi.waitFor(() => expect(respond).toHaveBeenCalledWith({ outcome: "committed", hash: "abc" }));
    expect(mocks.call).not.toHaveBeenCalled();
  });

  it("sends an outcome that came after the tool call ended as the session's next message", async () => {
    let outcome: (o: Record<string, unknown>) => void = () => {};
    mocks.prepare = (args) => (outcome = args.onOutcome);
    await prepareCommitForTask(arg(async () => false) as never);
    outcome({ outcome: "declined", reason: "No" });
    await vi.waitFor(() => expect(mocks.call).toHaveBeenCalledTimes(1));
    const [task, prompt, now] = (mocks.call.mock.calls[0]![0] as { agentPrompt: unknown[] }).agentPrompt;
    expect(task).toBe("t1");
    expect((prompt as { text: string }).text).toMatch(/^The user declined the commit you prepared/);
    expect(now).toBe(false);
  });

  it("keeps waiting when the session prepares again, without telling it its own call was declined", async () => {
    // The commit interface declines the shown preparation when a newer one takes its place.
    let shown: ((o: Record<string, unknown>) => void) | null = null;
    mocks.prepare = (args) => {
      shown?.({ outcome: "declined", reason: "A newer prepare_commit replaced this one." });
      shown = args.onOutcome;
    };
    const first = vi.fn(async () => false);
    await prepareCommitForTask(arg(first) as never);
    await prepareCommitForTask(arg(async () => true) as never);
    expect(useAgents.getState().awaitingCommit.has("t1")).toBe(true);
    await Promise.resolve();
    expect(mocks.call).not.toHaveBeenCalled();
    shown!({ outcome: "committed", hash: "abc" });
    expect(useAgents.getState().awaitingCommit.has("t1")).toBe(false);
  });

  it("stops waiting when the commit window could not be filled", async () => {
    mocks.prepare = () => {
      throw new Error("no repository");
    };
    await expect(prepareCommitForTask(arg(async () => true) as never)).rejects.toThrow("no repository");
    expect(useAgents.getState().awaitingCommit.has("t1")).toBe(false);
  });
});
