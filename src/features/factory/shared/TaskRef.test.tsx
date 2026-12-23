import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TOOLTIP_DELAY, TooltipHost } from "@/ui/Tooltip";
import { card, tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { TaskRef } from "./ui";

beforeEach(() => {
  vi.useFakeTimers();
  const late = card(52, { ticket: "CRT-733", title: "Refuse orders after closing" });
  useFactory.setState({ factory: tableForTwo({ cards: [late], setAside: [] }) });
});
afterEach(() => {
  vi.useRealTimers();
  useFactory.setState({ factory: undefined });
});

/** Reaches the link with Tab, and waits for its tooltip. */
function tabTo(link: HTMLElement) {
  const matches = link.matches.bind(link);
  // jsdom only guesses at `:focus-visible` outside of text fields.
  vi.spyOn(link, "matches").mockImplementation((selector) => selector === ":focus-visible" || matches(selector));
  fireEvent.keyDown(document.body, { key: "Tab" });
  act(() => link.focus());
  act(() => void vi.advanceTimersByTime(TOOLTIP_DELAY));
}

it("says the task's title to the keyboard and to a screen reader, beside its name", () => {
  render(
    <>
      <TooltipHost />
      <TaskRef id={52} />
    </>,
  );
  const link = screen.getByRole("button", { name: "CRT-733" });
  expect(link).toHaveAttribute("aria-description", "Refuse orders after closing");
  tabTo(link);
  expect(screen.getByRole("tooltip")).toHaveTextContent("Refuse orders after closing");
  act(() => link.blur());
  expect(screen.queryByRole("tooltip")).toBeNull();
});

it("does not say a title twice that stands in the link", () => {
  render(
    <>
      <TooltipHost />
      <TaskRef id={52} title="Refuse orders after closing" />
    </>,
  );
  const link = screen.getByRole("button", { name: "CRT-733 Refuse orders after closing" });
  expect(link).not.toHaveAttribute("aria-description");
  tabTo(link);
  expect(screen.queryByRole("tooltip")).toBeNull();
});

it("describes nothing for a task that is not known", () => {
  render(<TaskRef id={99} />);
  expect(screen.getByRole("button", { name: "#99" })).not.toHaveAttribute("aria-description");
});
