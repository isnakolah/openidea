import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BackgroundCheckout, RunInfo, RunOwner } from "@/platform/ipc";

const ipc = vi.hoisted(() => ({ projectBackgroundWork: vi.fn(), runPlaceList: vi.fn() }));
const events = vi.hoisted(() => new Map<string, () => void>());
vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return {
    ...real,
    isTauri: () => true,
    commands: { ...real.commands, ...ipc },
    onIdeEvent: (name: string, run: () => void) => {
      events.set(name, run);
      return () => events.delete(name);
    },
  };
});

import { isBusy, useBackgroundWork } from "./backgroundWork";
import { publishWorkPlaces } from "./contributions";

const ROOT = "/w/orders";
const LATE = "/w/orders.worktrees/CRT-733";
const checkout = (over: Partial<BackgroundCheckout> = {}): BackgroundCheckout => ({
  root: LATE,
  branch: "feature/CRT-733-late-orders",
  unsaved: 0,
  runs: ["Orders API"],
  debugSessions: [],
  busyTerminals: 0,
  ...over,
});
const tester: RunOwner = { kind: "member", name: "Tester", role: "tester", task: 52, startedBy: null, taken: false };
const run = (over: Partial<RunInfo> = {}): RunInfo => ({
  id: 7,
  configId: "api",
  name: "Orders API",
  pid: 10,
  running: true,
  pty: false,
  root: LATE,
  owner: tester,
  port: 5002,
  startedMs: 1000,
  ...over,
});
const answer = (data: unknown) => ({ status: "ok", data });
const factory = (on: boolean) => publishWorkPlaces({ factory: on, tab: null, places: [] });

beforeEach(() => {
  vi.clearAllMocks();
  ipc.projectBackgroundWork.mockResolvedValue(answer([checkout()]));
  ipc.runPlaceList.mockResolvedValue(answer([run()]));
});
afterEach(() => factory(false));

it("asks nothing of the runs without a factory", async () => {
  const { result } = renderHook(() => useBackgroundWork(ROOT));
  await waitFor(() => expect(result.current).toEqual([{ ...checkout(), running: [] }]));
  act(() => events.get("runsChanged")!());
  expect(ipc.projectBackgroundWork).toHaveBeenCalledOnce();
  expect(ipc.runPlaceList).not.toHaveBeenCalled();
});

it("says with a factory whose runs they are, since when and on which port", async () => {
  factory(true);
  const elsewhere = run({ id: 8, name: "Shop Web", root: "/w/orders.worktrees/CRT-741" });
  const waits = run({ id: 9, name: "Order Tests", running: false });
  ipc.runPlaceList.mockResolvedValue(answer([run(), elsewhere, waits]));
  const { result } = renderHook(() => useBackgroundWork(ROOT));
  await waitFor(() =>
    expect(result.current[0]?.running).toEqual([{ name: "Orders API", port: 5002, startedMs: 1000, owner: tester }]),
  );
  ipc.runPlaceList.mockResolvedValue(answer([run({ port: 5003 })]));
  act(() => events.get("runsChanged")!());
  await waitFor(() => expect(result.current[0]?.running[0]?.port).toBe(5003));
});

it("does not ask when nothing runs, and shows the checkout when an older host has no such list", async () => {
  factory(true);
  ipc.projectBackgroundWork.mockResolvedValue(answer([checkout({ runs: [], unsaved: 2 })]));
  const { result } = renderHook(() => useBackgroundWork(ROOT));
  await waitFor(() => expect(result.current).toHaveLength(1));
  expect(ipc.runPlaceList).not.toHaveBeenCalled();
  ipc.projectBackgroundWork.mockResolvedValue(answer([checkout()]));
  ipc.runPlaceList.mockRejectedValue(new Error("unknown command"));
  act(() => events.get("checkoutActivity")!());
  await waitFor(() => expect(result.current).toEqual([{ ...checkout(), running: [] }]));
});

it("shows nothing of another checkout, and stops listening when it goes", async () => {
  const { result, rerender, unmount } = renderHook(({ root }) => useBackgroundWork(root), {
    initialProps: { root: ROOT as string | undefined },
  });
  await waitFor(() => expect(result.current).toHaveLength(1));
  rerender({ root: undefined });
  expect(result.current).toEqual([]);
  unmount();
  expect(events.size).toBe(0);
});

it("counts runs, debuggers, busy terminals and unsaved files as work", () => {
  const idle = checkout({ runs: [] });
  expect(isBusy(idle)).toBe(false);
  expect([checkout(), { ...idle, debugSessions: ["Orders API"] }, { ...idle, busyTerminals: 1 }].every(isBusy)).toBe(
    true,
  );
  expect(isBusy({ ...idle, unsaved: 1 })).toBe(true);
});
