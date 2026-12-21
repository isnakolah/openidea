import { describe, expect, it } from "vitest";
import type { AgentTask } from "@/bindings";
import { placesOf } from "./sessionSlots";

const task = (id: string, updatedMs: number, extra: Partial<AgentTask> = {}) =>
  ({ id, updatedMs, status: "ready", ...extra }) as unknown as AgentTask;

const never = () => false;

describe("session places", () => {
  it("start with the open session, then the most recent ones", () => {
    const tasks = [task("a", 1), task("b", 5), task("c", 9), task("d", 3), task("e", 7)];
    expect(placesOf({ tasks, current: "b", order: [], asking: never })).toEqual(["b", "c", "e", "d"]);
  });

  it("stay when another session opens or is touched", () => {
    const tasks = [task("a", 1), task("b", 5), task("c", 9), task("d", 3)];
    const order = ["a", "b", "c", "d"];
    for (const current of ["a", "c", "d"]) expect(placesOf({ tasks, current, order, asking: never })).toEqual(order);
  });

  it("give an archived session's place away without moving the open one's neighbours", () => {
    const tasks = [task("a", 1), task("b", 5), task("c", 9, { status: "archived" }), task("d", 3), task("e", 2)];
    expect(placesOf({ tasks, current: "a", order: ["a", "b", "c", "d"], asking: never })).toEqual(["a", "b", "d", "e"]);
  });

  it("seat a session opened from the list where the one touched longest ago was", () => {
    const tasks = [task("a", 4), task("b", 1), task("c", 3), task("d", 2), task("x", 0)];
    expect(placesOf({ tasks, current: "x", order: ["a", "b", "c", "d"], asking: never })).toEqual(["a", "x", "c", "d"]);
  });

  it("make room for a session that waits on the user, never taking the open one's place", () => {
    const tasks = [task("a", 1), task("b", 8), task("c", 7), task("d", 6), task("q", 0)];
    const asking = (t: AgentTask) => t.id === "q";
    expect(placesOf({ tasks, current: "a", order: ["a", "b", "c", "d"], asking })).toEqual(["a", "b", "c", "q"]);
  });
});
