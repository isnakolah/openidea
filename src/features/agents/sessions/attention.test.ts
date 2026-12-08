import { describe, expect, it } from "vitest";
import type { AgentEntry, AgentTask } from "@/bindings";
import { attention, attentionOf, awaitingMap, awaitingOf } from "./attention";

function task(id: string, status: AgentTask["status"] = "ready", extra: Partial<AgentTask> = {}): AgentTask {
  return {
    id,
    title: id,
    status,
    isolation: "local",
    provider: "claude",
    model: null,
    cwd: "/p",
    branch: null,
    base: null,
    baseCommit: null,
    error: null,
    createdMs: 0,
    updatedMs: 0,
    config: [],
    commands: [],
    usage: null,
    queue: [],
    ...extra,
  };
}

const question = { type: "question", id: "q1", title: "Which?", questions: [], chosen: null } as unknown as AgentEntry;

describe("sessions that want a look", () => {
  it("needs the user for a question, a permission, an asked entry, or an interrupted turn", () => {
    const none = new Set<string>();
    expect(attentionOf(task("a", "needsInput"), undefined, none)).toBe("needs");
    expect(attentionOf(task("b"), [question], none)).toBe("needs");
    expect(attentionOf(task("c", "ready", { interrupted: { reason: "windowClose", atMs: 1 } }), undefined, none)).toBe(
      "needs",
    );
    expect(attentionOf(task("d"), undefined, none)).toBeNull();
  });

  it("counts a finished unread session, but not one still running or archived", () => {
    const unread = new Set(["a", "b", "c"]);
    expect(attentionOf(task("a"), undefined, unread)).toBe("finished");
    expect(attentionOf(task("b", "running"), undefined, unread)).toBeNull();
    expect(attentionOf(task("c", "archived"), undefined, unread)).toBeNull();
  });

  it("leaves out the session the window is in, so the count and the dots agree", () => {
    const tasks = [task("here", "needsInput"), task("asks", "needsInput"), task("done"), task("quiet")];
    const set = attention(tasks, new Map(), new Set(["done", "here"]), "here");
    expect(set.needs.map((t) => t.id)).toEqual(["asks"]);
    expect(set.finished.map((t) => t.id)).toEqual(["done"]);
    expect([...set.ids]).toEqual(["asks", "done"]);
  });

  it("needs the user for a commit or a push the session prepared, counted with the dots", () => {
    const awaiting = { awaitingCommit: new Set(["c"]), awaitingPush: new Set(["p"]) };
    const none = new Set<string>();
    expect(attentionOf(task("c"), undefined, none, awaiting)).toBe("needs");
    expect(attentionOf(task("p", "running"), undefined, none, awaiting)).toBe("needs");
    expect(attentionOf(task("c", "archived"), undefined, none, awaiting)).toBeNull();
    expect(attentionOf(task("q"), undefined, none, awaiting)).toBeNull();
    const set = attention([task("here"), task("c"), task("p"), task("q")], new Map(), none, "here", {
      ...awaiting,
      awaitingCommit: new Set(["c", "here"]),
    });
    expect(set.needs.map((t) => t.id)).toEqual(["c", "p"]);
    expect([...set.ids]).toEqual(["c", "p"]);
  });

  it("says whether a session waits on a commit or a push", () => {
    const sets = { awaitingCommit: new Set(["a"]), awaitingPush: new Set(["a", "b"]) };
    expect(awaitingOf("a", sets)).toBe("commit");
    expect(awaitingOf("b", sets)).toBe("push");
    expect(awaitingOf("c", sets)).toBeNull();
    expect(awaitingOf("a", undefined)).toBeNull();
    expect([...awaitingMap(sets)]).toEqual([
      ["a", "commit"],
      ["b", "push"],
    ]);
  });
});
