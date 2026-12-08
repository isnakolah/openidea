import { beforeEach, describe, expect, it } from "vitest";
import type { AgentTask } from "@/bindings";
import { EMPTY_ORGANIZE, loadOrganize, parseOrganize, pruneOrganize, saveOrganize } from "./organize";

function task(id: string): AgentTask {
  return {
    id,
    title: id,
    status: "ready",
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
  };
}

beforeEach(() => localStorage.clear());

describe("task organize", () => {
  it("drops saved values of the wrong shape", () => {
    expect(
      parseOrganize({
        groups: [{ id: "g1", name: "Docs" }, { id: 2, name: "Bad" }, null],
        groupOf: { a: "g1", b: "gone", c: 1 },
        pinned: ["a", 3, null],
      }),
    ).toEqual({ groups: [{ id: "g1", name: "Docs" }], groupOf: { a: "g1" }, pinned: ["a"] });
  });

  it("keeps the saved state per project", () => {
    const organize = { groups: [{ id: "g1", name: "Docs" }], groupOf: { a: "g1" }, pinned: ["b"] };
    saveOrganize("/one", organize);
    expect(loadOrganize("/one")).toEqual(organize);
    expect(loadOrganize("/two")).toBe(EMPTY_ORGANIZE);
    expect(loadOrganize(null)).toBe(EMPTY_ORGANIZE);
  });

  it("forgets tasks that no longer exist, keeping empty groups", () => {
    const organize = { groups: [{ id: "g1", name: "Docs" }], groupOf: { a: "g1", gone: "g1" }, pinned: ["b", "gone"] };
    expect(pruneOrganize(organize, [task("a"), task("b")])).toEqual({
      groups: [{ id: "g1", name: "Docs" }],
      groupOf: { a: "g1" },
      pinned: ["b"],
    });
    const clean = { groups: [{ id: "g1", name: "Docs" }], groupOf: { a: "g1" }, pinned: [] };
    expect(pruneOrganize(clean, [task("a")])).toBe(clean);
  });

  it("parses and prunes saved manual section orders", () => {
    const parsed = parseOrganize({
      groups: [{ id: "g1", name: "Docs" }],
      groupOf: { a: "g1" },
      pinned: ["b"],
      order: {
        pinned: ["b", "b", 123],
        "ug:g1": ["a"],
        "ug:missing": ["a"],
        "g:ready": ["c", "d"],
        "g:unknown": ["c"],
        "g:running": [],
      },
    });
    expect(parsed).toEqual({
      groups: [{ id: "g1", name: "Docs" }],
      groupOf: { a: "g1" },
      pinned: ["b"],
      order: { pinned: ["b"], "ug:g1": ["a"], "g:ready": ["c", "d"] },
    });

    const pruned = pruneOrganize(parsed, [task("a"), task("b"), task("c")]);
    expect(pruned.order).toEqual({ pinned: ["b"], "ug:g1": ["a"], "g:ready": ["c"] });
    expect(pruneOrganize(pruned, [task("a"), task("b"), task("c")])).toBe(pruned);
    // When all ordered tasks are gone, `order` is omitted cleanly.
    expect(pruneOrganize(parsed, [task("x")])).toEqual({
      groups: [{ id: "g1", name: "Docs" }],
      groupOf: {},
      pinned: [],
    });
  });
});
