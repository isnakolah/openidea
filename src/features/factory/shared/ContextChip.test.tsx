import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ContextChip, halves } from "./ContextChip";

const LONG = "Refuse orders that are placed after the shop has closed for the day";

it("loses the middle of a long title, never its end", () => {
  expect(halves("Refuse orders")).toEqual(["Refuse orders", ""]);
  const [start, end] = halves(LONG);
  expect(start + end).toBe(LONG);
  expect(end).toBe("ed for the day");
});

it("says everything when it is pointed at or has the keyboard, and is left out by its button", () => {
  const drop = vi.fn();
  render(<ContextChip name="CRT-733" title={LONG} aria-label="About" dropLabel="Remove" onDrop={drop} />);
  expect(screen.getByRole("group", { name: "About" })).toHaveTextContent(`CRT-733 ${LONG}`);
  const button = screen.getByRole("button", { name: "Remove" });
  expect(button).toHaveAttribute("data-tooltip", `CRT-733 ${LONG}\nRemove`);
  expect(button).toHaveAttribute("data-tooltip-focus");
  fireEvent.click(button);
  expect(drop).toHaveBeenCalledOnce();
});
