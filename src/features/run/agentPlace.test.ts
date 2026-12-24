import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { McpRunAgent, ProjectInfo, RunConfig } from "@/platform/ipc";

const ipc = vi.hoisted(() => ({
  runStart: vi.fn(),
  runStop: vi.fn(async () => ({ status: "ok", data: null })),
  runConfigs: vi.fn(async () => ({ status: "ok", data: [] as unknown[] })),
  runSaveConfigs: vi.fn(async () => ({ status: "ok", data: null })),
}));
vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return { ...real, isTauri: () => true, commands: { ...real.commands, ...ipc } };
});
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ listen: async () => () => {} }),
}));
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  Channel: class {
    onmessage: ((m: unknown) => void) | null = null;
  },
}));
vi.mock("./dialogs", () => ({
  confirmRerun: vi.fn(async () => true),
  confirmTerminate: vi.fn(async () => true),
  RunDialogsOverlay: () => null,
}));

import { executeActionOrThrow } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { useProject } from "@/platform/project";
import {
  provideNotificationService,
  provideToolWindowService,
  publishWorkPlaces,
  type ToolWindowService,
} from "@/workbench/contributions";
import { activate } from "./index";
import { resetRuns, startRun, useRun } from "./store";

const ROOT = "/w/orders";
const LATE = "/w/orders.worktrees/CRT-733";
const api: RunConfig = {
  id: "api",
  name: "Orders API",
  kind: "shell",
  command: "serve",
  args: [],
  cwd: ROOT,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: null,
};
const agent: McpRunAgent = {
  taskId: "t1",
  title: "Refuse late orders",
  provider: "Claude Code",
  branch: "feature/CRT-733-late-orders",
};
const started = (config: RunConfig, place: string | null) =>
  executeActionOrThrow("run.mcpStart", { config, agent, place });
const sessions = () => useRun.getState().sessions.map((s) => [s.root ?? null, s.status]);

let dispose: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  let id = 0;
  // The host moved an agent's configuration, and says where it runs.
  ipc.runStart.mockImplementation(async (config: RunConfig) => ({
    status: "ok",
    data: { id: ++id, configId: config.id, name: config.name, pid: id, running: true, pty: false, root: config.cwd },
  }));
  provideNotificationService({ notify: vi.fn() });
  provideToolWindowService({
    show: vi.fn(),
    hide: vi.fn(),
    isVisible: () => false,
  } as unknown as ToolWindowService);
  useProject.setState({ project: { root: ROOT, name: "orders", trusted: true } as ProjectInfo });
  dispose = activate();
  setContext("projectOpen", true);
  useRun.setState({ configs: [api], loaded: true, selectedId: api.id });
});
afterEach(() => {
  dispose();
  resetRuns(false);
  publishWorkPlaces({ factory: false, tab: null, places: [] });
  useProject.setState({ project: null });
});

it("keeps the project's run when an agent starts the same configuration in its worktree", async () => {
  await startRun(api);
  await started({ ...api, cwd: LATE }, LATE);
  expect(ipc.runStop).not.toHaveBeenCalled();
  expect(sessions()).toEqual([
    [ROOT, "running"],
    [LATE, "running"],
  ]);
  // The host knows the worktree of its agent: the configuration goes back as it came, without a place.
  expect(ipc.runStart).toHaveBeenLastCalledWith(
    expect.objectContaining({ id: "api", cwd: LATE }),
    null,
    expect.anything(),
    expect.any(Number),
  );
});

it("replaces the run of the same place, as before: the project's by one in the project", async () => {
  await startRun(api);
  await started({ ...api, cwd: LATE }, LATE);
  const again = started(api, null);
  await vi.waitFor(() => expect(ipc.runStop).toHaveBeenCalledExactlyOnceWith(1));
  useRun.setState((s) => ({
    sessions: s.sessions.map((o) => (o.root === ROOT ? { ...o, status: "finished", endedAt: 1 } : o)),
  }));
  await again;
  expect(sessions()).toEqual([
    [ROOT, "running"],
    [LATE, "running"],
  ]);
  expect(ipc.runStop).toHaveBeenCalledOnce();
});
