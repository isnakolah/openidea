import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { CardUpdate } from "@/platform/ipc";
import { at } from "../sample/people";
import { ticketScenes } from "../sample/ticket";
import { setNow } from "../shared/format";
import { JiraText } from "./JiraText";

const { issue } = ticketScenes.Ticket!().tickets!["CRT-820"]!;
const ticket = { key: issue.key, title: issue.summary, kind: issue.type, url: issue.url };

beforeEach(() => setNow(at("15:07")));
afterEach(() => {
  cleanup();
  setNow(null);
});

it("says who reported it, how pressing it is and which sprint it is in", () => {
  render(<JiraText ticket={ticket} issue={issue} open />);
  expect(screen.getByRole("region", { name: "Jira ticket" })).toHaveTextContent(
    `Reported by ${issue.reporter!.displayName}, ${issue.priority!.toLowerCase()} priority, ${issue.sprint}`,
  );
});

it("says what changed in Jira since the person looked, and how long ago", () => {
  const update: CardUpdate = {
    source: "Jira",
    kind: "moved",
    who: "Ida Holm",
    text: "Moved from To Do to In Progress",
    atMs: at("15:01"),
  };
  const { rerender } = render(<JiraText ticket={ticket} issue={issue} update={update} />);
  expect(screen.getByRole("region", { name: "Jira ticket" })).toHaveTextContent(
    "Changed 6 min ago: Ida Holm: Moved from To Do to In Progress",
  );
  rerender(<JiraText ticket={ticket} issue={issue} update={null} />);
  expect(screen.getByRole("region", { name: "Jira ticket" })).not.toHaveTextContent("Changed");
});

it("keeps a description with code in it one text", () => {
  const description = "Refuse an order after `closesAt` of the restaurant.";
  render(<JiraText ticket={ticket} issue={{ ...issue, description, acceptance: [] }} open />);
  // Its parent is a column: each child of it stands on a line of its own.
  expect(screen.getByText("closesAt").parentElement!.textContent).toBe(
    "Refuse an order after closesAt of the restaurant.",
  );
  expect(screen.getByText("closesAt").parentElement!.id).toBe("");
});
