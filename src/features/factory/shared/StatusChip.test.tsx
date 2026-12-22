import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { TaskState } from "@/platform/ipc";
import { StatusChip, StatusGlyph } from "./StatusChip";

it.each<[TaskState, string]>([
  ["planned", "Planned"],
  ["building", "Building"],
  ["testing", "Testing"],
  ["review", "In review"],
  ["done", "Done"],
])("shows %s by its glyph and word", (state, word) => {
  const { container } = render(<StatusChip state={state} />);
  expect(screen.getByText(word).dataset.tooltip).toBe("Status");
  expect(container.querySelector(`[data-state="${state}"]`)).toHaveAttribute("aria-hidden", "true");
});

it("says that it waits for the person, and where it stands in the tooltip", () => {
  const { container } = render(<StatusChip state="review" needsYou />);
  expect(screen.getByText("Needs you").dataset.tooltip).toBe("In review, waits for your answer");
  expect(container.querySelector("[data-state]")).toBeNull();
});

it("needs nobody to tell it that a card in Needs you waits", () => {
  render(<StatusChip state="needsYou" />);
  expect(screen.getByText("Needs you").dataset.tooltip).toBe("Waits for your answer");
});

it("draws the glyph at the size asked for", () => {
  const { container } = render(<StatusGlyph state="testing" size={14} />);
  expect(container.firstChild).toHaveStyle({ width: "14px", height: "14px" });
});
