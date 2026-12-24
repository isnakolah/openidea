import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { HistoryWords } from "./HistoryWords";

const said = (line: Parameters<typeof HistoryWords>[0]["line"]) => render(<HistoryWords line={line} />).container;

it("reads nothing in a name that looks like an address", () => {
  const box = said({ text: "Assigned to **ida.holm@example.test**" });
  expect(box).toHaveTextContent("Assigned to ida.holm@example.test");
  expect(box.querySelector("b")).toHaveTextContent("ida.holm@example.test");
  expect(box.querySelector("button")).toBeNull();
});

it("marks both states, and only the new one in its colour", () => {
  const box = said({
    text: "Jira To Do → In Progress",
    change: { what: "Jira", from: "To Do", to: "In Progress", was: "todo", mark: "progress" },
  });
  expect(box).toHaveTextContent("Jira To Do → In Progress");
  const [was, now] = box.querySelectorAll<HTMLElement>("[data-status]");
  expect([was!.dataset.status, was!.textContent]).toEqual(["todo", "To Do"]);
  expect(was!.className).toMatch(/past/);
  expect([now!.dataset.status, now!.textContent]).toEqual(["progress", "In Progress"]);
  expect(now!.className).not.toMatch(/past/);
});
