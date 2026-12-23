import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RemoteOp } from "@/bindings";
import { commands } from "@/platform/ipc";
import { useWorkPlaces } from "@/workbench/contributions";

const ask = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/messages", async (original) => ({ ...(await original<object>()), ask }));

import { mayPush } from "./pushHold";

const repo = "/dev/orders.worktrees/CRT-733";
const push: RemoteOp = { op: "push", force_with_lease: false, set_upstream: false };
const check = vi.fn();

beforeEach(() => {
  ask.mockReset().mockResolvedValue({ button: "cancel", checked: false });
  check.mockReset().mockResolvedValue({ status: "ok", data: null });
  vi.spyOn(commands, "factoryPushCheck").mockImplementation(check);
  useWorkPlaces.setState({
    factory: true,
    places: [
      {
        id: "task:52",
        root: repo,
        ref: "CRT-733",
        title: "Refuse orders after closing",
        branch: "fix/CRT-733",
        task: 52,
        isProject: false,
        order: 1,
      },
    ],
  });
});

afterEach(() => {
  useWorkPlaces.setState({ factory: false, places: [] });
  vi.restoreAllMocks();
});

it("asks with the file and the line, and Cancel is the answer unless it is said", async () => {
  check.mockResolvedValue({ status: "ok", data: { kind: "secret", task: 52, place: "pay.ts, line 1" } });
  expect(await mayPush([{ repo, op: push }])).toBe(false);
  const { body, focusCancel, buttons } = ask.mock.calls[0]![0];
  expect(body).toContain("pay.ts, line 1 on the branch of CRT-733 holds what looks like a secret.");
  expect(focusCancel).toBe(true);
  expect(buttons).toEqual([{ id: "push", label: "Push Anyway" }]);
});

it("pushes when the person says so", async () => {
  check.mockResolvedValue({ status: "ok", data: { kind: "message", task: 52 } });
  ask.mockResolvedValue({ button: "push", checked: false });
  expect(await mayPush([{ repo, op: push }])).toBe(true);
});

it("asks too when it could not be checked", async () => {
  check.mockResolvedValue({ status: "error", error: { kind: "internal", message: "the host is gone" } });
  expect(await mayPush([{ repo, op: push }])).toBe(false);
  expect(ask.mock.calls[0]![0].body).toContain("the host is gone");
});

it("asks nothing for another branch, for a fetch, or without a factory", async () => {
  expect(await mayPush([{ repo, op: push }])).toBe(true);
  expect(await mayPush([{ repo, op: { op: "fetch" } }])).toBe(true);
  expect(check).toHaveBeenCalledTimes(1);
  useWorkPlaces.setState({ factory: false });
  expect(await mayPush([{ repo, op: push }])).toBe(true);
  expect(check).toHaveBeenCalledTimes(1);
  expect(ask).not.toHaveBeenCalled();
});

it("checks the branch and the commit that are pushed", async () => {
  const op: RemoteOp = { op: "pushBranch", branch: "fix/CRT-733", revision: "a1b2c3d", force_with_lease: false };
  await mayPush([{ repo, op }]);
  expect(check).toHaveBeenCalledWith(repo, "fix/CRT-733", "a1b2c3d", null);
});

it("checks a tag that is pushed alone, and all tags that go along with a branch", async () => {
  check.mockResolvedValue({ status: "ok", data: { kind: "secret", task: 52, place: "pay.ts, line 1" } });
  expect(await mayPush([{ repo, op: { op: "pushTag", tag: "try-1", remote: "origin" } }])).toBe(false);
  expect(check).toHaveBeenLastCalledWith(repo, null, null, { kind: "one", name: "try-1" });
  expect(ask.mock.calls[0]![0].body).toContain("pay.ts, line 1");
  await mayPush([{ repo, op: { ...push, tags: "all" } }]);
  expect(check).toHaveBeenLastCalledWith(repo, null, null, { kind: "all" });
  await mayPush([{ repo, op: { ...push, tags: "currentBranch" } }]);
  expect(check).toHaveBeenLastCalledWith(repo, null, null, null);
});
