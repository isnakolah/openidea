import { describe, expect, it } from "vitest";
import type { AgentEntry } from "@/bindings";
import { summarizeWork } from "../timeline";
import { conversationRows, liveStepOf, rowEntries, sameRow, streamedRow } from "./conversationRows";

const user = (text: string): AgentEntry => ({
  type: "user",
  text,
  attachments: [],
  steered: false,
  sentMs: 1000,
  doneMs: 5000,
});
const agent = (text: string): AgentEntry => ({ type: "agent", text });
const tool = (id: string, kind = "read", added = 0): Extract<AgentEntry, { type: "tool" }> => ({
  type: "tool",
  id,
  title: id,
  kind,
  status: "completed",
  locations: [],
  output: null,
  diffs: added ? [{ path: `/${id}.ts`, added, removed: 0 }] : [],
});

describe("conversationRows", () => {
  it("interleaves older file lists with the replies describing each command", () => {
    const turnDiffs = ["Dockerfile.dev", "Dockerfile.prod", "compose.yml"].map((path) => ({
      path,
      added: 1,
      removed: 1,
    }));
    const entries = [
      { ...user("simplify"), turnDiffs },
      tool("cat compose.yml Dockerfile.dev Dockerfile.prod", "execute"),
      tool("update compose.yml && cat Dockerfile.prod", "execute"),
      agent("Updated compose.yml. Next Dockerfile.dev."),
      tool("cat > Dockerfile.dev", "execute"),
      agent("Updated Dockerfile.dev."),
      tool("sed Dockerfile.dev > Dockerfile.prod", "execute"),
      agent("Updated Dockerfile.prod."),
    ];
    expect(conversationRows(entries, 0).map((row) => row.previews?.map((diff) => diff.path))).toEqual([
      undefined,
      ["compose.yml"],
      undefined,
      ["Dockerfile.dev"],
      undefined,
      ["Dockerfile.prod"],
      undefined,
    ]);
  });

  it("keeps each file after its original command as a grouped run grows", () => {
    const diff = { path: "song.txt", added: 2, removed: 0, afterToolId: "write" };
    const later = { ...diff, path: "notes.txt", afterToolId: "later" };
    const prompt = { ...user("save"), turnDiffs: [later, diff] };
    const entries = [
      prompt,
      tool("start"),
      tool("write", "execute"),
      tool("read"),
      tool("later", "execute"),
      agent("done"),
    ];
    const rows = conversationRows(entries, 0);
    expect(rows.map((row) => row.index)).toEqual([0, 1, 3, 5]);
    expect(rows[1]?.previews).toEqual([diff]);
    expect(rows[2]?.previews).toEqual([later]);
    expect(conversationRows(entries, 2, false)[0]?.previews).toEqual([diff]);
    expect(conversationRows([...entries, user("next"), tool("write")], 0).at(-1)?.previews).toBeUndefined();
  });

  it("keeps edit previews visible between grouped tool runs", () => {
    const edit = tool("e", "edit", 1);
    edit.diffs[0]!.preview = { patch: "@@ -0,0 +1 @@\n+first\n", numbered: true, truncated: false };
    const rows = conversationRows([tool("a"), tool("b"), edit, tool("c"), tool("d")], 0);
    expect(rows.map((r) => r.kind)).toEqual(["process", "entry", "process"]);
  });

  it("groups consecutive reasoning, exploration, edits and commands into one run", () => {
    const entries: AgentEntry[] = [
      user("a"),
      { type: "thought", text: "inspect" },
      tool("r1", "read"),
      tool("s1", "search"),
      tool("e1", "edit", 3),
      tool("cmd1", "execute"),
      tool("cmd2", "execute"),
      agent("done"),
    ];
    const rows = conversationRows(entries, 0);
    expect(rows.map((row) => row.kind)).toEqual(["entry", "process", "entry"]);
    expect(rows[1]!.kind === "process" ? rows[1]!.entries.length : 0).toBe(6);
    const work = summarizeWork(rowEntries(rows[1]!));
    expect([work.edited, work.run, work.read, work.search]).toEqual([1, 2, 1, 1]);
  });

  it("groups plan updates together with adjacent reasoning and tool calls", () => {
    const entries: AgentEntry[] = [
      user("a"),
      tool("r1", "read"),
      { type: "plan", items: [{ content: "Inspect", status: "in_progress" }] },
      tool("cmd1", "execute"),
      agent("done"),
    ];
    const rows = conversationRows(entries, 0);
    expect(rows.map((row) => row.kind)).toEqual(["entry", "process", "entry"]);
    expect(rows[1]!.kind === "process" ? rows[1]!.entries.map((e) => e.entry.type) : []).toEqual([
      "tool",
      "plan",
      "tool",
    ]);
  });

  it("keeps direct composer shell commands separate from grouped runs", () => {
    const entries: AgentEntry[] = [
      user("a"),
      tool("r1", "read"),
      tool("shell-1", "execute"),
      tool("cmd1", "execute"),
      tool("cmd2", "execute"),
      agent("done"),
    ];
    const rows = conversationRows(entries, 0);
    expect(rows.map((row) => row.kind)).toEqual(["entry", "entry", "entry", "process", "entry"]);
    expect(rows[3]!.kind === "process" ? rows[3]!.entries.map((e) => e.index) : []).toEqual([3, 4]);
  });

  it("drops settled allowed and pending plain permissions without splitting grouped tool runs", () => {
    const options = [
      { id: "once", name: "Allow Once", kind: "allow_once" },
      { id: "no", name: "Decline", kind: "reject_once" },
    ];
    const entries: AgentEntry[] = [
      user("a"),
      tool("cmd1", "execute"),
      { type: "permission", id: 1, title: "rg foo src/", options, chosen: "Allow Once" },
      tool("r1", "read"),
      { type: "permission", id: 2, title: "cargo test", options, chosen: "Allow Once (whitelisted)" },
      tool("cmd2", "execute"),
      { type: "permission", id: 3, title: "rm -rf /tmp/x", options, chosen: "Decline" },
      tool("r2", "read"),
      { type: "permission", id: 4, title: "rg bar src/", options, chosen: null },
      tool("r3", "read"),
      agent("done"),
    ];
    const rows = conversationRows(entries, 0);
    expect(rows.map((row) => row.kind)).toEqual(["entry", "process", "entry", "process", "entry"]);
    expect(rows[1]!.kind === "process" ? rows[1]!.entries.map((e) => e.index) : []).toEqual([1, 3, 5]);
    expect(rows[2]!.kind === "entry" ? rows[2]!.index : -1).toBe(6);
    expect(rows[3]!.kind === "process" ? rows[3]!.entries.map((e) => e.index) : []).toEqual([7, 9]);
  });

  it("keeps an agent notice on its own row, out of process runs", () => {
    const notice: AgentEntry = {
      type: "notice",
      title: "Memory injected",
      description: "3 memories",
      severity: "info",
    };
    const rows = conversationRows([user("a"), { type: "thought", text: "hm" }, notice, tool("r1")], 0);
    expect(rows.map((row) => row.kind)).toEqual(["entry", "entry", "entry", "entry"]);
    expect(rows[2]!.kind === "entry" && rows[2]!.entry).toBe(notice);
  });
});

describe("summarizeWork excludes notices", () => {
  it("counts no notice as work", () => {
    const s = summarizeWork([
      { type: "thought", text: "hm" },
      { type: "notice", title: "Memory injected", description: "", severity: "info" },
      tool("r1", "read"),
    ]);
    expect([s.thoughts, s.read, s.run, s.other]).toEqual([1, 1, 0, 0]);
  });
});

it("refreshes simultaneous appends in a folded run and a reply without replacing other rows", () => {
  const entries = [user("ask"), tool("a"), tool("b"), agent("initial")];
  const rows = conversationRows(entries, 0);
  entries[1] = { ...tool("a"), output: "first" };
  entries[2] = { ...tool("b"), output: "second" };
  entries[3] = agent("initial reply");
  const updated = rows.map((row) => streamedRow(row, entries));
  expect(updated[0]).toBe(rows[0]);
  expect(updated).toEqual(conversationRows(entries, 0));
  expect(streamedRow(updated[1]!, entries)).toBe(updated[1]);
});

describe("sameRow", () => {
  const entries = [user("a"), tool("t1", "edit"), tool("t2", "execute"), agent("done"), user("b"), agent("streaming")];

  it("sees the rows of the same conversation as the same, whichever copy it was built from", () => {
    const again = conversationRows(entries, 0);
    expect(again.map((row) => row.kind)).toEqual(["entry", "process", "entry", "entry", "entry"]);
    conversationRows(entries, 0).forEach((row, i) => expect(sameRow(row, again[i]!)).toBe(true));
  });

  it("leaves the rows a streamed chunk did not touch the same and the grown one different", () => {
    const before = conversationRows(entries, 0);
    const after = conversationRows([...entries.slice(0, -1), agent("streaming on")], 0);
    expect(after.map((row, i) => sameRow(before[i]!, row))).toEqual([true, true, true, true, false]);
  });

  it("tells a run whose entry changed from one whose entries did not", () => {
    const [, run] = conversationRows(entries, 0);
    const [, edited] = conversationRows(
      [entries[0]!, tool("t1", "edit"), tool("t2", "edit", 7), ...entries.slice(3)],
      0,
    );
    expect(sameRow(run!, edited!)).toBe(false);
  });

  it("tells a run that gained a call from the run before", () => {
    const run = conversationRows([user("a"), tool("t1", "read"), tool("t2", "read")], 0)[1]!;
    const longer = conversationRows([user("a"), tool("t1", "read"), tool("t2", "read"), tool("t3", "read")], 0)[1]!;
    expect(run.kind).toBe("process");
    expect(sameRow(run, longer)).toBe(false);
  });

  it("tells rows of different places apart even when they hold the same entry", () => {
    const shared = agent("same");
    expect(sameRow(conversationRows([shared], 0)[0]!, conversationRows([user("x"), shared], 1)[0]!)).toBe(false);
  });
});

describe("rowEntries", () => {
  it("lists the entries a process row paints, in order", () => {
    const entries = [user("a"), tool("t1"), tool("t2"), agent("done")];
    const [, run] = conversationRows(entries, 0);
    expect(rowEntries(run!)).toEqual([entries[1], entries[2]]);
  });
});

describe("liveStepOf", () => {
  const running = (id: string, kind = "edit"): AgentEntry => ({ ...tool(id, kind), status: "running" }) as AgentEntry;
  const thought: AgentEntry = { type: "thought", text: "hmm" };
  const last = (entries: AgentEntry[]) => conversationRows(entries, 0).at(-1);

  it("is the call still running at the end of a busy turn, the latest when several run", () => {
    const entries = [user("a"), running("first"), tool("r1"), running("second", "execute")];
    expect(liveStepOf(last(entries), entries.length - 1, true)).toBe(entries[3]);
  });

  it("is the reasoning a run ends with when no call runs", () => {
    const entries = [user("a"), tool("r1"), thought];
    expect(liveStepOf(last(entries), entries.length - 1, true)).toBe(thought);
  });

  it("is nothing between steps, once the turn ends, or when the run is not the end", () => {
    const between = [user("a"), tool("r1"), tool("r2")];
    expect(liveStepOf(last(between), between.length - 1, true)).toBeNull();
    const live = [user("a"), tool("r1"), running("e1")];
    expect(liveStepOf(last(live), live.length - 1, false)).toBeNull();
    const rows = conversationRows([...live, agent("note")], 0);
    expect(liveStepOf(rows[1], live.length, true)).toBeNull();
    // A lone call has its own row, which shows that it runs.
    const lone = [user("a"), running("e1")];
    expect(liveStepOf(last(lone), 1, true)).toBeNull();
  });
});

describe("workflow tool calls", () => {
  const workflowTool = (id: string, status: "completed" | "failed" = "completed"): AgentEntry => ({
    ...(tool(id, "other") as Extract<AgentEntry, { type: "tool" }>),
    status,
    surface: "workflow",
  });
  const card: AgentEntry = {
    type: "card",
    card: {
      id: "c1",
      kind: "plan",
      stage: null,
      title: "Plan",
      state: "active",
      data: { steps: [] },
      actions: [],
      updatedMs: 1,
    },
  };

  it("leave the call out and show the card it posted, unless the call failed", () => {
    const entries: AgentEntry[] = [user("a"), workflowTool("w1"), card, workflowTool("w2", "failed"), agent("ok")];
    const rows = conversationRows(entries, 0);
    expect(rows.map((r) => (r.kind === "entry" ? r.entry.type : "process"))).toEqual(["user", "card", "tool", "agent"]);
    expect(rows.map((r) => r.index)).toEqual([0, 2, 3, 4]);
    expect(conversationRows(entries, 0, false).map((r) => r.index)).toEqual([0, 2, 3, 4]);
  });
});
