import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { JiraIssue, TaskCard } from "@/platform/ipc";
import { TOOLTIP_DELAY, TooltipHost } from "@/ui/Tooltip";
import { factoryClient } from "../client";
import { card, tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { forgetTickets, rememberTicket } from "../task/jira";
import { TicketRef } from "./ui";

vi.mock("../client", () => {
  const client = { ticket: vi.fn() };
  return { factoryClient: () => client };
});

const mirror: NonNullable<TaskCard["mirror"]> = {
  kind: "assigned",
  key: "CRT-820",
  status: "To Do",
  category: "new",
  issueType: null,
  assignee: null,
  updated: null,
  pullRequests: [],
};

beforeEach(() => {
  vi.useFakeTimers();
  const cards = [
    card(52, { ticket: "CRT-733", title: "Refuse orders after closing" }),
    card(57, { mirror, title: "Guests can cancel an order" }),
  ];
  useFactory.setState({ factory: tableForTwo({ cards, setAside: [] }) });
});
afterEach(() => {
  expect(factoryClient().ticket).not.toHaveBeenCalled();
  vi.useRealTimers();
  forgetTickets();
  useFactory.setState({ factory: undefined });
});

const show = (link: ReactNode) =>
  render(
    <>
      <TooltipHost />
      {link}
    </>,
  );
const wait = () => act(() => void vi.advanceTimersByTime(TOOLTIP_DELAY));

function tabTo(link: HTMLElement) {
  const matches = link.matches.bind(link);
  // jsdom only guesses at `:focus-visible` outside of text fields.
  vi.spyOn(link, "matches").mockImplementation((selector) => selector === ":focus-visible" || matches(selector));
  fireEvent.keyDown(document.body, { key: "Tab" });
  act(() => link.focus());
  wait();
}

it.each([
  ["a task of the team", "CRT-733", "Refuse orders after closing"],
  ["a ticket that only stands on the board", "CRT-820", "Guests can cancel an order"],
])("says the title of %s on hover, on the keyboard's focus and to a screen reader", (_, key, title) => {
  show(<TicketRef name={key} />);
  const link = screen.getByRole("button", { name: key });
  expect(link).toHaveAttribute("aria-description", title);
  fireEvent.pointerOver(link);
  wait();
  expect(screen.getByRole("tooltip")).toHaveTextContent(title);
  fireEvent.pointerOut(link);
  expect(screen.queryByRole("tooltip")).toBeNull();
  tabTo(link);
  expect(screen.getByRole("tooltip")).toHaveTextContent(title);
});

it("has no title for a ticket nobody read, and gets it once one was read", () => {
  show(<TicketRef name="CRT-815" />);
  const link = screen.getByRole("button", { name: "CRT-815" });
  expect(link).not.toHaveAttribute("aria-description");
  tabTo(link);
  expect(screen.queryByRole("tooltip")).toBeNull();
  act(() => rememberTicket({ key: "CRT-815", summary: "Print the bill twice" } as JiraIssue));
  expect(link).toHaveAttribute("aria-description", "Print the bill twice");
});

it("describes a link with other words, unless they are the title", () => {
  show(
    <>
      <TicketRef name="CRT-733">the late orders</TicketRef>
      <TicketRef name="CRT-733">Refuse orders after closing</TicketRef>
    </>,
  );
  expect(screen.getByRole("button", { name: "the late orders" })).toHaveAttribute(
    "aria-description",
    "Refuse orders after closing",
  );
  expect(screen.getByRole("button", { name: "Refuse orders after closing" })).not.toHaveAttribute("aria-description");
});

it("stays plain text for a key of another project", () => {
  show(<TicketRef name="UTF-8" />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("UTF-8")).toBeInTheDocument();
});
