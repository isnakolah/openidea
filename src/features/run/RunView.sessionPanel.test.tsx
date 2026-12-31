// Its own file: the IPC mocks below would change what the other RunView tests see.
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { RunConfig } from "@/platform/ipc";
import { provideToolWindowService, type ToolWindowService } from "@/workbench/contributions";
import { ConsoleModel } from "./console";
import { resetRuns, runtime, setPendingInput, startRun } from "./store";
import { TestResults } from "./testing";
import { SessionPanel } from "./RunView";

const ipc = vi.hoisted(() => ({
  runStart: vi.fn((_config: unknown, _channel: unknown) =>
    Promise.resolve({
      status: "ok" as const,
      data: { id: 9, configId: "c", name: "c", pid: 1, running: true, pty: false },
    }),
  ),
  runStop: vi.fn(async () => ({ status: "ok" as const, data: null })),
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

describe("SessionPanel test result views", () => {
  const testConfig: RunConfig = {
    id: "junit:CartTest",
    name: "CartTest",
    kind: "shell",
    command: "true",
    args: [],
    cwd: null,
    env: {},
    detected: false,
    isTest: true,
    debugAdapter: null,
  };
  const total = ["CartTest", "total"];

  beforeEach(() => {
    resetRuns(false);
    provideToolWindowService({ show: vi.fn(), hide: vi.fn() } as unknown as ToolWindowService);
  });
  afterEach(() => resetRuns(false));

  it("refreshes the test views on test result changes, not on console flushes", async () => {
    const started = (await startRun(testConfig, undefined, undefined, { prepared: true }))!;
    const rt = runtime(started.id)!;
    rt.tests!.apply([
      { type: "output", path: total, line: "printed by total" },
      { type: "result", path: total, status: "failed", durationMs: 12 },
    ]);
    const counts = vi.spyOn(TestResults.prototype, "counts");
    const duration = vi.spyOn(TestResults.prototype, "totalDurationMs");
    onTestFinished(() => {
      counts.mockRestore();
      duration.mockRestore();
    });
    render(<SessionPanel session={started} showLifecycle={false} />);
    expect(screen.getByText("1 failing")).toBeTruthy();
    counts.mockClear();
    duration.mockClear();

    // Selecting a test builds its output model once.
    fireEvent.mouseDown(screen.getByText("total"));
    expect(screen.getByRole("button", { name: "Show all output" })).toBeTruthy();
    const append = vi.spyOn(ConsoleModel.prototype, "append");
    onTestFinished(() => append.mockRestore());

    // A console flush carrying no test event bumps only the session version.
    rt.console.append({ kind: "stdout", text: "noise\n" });
    act(() => setPendingInput(started.id, "typed"));
    expect(append).toHaveBeenCalledTimes(1);
    expect(counts).not.toHaveBeenCalled();
    expect(duration).not.toHaveBeenCalled();

    // A real test result change bumps the results version and refreshes the views.
    rt.tests!.apply([{ type: "result", path: ["CartTest", "checkout"], status: "failed" }]);
    act(() => setPendingInput(started.id, "typed again"));
    expect(counts).toHaveBeenCalled();
    expect(duration).toHaveBeenCalled();
    expect(screen.getByText("2 failing")).toBeTruthy();
    expect(screen.getByText("checkout")).toBeTruthy();
  });
});
