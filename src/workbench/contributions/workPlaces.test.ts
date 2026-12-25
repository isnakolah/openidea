import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { ProjectInfo } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import {
  keepPlace,
  placeItems,
  placeOfRoot,
  publishWorkPlaces,
  registerPlaceItems,
  registerPlaceState,
  setShownRepositories,
  usePlaceState,
  useShownRepositories,
  useWorkPlace,
  useWorkPlaces,
  type PlaceState,
  type WorkPlace,
} from "./workPlaces";

const KEY = "openidea.place.kept:/dev/orders";
const open = (root: string | null) =>
  useProject.setState({ project: root === null ? null : ({ root, name: root.split("/").at(-1) } as ProjectInfo) });

const place = (id: string, over: Partial<WorkPlace> = {}): WorkPlace => ({
  id,
  root: `/dev/orders.worktrees/${id.replace(":", "-")}`,
  ref: id,
  title: id,
  branch: null,
  task: null,
  isProject: false,
  order: 1,
  ...over,
});
const orders = () => place("project", { root: "/dev/orders", ref: "orders", isProject: true, order: 0 });
const late = () => place("task:52", { ref: "CRT-733", task: 52 });
const queue = () => place("task:49", { ref: "#49", task: 49 });
const publish = (tab: string | null, places = [orders(), late(), queue()], factory = true) =>
  act(() => publishWorkPlaces({ factory, tab, places }));

const shown = () => renderHook(() => useWorkPlace()).result;

beforeEach(() => {
  localStorage.clear();
  // Another project in between, so that nothing of the test before is known.
  open("/dev/other");
  publish(null, [], false);
  open("/dev/orders");
});

describe("where the tab works", () => {
  it("follows the tab", () => {
    const at = shown();
    publish("task:52");
    expect(at.current?.ref).toBe("CRT-733");
    publish("task:49");
    expect(at.current?.ref).toBe("#49");
    publish("project");
    expect(at.current?.root).toBe("/dev/orders");
    publish("task:7");
    expect(at.current?.id).toBe("project");
  });

  it("stays in the place that is kept, and follows again", () => {
    const at = shown();
    publish("task:52");
    act(() => keepPlace("task:49"));
    expect(at.current?.id).toBe("task:49");
    publish("project");
    expect(at.current?.id).toBe("task:49");
    expect(localStorage.getItem(KEY)).toBe("task:49");
    act(() => keepPlace("project"));
    publish("task:52");
    expect(at.current?.id).toBe("project");
    act(() => keepPlace(null));
    expect(at.current?.id).toBe("task:52");
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("keeps the place for its project, and waits for its worktree to be read", () => {
    localStorage.setItem(KEY, "task:49");
    const at = shown();
    publish("task:52", [orders(), late()]);
    expect([at.current?.id, useWorkPlaces.getState().kept]).toEqual(["task:52", null]);
    publish("task:52");
    expect(at.current?.id).toBe("task:49");
    act(() => open("/dev/other"));
    expect(at.current?.root).toBe("/dev/other");
    publish(null, []);
    expect(useWorkPlaces.getState().kept).toBeNull();
    expect(localStorage.getItem(KEY)).toBe("task:49");
  });

  it("follows the tab when the kept worktree is gone, also when one comes back under its name", () => {
    const at = shown();
    publish("task:52");
    act(() => keepPlace("task:49"));
    publish("task:52", [orders(), late()]);
    expect([at.current?.id, useWorkPlaces.getState().kept]).toEqual(["task:52", null]);
    publish("task:52");
    expect(at.current?.id).toBe("task:52");
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("is the project without a factory, and nowhere without a project", () => {
    localStorage.setItem(KEY, "task:49");
    const at = shown();
    expect(at.current).toMatchObject({ id: "project", root: "/dev/orders", ref: "orders", isProject: true });
    publish(null, [], false);
    expect(at.current).toMatchObject({ id: "project", ref: "orders" });
    expect(useWorkPlaces.getState()).toMatchObject({ factory: false, kept: null });
    act(() => open(null));
    expect(at.current).toBeNull();
  });

  it("finds the place of a folder", () => {
    publish(null);
    expect(placeOfRoot("/dev/orders.worktrees/task-52")?.task).toBe(52);
    expect(placeOfRoot("/dev/orders")?.isProject).toBe(true);
    expect([placeOfRoot("/dev/elsewhere"), placeOfRoot(null), placeOfRoot(undefined)]).toEqual([null, null, null]);
    publish(null, [], false);
    expect(placeOfRoot("/dev/orders")?.ref).toBe("orders");
  });

  it("tells nobody when the same places are published again", () => {
    publish("task:52");
    const before = useWorkPlaces.getState();
    publish("task:52");
    expect(useWorkPlaces.getState()).toBe(before);
    publish("task:52", [orders(), { ...late(), title: "New" }, queue()]);
    expect(useWorkPlaces.getState().places[2]).toBe(before.places[2]);
  });
});

it("collects what can be started in one place only", () => {
  const item = { id: "flow", icon: null, label: "Order flow", detail: "", run: () => {} };
  const off = registerPlaceItems((at) => (at.task === 52 ? [item] : []));
  expect([placeItems(late()), placeItems(queue())]).toEqual([[item], []]);
  off();
  expect(placeItems(late())).toEqual([]);
});

it("says what a place is doing, the most important first", () => {
  const root = "/dev/orders";
  let build: PlaceState | null = null;
  const listeners = new Set<() => void>();
  const subscribe = (changed: () => void) => {
    listeners.add(changed);
    return () => listeners.delete(changed);
  };
  const { result } = renderHook(() => usePlaceState(root));
  expect(result.current).toBeNull();
  const offs: (() => void)[] = [];
  act(() => {
    offs.push(registerPlaceState({ read: () => ({ text: "1 running", tone: "muted" }), subscribe, rank: 1 }));
    offs.push(registerPlaceState({ read: (at) => (at === root ? build && { ...build } : null), subscribe, rank: 0 }));
  });
  expect(result.current).toEqual({ text: "1 running", tone: "muted" });
  act(() => {
    build = { text: "2 errors", tone: "danger" };
    listeners.forEach((changed) => changed());
  });
  expect(result.current).toEqual({ text: "2 errors", tone: "danger" });
  act(() => offs.forEach((off) => off()));
  expect(result.current).toBeNull();
  expect(listeners.size).toBe(0);
});

describe("the repository of a place", () => {
  const payments = { id: "payments", name: "payments", root: "/dev/payments", home: false };
  const refund = (repository: WorkPlace["repository"]) =>
    place("task:58", { root: "/dev/payments.worktrees/CRT-840", task: 58, repository });

  it("is a change like any other, and the same one again is none", () => {
    publish("task:58", [orders(), refund(null)]);
    const before = useWorkPlaces.getState().places;
    publish("task:58", [orders(), refund(payments)]);
    const after = useWorkPlaces.getState().places;
    expect(after).not.toBe(before);
    expect(after[0]).toBe(before[0]);
    expect(shown().current?.repository).toEqual(payments);
    publish("task:58", [orders(), refund({ ...payments })]);
    expect(useWorkPlaces.getState().places).toBe(after);
  });
});

it("remembers for each project which repositories the Project window shows", () => {
  const { result } = renderHook(() => useShownRepositories());
  expect(result.current).toBe("here");
  act(() => setShownRepositories("all"));
  expect(result.current).toBe("all");
  expect(localStorage.getItem("openidea.place.repositories:/dev/orders")).toBe("all");
  act(() => open("/dev/other"));
  expect(result.current).toBe("here");
  act(() => open("/dev/orders"));
  expect(result.current).toBe("all");
  act(() => setShownRepositories("here"));
  expect(localStorage.getItem("openidea.place.repositories:/dev/orders")).toBeNull();
});
