import { describe, expect, it } from "vitest";
import {
  changedBlocks,
  foldDiff,
  lineDiff,
  splitTicket,
  statusLane,
  ticketBody,
  ticketInput,
  ticketKeyOfInput,
} from "./ticketModel";

describe("ticket tab model", () => {
  it("keys its input by the issue key", () => {
    const input = ticketInput("crt-719");
    expect(input).toMatchObject({ kind: "jira.ticket", key: "jira.ticket:CRT-719" });
    expect(ticketKeyOfInput(input)).toBe("CRT-719");
    expect(ticketKeyOfInput({ kind: "jira.ticket", key: "x", data: { key: "../x" } })).toBeNull();
  });

  it("splits the title, the body and the side column's sections", () => {
    const parts = splitTicket(
      [
        "# Store rounds",
        "",
        "## What and why",
        "Text",
        "## Open questions",
        "- Rename?",
        "### Detail",
        "more",
        "## Acceptance criteria",
        "1. One",
        "## Out of scope",
        "UI changes.",
        "```",
        "## not a heading",
        "```",
      ].join("\n"),
    );
    expect(parts.title).toBe("Store rounds");
    expect(parts.main).toBe("## What and why\nText\n## Acceptance criteria\n1. One");
    expect(parts.questions).toBe("- Rename?\n### Detail\nmore");
    expect(parts.outOfScope).toBe("UI changes.\n```\n## not a heading\n```");
  });

  it("takes the title off the description sent to Jira", () => {
    expect(ticketBody("# Title\n\nBody\n")).toEqual({ title: "Title", body: "Body" });
    expect(ticketBody("Body only")).toEqual({ title: null, body: "Body only" });
  });

  it("lays the status lane out in workflow order with the current status", () => {
    expect(statusLane("Review", { start: "In Progress", review: "Review", merged: "Testing" })).toEqual([
      { name: "To Do", current: false },
      { name: "In Progress", current: false },
      { name: "Review", current: true },
      { name: "Testing", current: false },
      { name: "Done", current: false },
    ]);
    expect(statusLane("Blocked", null).map((s) => s.name)).toEqual([
      "To Do",
      "Blocked",
      "In Progress",
      "Review",
      "Testing",
      "Done",
    ]);
  });

  it("finds the blocks that are not in Jira's copy", () => {
    expect(changedBlocks(["A", "B  text", "C"], ["A", "B text", "C2", "C"])).toEqual([2]);
    expect(changedBlocks(["A"], ["A", "A"])).toEqual([1]);
  });

  it("diffs lines and folds long unchanged runs", () => {
    const diff = lineDiff("a\nb\nc\nd\ne\nf\ng", "a\nb\nc\nD\ne\nf\ng");
    expect(diff.filter((l) => l.kind !== "same")).toEqual([
      { kind: "removed", text: "d" },
      { kind: "added", text: "D" },
    ]);
    const folded = foldDiff(diff, 1);
    expect(folded[0]).toEqual({ kind: "fold", count: 2 });
    expect(folded.at(-1)).toEqual({ kind: "fold", count: 2 });
  });
});
