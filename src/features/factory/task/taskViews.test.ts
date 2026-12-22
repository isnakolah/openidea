import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { openTaskSubView, registerTaskSubView, taskSubViews, useTaskSubViewAt } from "./taskViews";

const world = vi.hoisted(() => ({ show: vi.fn(async () => {}) }));
vi.mock("./open", () => ({ showTab: world.show }));

const view = (id: "changes" | "checks" | "flows" | "usage") => registerTaskSubView({ id, render: () => null });
let off: (() => void)[] = [];
afterEach(() => {
  off.forEach((d) => d());
  off = [];
});
const ids = () => taskSubViews().map((v) => v.id);

it("keeps the views in the order of the page, whoever comes first", () => {
  off = [view("usage"), view("flows"), view("changes"), view("checks")];
  expect(ids()).toEqual(["changes", "checks", "flows", "usage"]);
  off[1]!();
  expect(ids()).toEqual(["changes", "checks", "usage"]);
});

it("has a view once when it is registered again, and keeps the later one", () => {
  const first = view("changes");
  off = [view("changes")];
  first();
  expect(ids()).toEqual(["changes"]);
});

it("tells a view what it was asked to show, until it is opened for something else", async () => {
  const at = (task: number) => renderHook(() => useTaskSubViewAt(task)).result.current;
  await openTaskSubView(42, "flows", { step: 4 });
  expect(world.show).toHaveBeenLastCalledWith({ task: 42, view: "flows" }, true);
  expect([at(42), at(41)]).toEqual([{ step: 4 }, null]);
  await openTaskSubView(42, null);
  expect(world.show).toHaveBeenLastCalledWith({ task: 42, view: "place" }, true);
  expect(at(42)).toBeNull();
});
