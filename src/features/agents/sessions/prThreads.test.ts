import { describe, expect, it } from "vitest";
import type { AdoThread } from "@/bindings";
import { summarizeThreads } from "./prThreads";

const thread = (id: number, patch: Partial<AdoThread> = {}): AdoThread => ({
  id,
  status: "active",
  anchor: null,
  comments: [],
  system: false,
  publishedAt: "",
  updatedAt: "",
  iterations: null,
  webUrl: `https://ado/pr/1?discussionId=${id}`,
  ...patch,
});

describe("PR thread counts", () => {
  it("count open threads people wrote and point at the first one on a file", () => {
    const info = summarizeThreads([
      thread(1),
      thread(2, {
        status: "fixed",
        anchor: { path: "a.cs", right: { line: 3, col: 1, endLine: 3, endCol: 1 }, left: null },
      }),
      thread(3, { system: true }),
      thread(4, {
        status: "pending",
        anchor: { path: "src/b.cs", right: null, left: { line: 9, col: 1, endLine: 9, endCol: 1 } },
      }),
    ]);
    expect(info).toEqual({
      open: 2,
      first: { id: 4, url: "https://ado/pr/1?discussionId=4", path: "src/b.cs", line: 9 },
    });
    expect(summarizeThreads([thread(5, { status: "closed" })])).toEqual({ open: 0, first: null });
  });
});
