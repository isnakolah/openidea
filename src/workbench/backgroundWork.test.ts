import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BackgroundCheckout } from "@/platform/ipc";

const ipc = vi.hoisted(() => ({ projectBackgroundWork: vi.fn() }));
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
const answer = (data: unknown) => ({ status: "ok", data });
const factory = (on: boolean) => publishWorkPlaces({ factory: on, tab: null, places: [] });

beforeEach(() => {
  vi.clearAllMocks();
  ipc.projectBackgroundWork.mockResolvedValue(answer([checkout()]));
});
afterEach(() => factory(false));

it("follows the runs of the other places only with a factory", async () => {
  const { result } = renderHook(() => useBackgroundWork(ROOT));
  await waitFor(() => expect(result.current).toEqual([checkout()]));
  act(() => events.get("runsChanged")!());
  expect(ipc.projectBackgroundWork).toHaveBeenCalledOnce();
  factory(true);
  ipc.projectBackgroundWork.mockResolvedValue(answer([checkout({ runs: ["Orders API", "Shop Web"] })]));
  act(() => events.get("runsChanged")!());
  await waitFor(() => expect(result.current[0]?.runs).toEqual(["Orders API", "Shop Web"]));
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
