import { describe, expect, it } from "vitest";
import { codeKind, splitQuestion, textParts } from "./questionText";

describe("splitQuestion", () => {
  it("takes the first line as the title and the rest as context", () => {
    expect(splitQuestion("Where should the commit land?\n\nIt's committed on `agent/x`.")).toEqual({
      title: "Where should the commit land?",
      context: "It's committed on `agent/x`.",
    });
  });

  it("splits a paragraph after its first question mark", () => {
    expect(splitQuestion("Where should it land? The branch isn't merged yet.")).toEqual({
      title: "Where should it land?",
      context: "The branch isn't merged yet.",
    });
  });

  it("keeps a lone question as the title", () => {
    expect(splitQuestion("Remove the worktree afterwards?")).toEqual({
      title: "Remove the worktree afterwards?",
      context: "",
    });
  });
});

describe("textParts", () => {
  it("draws branches blue and commits and paths grey", () => {
    expect(textParts("Committed as `2458f0a` on `agent/cache` in `~/dev/app-wt`.")).toEqual([
      { text: "Committed as " },
      { text: "2458f0a", code: "ref" },
      { text: " on " },
      { text: "agent/cache", code: "branch" },
      { text: " in " },
      { text: "~/dev/app-wt", code: "ref" },
      { text: "." },
    ]);
  });

  it("leaves an unmatched backtick as text", () => {
    expect(textParts("a ` b")).toEqual([{ text: "a ` b" }]);
  });

  it("tells files from branches", () => {
    expect(codeKind("src/Todos/TodoCache.cs")).toBe("ref");
    expect(codeKind("PasswordHasher.cs:40")).toBe("ref");
    expect(codeKind("restructure/monorepo")).toBe("branch");
    expect(codeKind("main")).toBe("branch");
  });
});
