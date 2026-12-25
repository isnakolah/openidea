import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  Channel: class {
    onmessage: ((m: unknown) => void) | null = null;
  },
}));

import { commands, type RunConfig, type RunOwner } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import {
  provideNotificationService,
  publishWorkPlaces,
  type WorkPlace,
} from "@/workbench/contributions";
import { takeOverAt } from "./owner";
import { useHostRuns } from "./places";
import { resetRuns, useRun, type RunSession } from "./store";

const PROJECT = "/dev/orders";
const TREE = `${PROJECT}.worktrees/CRT-733`;
const place = (over: Partial<WorkPlace>): WorkPlace => ({
  id: "project",
  root: PROJECT,
  ref: "orders",
  title: "orders",
  branch: "main",
  task: null,
  isProject: true,
  order: 0,
  ...over,
});
const config: RunConfig = {
  id: "npm:web",
  name: "Shop Web",
  kind: "npm",
  command: "run",
  args: [],
  cwd: null,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: null,
};
const you: RunOwner = {
  kind: "you",
  name: "",
  role: null,
  task: null,
  startedBy: null,
  taken: false,
};
const tester: RunOwner = {
  ...you,
  kind: "member",
  name: "Tester",
  role: "tester",
  task: 52,
};
const run = (
  runId: number,
  root: string,
  owner: RunOwner,
  startedAt: number,
  over: Partial<RunSession> = {},
) =>
  ({
    id: `s${runId}`,
    config,
    runId,
    status: "running",
    startedAt,
    root,
    owner,
    ...over,
  }) as RunSession;
const ok = (data: unknown) => ({ status: "ok", data }) as never;

beforeEach(() => {
  resetRuns();
  provideNotificationService({ notify: vi.fn() });
  useHostRuns.setState({ runs: [] });
  useProject.setState({ project: { root: PROJECT, name: "orders" } as never });
  const tree = place({
    id: "task:52",
    root: TREE,
    ref: "CRT-733",
    task: 52,
    isProject: false,
    order: 1,
  });
  publishWorkPlaces({ factory: true, tab: null, places: [place({}), tree] });
});
afterEach(() => {
  publishWorkPlaces({ factory: false, tab: null, places: [] });
  useProject.setState({ project: null });
  vi.restoreAllMocks();
});

it("takes over the newest run an agent has there, not the person's nor one of another place", async () => {
  useRun.setState({
    sessions: [
      run(1, TREE, tester, 10),
      run(2, TREE, tester, 20),
      run(3, TREE, you, 30),
      run(4, PROJECT, tester, 40),
      run(5, TREE, tester, 50, { status: "finished" }),
    ],
  });
  const take = vi
    .spyOn(commands, "runTakeOver")
    .mockResolvedValue(ok({ owner: { ...you, taken: true } }));
  takeOverAt(TREE)!();
  await vi.waitFor(() =>
    expect(useRun.getState().sessions[1]!.owner?.taken).toBe(true),
  );
  expect(take).toHaveBeenCalledExactlyOnceWith(2);
});

it("finds a run no tab of this window shows", async () => {
  const info = {
    id: 9,
    configId: config.id,
    name: config.name,
    pid: 1,
    running: true,
    pty: false,
    root: TREE,
    owner: tester,
    startedMs: 60,
  };
  useHostRuns.setState({ runs: [info] });
  useRun.setState({ sessions: [run(1, TREE, tester, 10)] });
  const attach = vi
    .spyOn(commands, "runAttach")
    .mockResolvedValue(ok({ info, config, buffered: [] }));
  const take = vi
    .spyOn(commands, "runTakeOver")
    .mockResolvedValue(ok({ owner: { ...you, taken: true } }));
  takeOverAt(TREE)!();
  await vi.waitFor(() => expect(take).toHaveBeenCalledExactlyOnceWith(9));
  expect(attach).toHaveBeenCalledTimes(1);
});

it("has nothing to take over where no agent runs anything", () => {
  expect(takeOverAt(TREE)).toBeNull();
  useRun.setState({
    sessions: [
      run(1, TREE, you, 10),
      run(2, TREE, { ...tester, taken: true }, 20),
    ],
  });
  expect(takeOverAt(TREE)).toBeNull();
  expect(takeOverAt(PROJECT)).toBeNull();
});
