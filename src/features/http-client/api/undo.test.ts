import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { beforeEdits, showEdits, undoEdits } from "./undo";

const disk = vi.hoisted(() => new Map<string, string>());
const shown = vi.hoisted(() => ({ diffs: [] as unknown[], notes: [] as unknown[] }));
vi.mock("./files", () => ({
  readText: async (p: string) => disk.get(p) ?? null,
  writeText: async (p: string, t: string) => void disk.set(p, t),
  removeFile: async (p: string) => void disk.delete(p),
}));
vi.mock("@/features/vcs/diffInput", () => ({
  openDiff: async (d: unknown) => void shown.diffs.push(d),
  withChain: (items: unknown[]) => ({ chain: items }),
}));
vi.mock("@/workbench/contributions", () => ({
  notifications: () => ({ notify: (n: unknown) => void shown.notes.push(n) }),
}));

const edit = (oldText: string | null, newText: string | null, path = "/p/a.cs") => ({ path, oldText, newText });

beforeEach(() => {
  shown.diffs = [];
  shown.notes = [];
});
afterEach(() => disk.clear());

describe("the text before edits", () => {
  it("takes them back from the last to the first", () => {
    expect(beforeEdits("one 3 three", [edit("2", "two"), edit("two", "3")])).toBe("one 2 three");
    expect(beforeEdits("a b", [edit("", " b")])).toBe("a");
  });
  it("doesn't guess", () => {
    expect(beforeEdits("changed by hand", [edit("2", "two")])).toBeNull();
    expect(beforeEdits("x x", [edit("y", "x")])).toBeNull();
    expect(beforeEdits("a", [edit("gone", "")])).toBeNull();
    expect(beforeEdits("a", [edit("too long to keep", null)])).toBeNull();
  });
  it("knows a file that was created", () => {
    expect(beforeEdits("new", [edit(null, "new")])).toBeUndefined();
    expect(beforeEdits("newer", [edit(null, "new"), edit("new", "newer")])).toBeUndefined();
  });
});

describe("undoing what the chat changed", () => {
  it("puts every file back and removes the created ones", async () => {
    disk.set("/p/a.cs", "new body").set("/p/b.cs", "made");
    expect(await undoEdits([edit("old", "new"), edit(null, "made", "/p/b.cs")])).toBe(true);
    expect([...disk]).toEqual([["/p/a.cs", "old body"]]);
  });
  it("touches nothing when one of them changed since", async () => {
    disk.set("/p/a.cs", "new body").set("/p/b.cs", "edited by hand");
    expect(await undoEdits([edit("old", "new"), edit("x", "made", "/p/b.cs")])).toBe(false);
    expect(disk.get("/p/a.cs")).toBe("new body");
    expect(shown.notes).toHaveLength(1);
  });
  it("shows one file alone and several one after the other", async () => {
    disk.set("/p/a.cs", "new").set("/p/b.cs", "made");
    await showEdits([edit("old", "new")]);
    expect(shown.diffs).toMatchObject([{ path: "/p/a.cs", left: { text: "old" }, right: { type: "worktree" } }]);
    await showEdits([edit("old", "new"), edit(null, "made", "/p/b.cs")]);
    expect(shown.diffs[1]).toMatchObject({ chain: [{ left: { text: "old" } }, { left: { text: "" } }] });
  });
});
