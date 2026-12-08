import { describe, expect, it } from "vitest";
import type { AgentMergePreview } from "@/bindings";
import { tx } from "@/platform/i18n";
import { checkChips, defaultMode, intoDetail, keptMode, resolvePrompt } from "./mergeBackModel";

const preview = (over: Partial<AgentMergePreview> = {}): AgentMergePreview => ({
  branch: "agent/harden-login",
  target: "main",
  targets: ["main", "restructure/monorepo"],
  mainRoot: "/Users/me/dev/app",
  mainBranch: "main",
  mainDirty: 0,
  commits: [{ shortId: "a41c9e2", summary: "Lock accounts" }],
  conflicts: [],
  canFastForward: true,
  uncommitted: 0,
  squashMessage: "Lock accounts",
  mergeMessage: "Merge branch 'agent/harden-login' into main\n\nHarden login",
  ...over,
});

describe("Merge Back model", () => {
  it("fast-forwards when it can and squashes when the target moved on", () => {
    expect(defaultMode(preview())).toBe("fastForward");
    expect(defaultMode(preview({ canFastForward: false }))).toBe("squash");
    expect(keptMode("merge", preview())).toBe("merge");
    expect(keptMode("fastForward", preview({ canFastForward: false }))).toBe("squash");
  });

  it("says the main checkout's files stay when it is on the target, and are stashed when it switches", () => {
    const stay = checkChips(preview({ mainDirty: 4 }), false, tx).map((c) => [c.tone, c.text]);
    expect(stay).toEqual([
      ["good", "No conflicts"],
      ["good", "Your 4 changed files there stay"],
      ["good", "Chat kept"],
    ]);
    const switching = checkChips(preview({ mainDirty: 1, mainBranch: "feature" }), false, tx);
    expect(switching[1]).toMatchObject({ tone: "warn", text: "Your 1 changed file there is stashed first" });
  });

  it("names conflicting files and leaves conflicts out for the same branch", () => {
    const chips = checkChips(preview({ conflicts: ["b.txt", "c.txt"] }), false, tx);
    expect(chips[0]).toEqual({ tone: "bad", text: "2 files conflict", title: "b.txt\nc.txt" });
    expect(checkChips(preview({ conflicts: null }), false, tx)[0]!.tone).toBe("neutral");
    expect(checkChips(preview({ conflicts: ["b.txt"] }), true, tx).map((c) => c.text)).toEqual(["Chat kept"]);
  });

  it("says where the merge happens", () => {
    expect(intoDetail(preview(), false, "~/dev/app", tx)).toBe("Checked out in your main worktree, ~/dev/app");
    expect(intoDetail(preview({ mainBranch: "feature" }), false, "~/dev/app", tx)).toBe(
      "Your main worktree is on feature; it switches to this branch",
    );
    expect(intoDetail(preview(), true, "~/dev/app", tx)).toBe("Replaces main in your main worktree, ~/dev/app");
  });

  it("asks the agent to merge the target into its branch and resolve the listed files", () => {
    expect(resolvePrompt("agent/x", "main", ["b.txt"])).toBe(
      "Merge `main` into your branch `agent/x` and resolve the conflicts in `b.txt`. Keep both sides' intent, run the tests, and commit the merge.",
    );
  });
});
