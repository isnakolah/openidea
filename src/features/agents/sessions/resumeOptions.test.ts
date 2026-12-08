import { describe, expect, it } from "vitest";
import type { ResumeOptions } from "@/bindings";
import { tx } from "@/platform/i18n";
import { mainCheckoutChange, resumeChoices } from "./resumeOptions";

const base: ResumeOptions = {
  branch: "agent/feature-flags",
  branchExists: false,
  unmerged: 0,
  target: "main",
  mainBranch: "main",
  mainDirty: 4,
  mainRoot: "/dev/app",
  oldFolder: "/dev/app.worktrees/0123abcd",
  oldFolderFree: true,
  newBranch: "agent/feature-flags-2",
};

describe("resume choices", () => {
  it("offer the main checkout first once the work is merged, and not its deleted branch", () => {
    const choices = resumeChoices(base, tx);
    expect(choices.map((c) => c.place)).toEqual(["mainCheckout", "newWorktree", "newBranch", "oldWorktree"]);
    expect(choices[0]).toMatchObject({ recommended: true, detail: expect.stringContaining("Shelves your 4") });
    expect(choices[3]!.unavailable).toMatch(/deleted after merging/);
  });

  it("offer its old worktree first while its branch has unmerged commits", () => {
    const kept = { ...base, branchExists: true, unmerged: 2, mainDirty: 0 };
    const choices = resumeChoices(kept, tx);
    expect(choices.map((c) => c.place)).toEqual(["oldWorktree", "newWorktree", "mainCheckout", "newBranch"]);
    expect(choices[0]).toMatchObject({ recommended: true, unavailable: null });
    expect(choices[0]!.detail).toContain("2 unmerged commits");
    expect(choices[2]!.detail).toBe("Checks out agent/feature-flags there.");
    expect(choices[3]!.detail).toContain("The 2 commits stay behind");
  });

  it("ask before switching or shelving the main checkout, and only then", () => {
    const clean = { ...base, mainDirty: 0 };
    const [main, worktree, branch] = resumeChoices(clean, tx);
    expect(mainCheckoutChange(clean, main!, tx)).toBeNull();
    expect(mainCheckoutChange(clean, worktree!, tx)).toBeNull();
    expect(mainCheckoutChange(clean, branch!, tx)).toContain("It starts agent/feature-flags-2 from main");

    const elsewhere = { ...base, mainBranch: "release" };
    const change = mainCheckoutChange(elsewhere, resumeChoices(elsewhere, tx)[0]!, tx);
    expect(change).toContain("It checks out main in your main checkout, which is on release.");
    expect(change).toContain("Your 4 changed files there are shelved first");
  });
});
