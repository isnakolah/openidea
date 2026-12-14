// @vitest-environment node
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  aiOverview,
  formatDogfoodNotes,
  noteLine,
  pullUrlOf,
  readInstallRecord,
  tidyOverview,
  withOverview,
  writeInstallRecord,
} from "./dogfoodNotes.ts";

const PULL = "https://github.com/l0ng-ai/openidea/pull";

describe("dogfood What's New notes", () => {
  it("turns a conventional subject into a list item, linking upstream pull requests", () => {
    expect(noteLine("feat(agents): choose a thinking effort for swarm members (#9420)", PULL)).toEqual({
      type: "feat",
      line: `- **Agents:** Choose a thinking effort for swarm members ([#9420](${PULL}/9420))`,
    });
    expect(noteLine("fix: spacing tokens in the PR draft styles", null)).toEqual({
      type: "fix",
      line: "- Spacing tokens in the PR draft styles",
    });
    expect(noteLine("Merge branch 'x' into dogfood", null)).toBeNull();
  });

  it("lists our changes before upstream's, by kind, and counts the rest", () => {
    const notes = formatDogfoodNotes(
      [
        { sha: "1", subject: "fix(vcs): diff colours", upstream: false },
        { sha: "2", subject: "feat(workflow): tracking pages", upstream: false },
        { sha: "3", subject: "perf(index): stat folders on several threads (#9396)", upstream: true },
        { sha: "4", subject: "feat(git): remember SSH key passphrases (#9400)", upstream: true },
        { sha: "5", subject: "test(e2e): wait for the port field (#9931)", upstream: true },
      ],
      { since: "0b4ccf6", pullUrl: PULL },
    );
    expect(notes).toBe(
      [
        "Changes since the dogfood build of `0b4ccf6`.",
        "",
        "## Our changes",
        "",
        "### New",
        "",
        "- **Workflow:** Tracking pages",
        "",
        "### Fixes",
        "",
        "- **Vcs:** Diff colours",
        "",
        "## From upstream",
        "",
        "### New",
        "",
        `- **Git:** Remember SSH key passphrases ([#9400](${PULL}/9400))`,
        "",
        "### Faster",
        "",
        `- **Index:** Stat folders on several threads ([#9396](${PULL}/9396))`,
        "",
        "_And 1 other commit: tests, docs and upkeep._",
        "",
      ].join("\n"),
    );
    expect(formatDogfoodNotes([], { since: "0b4ccf6", pullUrl: null })).toBe("");
  });

  it("lists the merges into the fork under our changes, with their own messages", () => {
    expect(
      formatDogfoodNotes([], {
        since: "0b4ccf6",
        pullUrl: null,
        merges: ["Merge upstream/main into dogfood: 416 commits"],
      }),
    ).toBe(
      [
        "Changes since the dogfood build of `0b4ccf6`.",
        "",
        "## Our changes",
        "",
        "### Merged",
        "",
        "- Merge upstream/main into dogfood: 416 commits",
        "",
      ].join("\n"),
    );
  });

  it("links pull requests only for a GitHub upstream", () => {
    expect(pullUrlOf("https://github.com/l0ng-ai/openidea.git")).toBe(PULL);
    expect(pullUrlOf("git@github.com:l0ng-ai/openidea.git")).toBe(PULL);
    expect(pullUrlOf("https://cnb.cool/l0ng-ai/openidea.git")).toBeNull();
    expect(pullUrlOf(null)).toBeNull();
  });

  it("records the installed commit and reads it back", () => {
    const dir = mkdtempSync(join(tmpdir(), "dogfood-notes-"));
    try {
      const path = join(dir, "nested", "dogfood-install.json");
      expect(readInstallRecord(path)).toBeNull();
      writeInstallRecord(path, "414d9e7", new Date("2026-12-14T08:00:00Z"));
      expect(readInstallRecord(path)).toEqual({ commit: "414d9e7", installedAt: "2026-12-14T08:00:00.000Z" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("leads the notes with the overview, under the page's own heading", () => {
    const notes = "Changes since the dogfood build of `0b4ccf6`.\n\n## From upstream\n\n- A\n";
    expect(
      withOverview(notes, "## Overview\n\nThis build is about agents.\n\n## Agents\n\n- **Steer** - talk mid-turn"),
    ).toBe(
      [
        "Changes since the dogfood build of `0b4ccf6`.",
        "",
        "## Overview",
        "",
        "This build is about agents.",
        "",
        "### Agents",
        "",
        "- **Steer** - talk mid-turn",
        "",
        "---",
        "",
        "## From upstream",
        "",
        "- A",
        "",
      ].join("\n"),
    );
    expect(withOverview(notes, null)).toBe(notes);
    expect(tidyOverview("# Title\ntext")).toBe("### Title\ntext");
  });

  it("asks the claude command for the overview with the changes on its input", () => {
    const dir = mkdtempSync(join(tmpdir(), "dogfood-claude-"));
    try {
      const fake = join(dir, "claude");
      writeFileSync(fake, '#!/bin/sh\necho "Lead: $(cat | head -1)"\n');
      chmodSync(fake, 0o755);
      expect(aiOverview("- feat: one\n", { DOGFOOD_NOTES_CLAUDE: fake })).toBe("Lead: - feat: one");
      expect(aiOverview("- feat: one\n", { DOGFOOD_NOTES_CLAUDE: fake, DOGFOOD_NOTES_AI: "0" })).toBeNull();
      expect(aiOverview("- feat: one\n", { DOGFOOD_NOTES_CLAUDE: join(dir, "missing") })).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
