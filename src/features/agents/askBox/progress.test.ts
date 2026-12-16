import { beforeEach, describe, expect, it } from "vitest";
import type { AgentEntry, AgentTask } from "@/bindings";
import type { EnqueueProgress } from "@/workbench/contributions";
import { useAgents } from "../store";
import { followMessage } from "./progress";

const task = (status: AgentTask["status"], queue: string[] = []) =>
  ({ id: "t", title: "Todo endpoints", status, queue: queue.map((text) => ({ id: text, prompt: { text } })) }) as never;
const user = (text: string, more = {}) => ({ type: "user", text, attachments: [], ...more }) as AgentEntry;
const says = (text: string) => ({ type: "agent", text }) as AgentEntry;
const edit = (oldText: string, newText: string, status = "completed") =>
  ({
    type: "tool",
    kind: "edit",
    status,
    diffs: [{ path: "/p/a.cs", added: 1, removed: 1, oldText, newText }],
  }) as never;

const show = (t: AgentTask | null, entries: AgentEntry[]) =>
  useAgents.setState({ tasks: new Map(t ? [["t", t]] : []), entries: new Map([["t", entries]]) });

describe("following a message to its answer", () => {
  let seen: EnqueueProgress[];
  const follow = async (text: string) => (await followMessage("t", text, (p) => seen.push(p)))("t");
  beforeEach(() => void (seen = []));

  it("tells its place in the queue, that it is worked on, and the answer with its edits", async () => {
    show(task("running", ["Other"]), [user("Earlier")]);
    await follow("Fix it");
    expect(seen).toEqual([]);
    show(task("running", ["Other", "Fix it"]), [user("Earlier")]);
    expect(seen.at(-1)).toMatchObject({ state: "queued", ahead: 1, chat: "Todo endpoints", taskId: "t" });
    show(task("running", ["Fix it"]), [user("Earlier")]);
    expect(seen.at(-1)).toMatchObject({ state: "queued", ahead: 0 });
    const turn = [user("Earlier"), says("No."), user("Fix it"), edit("a", "b"), edit("x", "y", "failed")];
    show(task("running"), turn);
    expect(seen.at(-1)).toMatchObject({ state: "working" });
    show(task("ready"), [...turn, says("Looking."), says("Done. ")]);
    expect(seen.at(-1)).toMatchObject({
      state: "done",
      reply: "Done.",
      edits: [{ path: "/p/a.cs", oldText: "a", newText: "b" }],
    });
    expect(seen.map((p) => p.state)).toEqual(["queued", "queued", "working", "done"]);
    // It isn't followed any more.
    show(task("running"), [user("Fix it"), user("Next")]);
    expect(seen).toHaveLength(4);
  });
  it("isn't done because the chat was idle when it was sent", async () => {
    show(task("ready"), []);
    await follow("Fix it");
    show(task("ready"), [user("Fix it")]);
    expect(seen.at(-1)).toMatchObject({ state: "working" });
    show(task("running"), [user("Fix it")]);
    show(task("ready"), [user("Fix it"), says("Done.")]);
    expect(seen.at(-1)).toMatchObject({ state: "done", reply: "Done." });
  });
  it("doesn't take the answer to the same words asked before", async () => {
    const before = [user("Fix it", { doneMs: 1 }), says("Old answer.")];
    show(task("ready"), before);
    await follow("Fix it");
    expect(seen).toEqual([]);
    show(task("running"), [...before, user("Fix it")]);
    expect(seen.at(-1)).toMatchObject({ state: "working" });
    show(task("running", []), [...before, user("Fix it"), says("New."), user("More")]);
    expect(seen.at(-1)).toMatchObject({ state: "done", reply: "New." });
  });
  it("has no name for a chat still called after the message", async () => {
    const started = (title: string) => ({ ...(task("running") as object), title }) as never;
    show(started("Fix it and…"), [user("Fix it and run it")]);
    useAgents.setState({ entries: new Map([["t", []]]) });
    await follow("Fix it and run it");
    show(started("Fix it and…"), [user("Fix it and run it")]);
    expect(seen.at(-1)).toMatchObject({ state: "working", chat: "" });
    show(started("Titles"), [user("Fix it and run it")]);
    expect(seen.at(-1)).toMatchObject({ chat: "Titles" });
  });
  it("says when it was taken out of the queue, or the chat is gone", async () => {
    show(task("running", ["Fix it"]), []);
    await follow("Fix it");
    show(task("ready"), []);
    expect(seen.map((p) => p.state)).toEqual(["queued", "gone"]);
    seen = [];
    show(task("running", ["Again"]), []);
    await follow("Again");
    show(null, []);
    expect(seen.at(-1)).toMatchObject({ state: "gone" });
  });
});
