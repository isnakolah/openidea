import { render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { expect, it } from "vitest";
import type { TaskState } from "@/platform/ipc";
import { StatusChip, StatusGlyph } from "./StatusChip";

/** The chip that says `word`. */
const chip = (word: string) => screen.getByText(word).closest<HTMLElement>("[data-tooltip]")!;

it.each<[TaskState, string]>([
  ["planned", "Planned"],
  ["building", "Building"],
  ["testing", "Testing"],
  ["review", "In review"],
  ["done", "Done"],
])("shows %s by its glyph and word", (state, word) => {
  const { container } = render(<StatusChip state={state} />);
  expect(chip(word).dataset.tooltip).toBe("Status");
  expect(container.querySelector(`[data-state="${state}"]`)).toHaveAttribute("aria-hidden", "true");
});

it("says that it waits for the person, and where it stands in the tooltip", () => {
  const { container } = render(<StatusChip state="review" needsYou />);
  expect(chip("Needs you").dataset.tooltip).toBe("In review, waits for your answer");
  // The ring says where it stands, in amber.
  expect(container.querySelector("[data-state='review']")!.className).toMatch(/stands/);
});

it("is red where a check failed, unless it waits for the person", () => {
  const ring = (el: ReactElement) => render(el).container.querySelector("[data-state]")!.className;
  expect(ring(<StatusChip state="testing" failed />)).toMatch(/failed/);
  expect(ring(<StatusChip state="testing" failed needsYou />)).not.toMatch(/failed/);
});

it("needs nobody to tell it that a card in Needs you waits", () => {
  render(<StatusChip state="needsYou" />);
  expect(chip("Needs you").dataset.tooltip).toBe("Waits for your answer");
});

it("says that nobody goes on with it, but not while it waits for the person", () => {
  const { container, rerender } = render(<StatusChip state="building" stuck />);
  expect(chip("Stuck").dataset.tooltip).toBe("Nobody goes on with it");
  expect(container.querySelector("[data-state='building']")!.className).toMatch(/stands/);
  rerender(<StatusChip state="building" stuck needsYou />);
  expect(screen.queryByText("Stuck")).toBeNull();
  expect(chip("Needs you").dataset.tooltip).toBe("Building, waits for your answer");
});

it("has Jira's own word for a ticket alone, and is the same chip once the team has it", () => {
  const { container, rerender } = render(<StatusChip state="planned" jira="Selected for Work" />);
  const before = chip("Selected for Work");
  expect(container.querySelector("[data-state]")).toBeNull();
  rerender(<StatusChip state="planned" />);
  expect(chip("Planned")).toBe(before);
  expect(container.querySelector("[data-state='planned']")).toBeInTheDocument();
});

it("draws the glyph at the size asked for", () => {
  const { container } = render(<StatusGlyph state="testing" size={14} />);
  expect(container.firstChild).toHaveStyle({ width: "14px", height: "14px" });
});
