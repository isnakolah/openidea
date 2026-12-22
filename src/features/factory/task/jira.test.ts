import { expect, it } from "vitest";
import { nextStatus } from "./jira";

const status = (name: string) => ({ name, category: null });
const issue = (now: string, ...to: string[]) => ({
  status: status(now),
  transitions: to.map((name) => ({ id: name, name: `Go to ${name}`, to: status(name) })),
});

it("offers the status that goes with the pull request, when Jira offers the move", () => {
  const open = { state: "open" as const };
  expect(nextStatus(issue("In Progress", "Review", "To Do"), open, null)).toBe("Review");
  expect(nextStatus(issue("In Progress", "To Do"), open, null)).toBeNull();
  expect(nextStatus(issue("Review", "Testing"), { state: "merged" }, null)).toBe("Testing");
});

it("offers nothing without a pull request, or when the ticket is there already", () => {
  expect(nextStatus(issue("In Progress", "Review"), null, null)).toBeNull();
  expect(nextStatus(issue("In Progress", "Review"), { state: "abandoned" }, null)).toBeNull();
  expect(nextStatus(issue("review", "Review"), { state: "open" }, null)).toBeNull();
});

it("uses the names of the project's workflow", () => {
  const configured = { review: "Code Review" };
  expect(nextStatus(issue("In Progress", "Review", "Code review"), { state: "open" }, configured)).toBe("Code Review");
});
