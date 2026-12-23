import { render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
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
  expect(screen.getByText("Needs you").dataset.tooltip).toBe("Waits for your answer");
});

it("draws the glyph at the size asked for", () => {
  const { container } = render(<StatusGlyph state="testing" size={14} />);
  expect(container.firstChild).toHaveStyle({ width: "14px", height: "14px" });
});
