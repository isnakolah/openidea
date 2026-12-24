import { describe, expect, it } from "vitest";
import type { AgentEntry, AgentTask } from "@/bindings";
import { nowOf } from "./now";

const task = (over: Partial<AgentTask> = {}) =>
  ({ id: "s", status: "running", error: null, queue: [], retry: null, updatedMs: 1, ...over }) as AgentTask;
const user = (text: string, over: object = {}) => ({ type: "user", text, attachments: [], ...over }) as AgentEntry;
const agent = (text: string) => ({ type: "agent", text }) as AgentEntry;
const tool = (over: object) =>
  ({
    type: "tool",
    id: "t",
    title: "",
    kind: "other",
    status: "running",
    locations: [],
    diffs: [],
    ...over,
  }) as unknown as AgentEntry;

describe("what a session does now", () => {
  it("has the message, the step and the last words of the turn that runs", () => {
    const entries = [
      user("old", { doneMs: 1 }),
      agent("Done."),
      user("now"),
      agent("I look."),
      tool({ attribution: { mcpTool: "board_read" } }),
    ];
    expect(nowOf(task(), entries)).toMatchObject({
      state: "running",
      asked: "now",
      said: "I look.",
      step: { tool: "board_read", file: null },
    });
  });

  it("drops a step that is over once it goes on writing", () => {
    const entries = [user("now"), tool({ status: "completed", kind: "read" }), agent("It is")];
    expect(nowOf(task(), entries)).toMatchObject({ step: null, said: "It is" });
  });

  it("names the file of a step", () => {
    const entries = [user("now"), tool({ kind: "read", locations: ["/w/orders/OrderService.cs"] })];
    expect(nowOf(task(), entries).step).toEqual({ kind: "read", tool: "", file: "OrderService.cs" });
  });

  it("says nothing of a turn that ended, and lists what waits", () => {
    const queue = [{ id: "q", prompt: { text: "next" } }] as AgentTask["queue"];
    const ended = nowOf(task({ queue }), [user("old", { doneMs: 5 }), agent("Done.")]);
    expect(ended).toMatchObject({ asked: null, said: "", step: null, waiting: ["next"] });
    expect(nowOf(task({ status: "failed", error: "gone" }), [user("now")])).toMatchObject({
      state: "failed",
      error: "gone",
      asked: null,
    });
  });
});
