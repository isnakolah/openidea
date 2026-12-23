/** What the version before places kept of the run configurations, written out as it stored it. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const ipc = vi.hoisted(() => ({
  runConfigs: vi.fn(),
  runTemplates: vi.fn(async () => ({ status: "ok", data: [] })),
  runApplySettings: vi.fn(async (configs: unknown) => ({ status: "ok", data: configs })),
  runRunning: vi.fn(async () => ({ status: "ok", data: [] })),
}));
vi.mock("@/platform/ipc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/platform/ipc")>()),
  isTauri: () => true,
  commands: ipc,
}));

import type { RunConfig } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { loadConfigs, resetRuns, useRun } from "./store";

const ROOT = "/work/orders";
const config = (id: string): RunConfig => ({
  id,
  name: id,
  kind: "shell",
  command: "serve",
  args: [id],
  cwd: null,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: null,
});

beforeEach(() => {
  resetRuns();
  localStorage.clear();
  useProject.setState({ project: { root: ROOT, name: "orders", trusted: true } as never });
  ipc.runConfigs.mockResolvedValue({ status: "ok", data: [config("api"), config("web"), config("tests")] });
});
afterEach(() => {
  resetRuns();
  localStorage.clear();
  useProject.setState({ project: null });
});

it("finds the selection, the pinned, the recent and the temporary ones again", async () => {
  localStorage.setItem(`openidea.run.selected:${ROOT}`, "web");
  localStorage.setItem(`openidea.run.pinned:${ROOT}`, '["tests"]');
  localStorage.setItem(`openidea.run.recent:${ROOT}`, '["factory:52:web","api"]');
  localStorage.setItem(`openidea.run.collapsedGroups:${ROOT}`, '["shell"]');
  localStorage.setItem(
    `openidea.run.temporary.v2:${ROOT}`,
    JSON.stringify([config("one test"), { ...config("factory:52:web"), cwd: "/work/orders.worktrees/factory-52" }]),
  );
  await loadConfigs();
  const run = useRun.getState();
  expect(run.loadError).toBeNull();
  expect(run.selectedId).toBe("web");
  expect(run.pinned).toEqual(["tests"]);
  expect(run.collapsedGroups).toEqual(["shell"]);
  // What it made to run one in a worktree is that configuration itself now.
  expect(run.recent).toEqual(["web", "api"]);
  expect(run.temporary).toEqual(["one test"]);
  expect(localStorage.getItem(`openidea.run.selected:${ROOT}`)).toBe("web");
});

it("shows the configuration that was selected as a task's own", async () => {
  localStorage.setItem(`openidea.run.selected:${ROOT}`, "factory:52:web");
  await loadConfigs();
  expect(useRun.getState().selectedId).toBe("web");
});
