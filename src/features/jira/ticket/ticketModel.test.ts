import { describe, expect, it } from "vitest";
import {
  addCriterion,
  changedBlocks,
  foldDiff,
  lineDiff,
  splitTicket,
  statusLane,
  ticketBody,
  ticketInput,
  ticketKeyOfInput,
  ticketKeyOfPath,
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

describe("addCriterion", () => {
  it("numbers it after the last criterion, before the next section", () => {
    const text = "# Round\n\n## Acceptance criteria\n\n1. One\n2. Two\n   still two\n\n## Notes\n\nx\n";
    expect(addCriterion(text, " Three ")).toBe(
      "# Round\n\n## Acceptance criteria\n\n1. One\n2. Two\n   still two\n3. Three\n\n## Notes\n\nx\n",
    );
  });

  it("keeps bullets, starts a list under an empty heading, and adds the section when missing", () => {
    expect(addCriterion("## Acceptance criteria\n- a\n", "b")).toBe("## Acceptance criteria\n- a\n- b\n");
    expect(addCriterion("## Acceptance criteria\n", "b")).toBe("## Acceptance criteria\n\n1. b\n");
    expect(addCriterion("# T\n\nWhy.\n", "b")).toBe("# T\n\nWhy.\n\n## Acceptance criteria\n\n1. b\n");
    expect(addCriterion("# T\n", "  ")).toBe("# T\n");
  });

  it("finds the ticket of a ticket file's path", () => {
    expect(ticketKeyOfPath("/data/jira/tickets/CRT-719.md")).toBe("CRT-719");
    expect(ticketKeyOfPath("/repo/README.md")).toBeNull();
  });
});
