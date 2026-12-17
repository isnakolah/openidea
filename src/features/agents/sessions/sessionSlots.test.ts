import { describe, expect, it } from "vitest";
import type { AgentTask } from "@/bindings";
import { afterSwitch, slotsOf } from "./sessionSlots";

const task = (id: string, updatedMs: number, extra: Partial<AgentTask> = {}) =>
  ({ id, updatedMs, status: "ready", ...extra }) as unknown as AgentTask;

const never = () => false;

describe("session slots", () => {
  it("fills empty slots with the most recent sessions other than the current one", () => {
    const tasks = [task("a", 1), task("b", 5), task("c", 9), task("d", 3), task("e", 7)];
    expect(slotsOf({ tasks, current: "c", order: [], asking: never })).toEqual(["e", "b", "d"]);
  });

  it("keeps slots in their places and drops archived sessions", () => {
    const tasks = [task("a", 1), task("b", 5), task("c", 9, { status: "archived" }), task("d", 3)];
    expect(slotsOf({ tasks, current: null, order: ["a", "c", "d"], asking: never })).toEqual(["a", "d", "b"]);
  });

  it("puts a session that waits on the user first, even when it was not shown", () => {
    const tasks = [task("a", 9), task("b", 8), task("c", 7), task("q", 1)];
    const asking = (t: AgentTask) => t.id === "q";
    expect(slotsOf({ tasks, current: null, order: ["a", "b", "c"], asking })).toEqual(["q", "a", "b"]);
    expect(slotsOf({ tasks, current: null, order: ["a", "q", "c"], asking })).toEqual(["q", "a", "c"]);
  });

  it("gives the session you leave the place of the one you open", () => {
    expect(afterSwitch(["a", "b", "c"], "x", "b")).toEqual(["a", "x", "c"]);
    // Twice brings you back.
    expect(afterSwitch(["a", "x", "c"], "b", "x")).toEqual(["a", "b", "c"]);
  });

  it("puts the session you leave first when the one you open was not a slot", () => {
    expect(afterSwitch(["a", "b", "c"], "x", "y")).toEqual(["x", "a", "b"]);
    expect(afterSwitch(["a", "b"], null, "b")).toEqual(["a"]);
  });
});
