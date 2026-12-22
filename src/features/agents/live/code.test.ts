import { afterEach, expect, it, vi } from "vitest";
import type { AgentEntry } from "@/bindings";

const mocks = vi.hoisted(() => ({ text: null as string | null }));
vi.mock("@/bindings", async (original) => {
  const actual = await original<typeof import("@/bindings")>();
  return {
    ...actual,
    commands: {
      ...actual.commands,
      fsReadText: async () =>
        mocks.text === null ? { status: "error", error: { message: "gone" } } : { status: "ok", data: mocks.text },
      agentBaseText: async () => ({ status: "ok", data: null }),
    },
  };
});
import type { ToolEntry } from "../follow/model";
import { clearSnapshots, keepSnapshot } from "../follow/snapshots";
import { stepsOf, type Step } from "../follow/steps";
import { changedLines, codePage } from "./code";
import { replacement } from "./lines";
import { tileRows } from "./tileRows";

const PATH = "/w/a.ts";
const edit = (oldText: string, newText: string, over: Partial<ToolEntry> = {}): ToolEntry => ({
  type: "tool",
  id: `${oldText}>${newText}`,
  title: "Edit a.ts",
  kind: "edit",
  status: "completed",
  locations: [PATH],
  output: null,
  diffs: [{ path: PATH, added: 1, removed: 1, oldText, newText }],
  ...over,
});
const stepOf = (...calls: ToolEntry[]): Step =>
  stepsOf([{ type: "user", text: "go", attachments: [] } as AgentEntry, ...calls])[0]!;

afterEach(clearSnapshots);

it("lights the lines written, and keeps those taken away where they stood", () => {
  expect(changedLines("a\nb\nc\n", "a\nB\nc\nd\n")).toEqual({
    added: [
      { from: 1, to: 1 },
      { from: 3, to: 3 },
    ],
    removed: [{ at: 1, from: 1, lines: ["b"] }],
  });
  expect(changedLines("a\nb\nc", "a\nc")).toEqual({ added: [], removed: [{ at: 1, from: 1, lines: ["b"] }] });
  expect(changedLines("a\nb", "a")).toMatchObject({ added: [], removed: [{ at: 1, from: 1 }] });
  expect(changedLines(null, "a\nb\n")).toEqual({ added: [{ from: 0, to: 1 }], removed: [] });
});

it("shows the file now with what the step changed, whatever its line ends", () => {
  const page = codePage("t", stepOf(edit("two", "2\n2b")), "one\r\n2\n2b\r\nthree\r\n");
  expect(page).toMatchObject({
    text: "one\n2\n2b\nthree\n",
    added: [{ from: 1, to: 2 }],
    removed: [{ at: 1, from: 1, lines: ["two"] }],
    last: { from: 1, to: 2 },
    state: "now",
  });
});

it("opens at the last edit of a step with several", () => {
  const page = codePage("t", stepOf(edit("a", "A"), edit("d", "D")), "A\nb\nc\nD\n");
  expect(page).toMatchObject({
    added: [
      { from: 0, to: 0 },
      { from: 3, to: 3 },
    ],
    last: { from: 3, to: 3 },
  });
});

it("shows a deleted file as it was", () => {
  const step = stepOf(edit("x\ny\n", "", { kind: "delete" }));
  const page = codePage("t", step, null)!;
  expect(page).toMatchObject({ text: "x\ny", state: "deleted", added: [] });
  expect(tileRows(page).rows.map((r) => r.kind)).toEqual(["removed", "removed"]);
  expect(codePage("t", stepOf(edit("", "", { kind: "delete", diffs: [] })), null)).toBeNull();
});

it("shows a file that moved on as the step left it, or only its lines when nobody kept it", async () => {
  const step = stepOf(edit("b", "B"));
  expect(codePage("t", step, "all new\n")).toMatchObject({ text: "B", state: "part" });
  mocks.text = "a\nB\n";
  await keepSnapshot("t", step);
  expect(codePage("t", step, "all new\n")).toMatchObject({
    text: "a\nB\n",
    state: "then",
    added: [{ from: 1, to: 1 }],
    removed: [{ at: 1, from: 1, lines: ["b"] }],
  });
  // Another session's step of the same id is not this one.
  expect(codePage("other", step, "all new\n")).toMatchObject({ state: "part" });
});

it("shows a file being written as it is, and one being created as it will be", () => {
  const running = edit("b", "B", { status: "running", focus: { path: PATH, line: 1 } });
  expect(codePage("t", stepOf(running), "a\nb\n")).toMatchObject({
    text: "a\nb\n",
    added: [],
    last: { from: 1, to: 1 },
    state: "now",
  });
  const created = stepOf(edit("", "new\n", { status: "running" }));
  expect(codePage("t", created, null)).toMatchObject({ text: "new\n", state: "unsaved" });
});

it("gives a tile the change with a little above it, removed lines among them", () => {
  const before = Array.from({ length: 60 }, (_, i) => `line ${i}`).join("\n");
  const page = codePage("t", stepOf(edit("line 30", "changed")), before.replace("line 30", "changed"))!;
  const { rows, shown, from } = tileRows(page);
  expect(rows.slice(0, 5).map((r) => [r.kind, r.line + 1, r.text])).toEqual([
    ["same", 29, "line 28"],
    ["same", 30, "line 29"],
    ["removed", 31, "line 30"],
    ["added", 31, "changed"],
    ["same", 32, "line 31"],
  ]);
  const added = rows[3]!;
  expect(shown.slice(added.at - from).startsWith("changed")).toBe(true);
});

it("replaces only what differs, so the reader's place stays", () => {
  expect(replacement("abcabc", "abcXabc")).toEqual({ from: 3, to: 3, insert: "X" });
  expect(replacement("aaa", "aa")).toEqual({ from: 2, to: 3, insert: "" });
  expect(replacement("same", "same")).toBeNull();
});
