import { describe, expect, it } from "vitest";
import type { AdoThread, AdoThreadStatus } from "@/platform/ipc";
import { fixedFileThreads, openFileThreads } from "./branchPr";

const thread = (id: number, status: AdoThreadStatus, path: string | null, line = 1, system = false): AdoThread => ({
  id,
  status,
  anchor: path ? { path, right: { line, col: 0, endLine: line, endCol: 0 }, left: null } : null,
  comments: [],
  system,
  publishedAt: "",
  updatedAt: "",
  iterations: null,
  webUrl: "",
});

describe("threads of the PR status card", () => {
  const threads = [
    thread(1, "fixed", "b.cs", 9),
    thread(2, "active", "a.cs", 4),
    thread(3, "fixed", "a.cs", 162),
    thread(4, "fixed", "a.cs", 148),
    thread(5, "fixed", null),
    thread(6, "fixed", "a.cs", 1, true),
    thread(7, "closed", "a.cs", 2),
  ];

  it("lists the fixed threads people wrote on files, in file and line order", () => {
    expect(fixedFileThreads(threads).map((t) => t.id)).toEqual([4, 3, 1]);
  });

  it("keeps the open ones apart", () => {
    expect(openFileThreads(threads).map((t) => t.id)).toEqual([2]);
  });
});
