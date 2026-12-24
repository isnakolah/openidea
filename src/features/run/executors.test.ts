import { afterEach, describe, expect, it, vi } from "vitest";

const ipc = vi.hoisted(() => ({
  runStart: vi.fn((_config: unknown, _place: unknown, _channel: unknown) =>
    Promise.resolve({ status: "ok" as const, data: { id: 7, configId: "c", name: "c", pid: 1, running: true } }),
  ),
}));

vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return { ...real, isTauri: () => true, commands: { ...real.commands, ...ipc } };
});
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  Channel: class {
    onmessage: ((m: unknown) => void) | null = null;
  },
}));

import type { RunConfig, RunId } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { provideNotificationService, registerRunExecutor, runExecutors } from "@/workbench/contributions";
import { runWithExecutor } from "./executors";
import { onRunExited, resetRuns, useRun } from "./store";

const config: RunConfig = {
  id: "cargo:test",
  name: "cargo test",
  kind: "cargo",
  command: "cargo",
  args: ["test"],
  cwd: null,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: null,
};

describe("run executors", () => {
  afterEach(() => resetRuns());

  it("launches the executor's command in the Run window and reports the exit", async () => {
    const finished = vi.fn();
    const launch = { ...config, args: ["llvm-cov", "test"] };
    const dispose = registerRunExecutor({
      id: "fake",
      label: (n) => `Fake '${n}'`,
      icon: "run",
      action: "fake.run",
      supports: () => true,
      prepare: async () => ({ launch, finished }),
    });
    expect(runExecutors().map((e) => e.id)).toContain("fake");
    await runWithExecutor(config, "fake");
    expect(ipc.runStart.mock.calls[0]![0]).toEqual(launch);
    const session = useRun.getState().sessions[0]!;
    expect(session.config).toEqual(config);
    onRunExited(7 as RunId, 0);
    await vi.waitFor(() => expect(finished).toHaveBeenCalledWith({ exitCode: 0, stopped: false }));
    dispose();
    expect(runExecutors().some((e) => e.id === "fake")).toBe(false);
  });

  it("keeps the configuration a narrowed launch came from, so the tab reruns from it", async () => {
    const dispose = registerRunExecutor({
      id: "base",
      label: (n) => n,
      icon: "run",
      action: "base.run",
      supports: () => true,
      prepare: async (c) => ({ launch: c, finished: () => {} }),
    });
    const narrowed = { ...config, id: "context:tests:cargo:test", args: ["test", "only_this"] };
    await runWithExecutor(narrowed, "base", config);
    const session = useRun.getState().sessions.at(-1)!;
    expect(session.config).toEqual(narrowed);
    expect(session.baseConfig).toEqual(config);
    dispose();
  });

  it("starts nothing in a worktree, and says where it works", async () => {
    ipc.runStart.mockClear();
    const notify = vi.fn();
    provideNotificationService({ notify });
    useProject.setState({ project: { root: "/w/orders", name: "orders" } as never });
    const prepare = vi.fn(async (c: RunConfig) => ({ launch: c, finished: () => {} }));
    const dispose = registerRunExecutor({
      id: "coverage",
      label: (n) => `Run '${n}' with Coverage`,
      icon: "run",
      action: "coverage.run",
      supports: () => true,
      prepare,
    });
    await runWithExecutor(config, "coverage", undefined, "/w/orders.worktrees/CRT-733");
    expect(prepare).not.toHaveBeenCalled();
    expect(ipc.runStart).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: "Run 'cargo test' with Coverage works only in the project, not in CRT-733",
        body: "Run it in the project, or open that folder as a project.",
      }),
    );
    await runWithExecutor(config, "coverage", undefined, null);
    expect(ipc.runStart).toHaveBeenCalledOnce();
    dispose();
    useProject.setState({ project: null });
  });

  it("does nothing when the executor declines", async () => {
    ipc.runStart.mockClear();
    const dispose = registerRunExecutor({
      id: "no",
      label: (n) => n,
      icon: "run",
      action: "no.run",
      supports: () => true,
      prepare: async () => null,
    });
    await runWithExecutor(config, "no");
    expect(ipc.runStart).not.toHaveBeenCalled();
    dispose();
  });
});
