import { readdirSync, readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { TaskState } from "@/platform/ipc";
import { JiraStatus, StatusChip, TaskStatus } from "./TaskStatus";

const mark = (word: string) =>
  screen.getByText(word).closest<HTMLElement>("[data-status]")!;
const chip = (word: string) =>
  screen.getByText(word).closest<HTMLElement>("[data-chip]")!;

it.each<[TaskState, string, string]>([
  ["planned", "Planned", "todo"],
  ["building", "Building", "progress"],
  ["testing", "Testing", "testing"],
  ["review", "In review", "review"],
  ["needsYou", "Needs you", "needsYou"],
  ["done", "Done", "done"],
])(
  "draws %s with its word and mark, and as a mark alone",
  (state, word, kind) => {
    const { unmount } = render(<TaskStatus state={state} />);
    expect(mark(word).dataset).toMatchObject({ status: kind, tooltip: word });
    unmount();
    render(<TaskStatus state={state} iconOnly />);
    expect(screen.getByRole("img", { name: word }).dataset.status).toBe(kind);
  },
);

it("says where a task is whose check failed", () => {
  render(<TaskStatus state="testing" failed />);
  expect(mark("Testing").dataset).toMatchObject({
    status: "failed",
    tooltip: "Testing, a check failed",
  });
});

it("says that a status is Jira's", () => {
  const { rerender } = render(
    <JiraStatus status={{ name: "To Do", category: "new" }} />,
  );
  expect(mark("To Do").dataset).toMatchObject({
    status: "todo",
    tooltip: "To Do in Jira",
  });
  rerender(<JiraStatus status={{ name: "To Do" }} iconOnly />);
  expect(
    screen.getByRole("img", { name: "To Do in Jira" }),
  ).toBeInTheDocument();
});

describe("the header", () => {
  it("says that it waits for the person, and where it stands in the tooltip", () => {
    render(<StatusChip state="review" needsYou failed stuck />);
    expect(chip("Needs you").dataset.tooltip).toBe(
      "In review, waits for your answer",
    );
    expect(mark("Needs you").dataset.status).toBe("needsYou");
  });

  it("needs nobody to tell it that a card in Needs you waits", () => {
    render(<StatusChip state="needsYou" />);
    expect(chip("Needs you").dataset.tooltip).toBe("Waits for your answer");
  });

  it("says that nobody goes on with it, before that a check failed", () => {
    const { rerender } = render(<StatusChip state="building" stuck failed />);
    expect(chip("Stuck").dataset.tooltip).toBe("Nobody goes on with it");
    rerender(<StatusChip state="building" failed />);
    expect(mark("Building").dataset.status).toBe("failed");
  });

  it("has Jira's own word for a ticket alone, and is the same once the team has it", () => {
    const { rerender } = render(
      <StatusChip jira={{ name: "Selected for Work", category: "new" }} />,
    );
    const before = chip("Selected for Work");
    expect(before.dataset.tooltip).toBe("Selected for Work in Jira");
    rerender(<StatusChip state="planned" />);
    expect(chip("Planned")).toBe(before);
  });

  it("does not guess a status that Jira did not tell yet", () => {
    render(<StatusChip jira={null} />);
    expect(mark("Jira").dataset.status).toBe("neutral");
  });
});

/** Where the word of a state is part of a text or names a column, whose head has the mark. */
const WORDS_ALONE = [
  "board/Board.tsx",
  "board/standupView.ts",
  "place/rows.ts",
  "setup/plan/PlanBoard.tsx",
  "shared/TaskStatus.tsx",
  "shared/ui.tsx",
  "task/historyLines.ts",
  // Beside its mark, where other words than those of a state stand too.
  "task/parts/SubTasks.tsx",
];

it("is how the factory draws a state everywhere", () => {
  const root = "src/features/factory/";
  const files = readdirSync(root, { recursive: true, encoding: "utf8" })
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.|^sample\//.test(f));
  const found = files.flatMap((file) => {
    const text = readFileSync(root + file, "utf8");
    const own = [
      ...(WORDS_ALONE.includes(file) ? [] : text.matchAll(/\bstateWord\(/g)),
      // A status of Jira's as bare text between two tags.
      ...text.matchAll(
        />\s*\{(?:mirror|issue|ticket|status|card)\b[\w.?!]*\.(?:status|name)\}\s*</g,
      ),
      ...text.matchAll(
        />\s*\{tx\("(?:Planned|Building|Testing|In review)"\)\}\s*</g,
      ),
    ];
    return own.map(
      (m) =>
        `${file}:${text.slice(0, m.index).split("\n").length} ${m[0].trim()}`,
    );
  });
  expect(found).toEqual([]);
});
