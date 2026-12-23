import { afterEach, beforeEach, expect, it } from "vitest";
import { isHeldPath, isLibraryPath } from "@/editor/api";
import { useProject } from "@/platform/project";
import { builder1 } from "../sample/people";
import { tableForTwo } from "../sample/table";
import { task42 } from "../sample/task42";
import { useFactory } from "../store";
import { startHolding } from "./held";

const open = (root: string) => useProject.setState({ project: { root } as never });
const known = (...members: { task: number | null; worktree: string | null }[]) =>
  useFactory.setState({ factory: tableForTwo({ members: members.map((m) => ({ ...builder1, ...m })) }) });
const held = (path: string) => isHeldPath(`${path}/src/a.ts`);

let stop = () => {};
beforeEach(() => {
  useFactory.setState(useFactory.getInitialState(), true);
  open("/app");
  stop = startHolding();
});
afterEach(() => {
  stop();
  useProject.setState({ project: null });
});

it("holds the worktrees of the tasks, not the person's own files", () => {
  expect(held("/trees/52")).toBe(false);
  known({ task: 52, worktree: "/trees/52" }, { task: null, worktree: "/trees/left" }, { task: 53, worktree: null });
  expect(held("/trees/52")).toBe(true);
  expect(isLibraryPath("/trees/52/src/a.ts")).toBe(false);
  expect(held("/trees/left")).toBe(false);
  expect(held("/app")).toBe(false);
  const detail = task42("09:30");
  detail.workspace = { ...detail.workspace, path: "/trees/42" };
  useFactory.setState({ details: new Map([[42, detail]]) });
  expect(held("/trees/42")).toBe(true);
  useFactory.setState({ factory: null, details: new Map() });
  expect(held("/trees/52")).toBe(false);
});

it("lets go of the one worktree the window goes to, and holds it again after the way back", () => {
  known({ task: 52, worktree: "/trees/52" }, { task: 50, worktree: "/trees/50" });
  open("/trees/52");
  expect([held("/trees/52"), held("/trees/50")]).toEqual([false, true]);
  // The factory is read again in the new place.
  useFactory.setState({ factory: undefined });
  expect([held("/trees/52"), held("/trees/50")]).toEqual([false, true]);
  open("/app");
  expect([held("/trees/52"), held("/trees/50")]).toEqual([true, true]);
});

it("never holds the files of the open project, also when a task works in a folder around it", () => {
  known({ task: 52, worktree: "/app" });
  open("/app/trees/50");
  expect(held("/app/trees/50")).toBe(false);
});
