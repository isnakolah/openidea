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

it("marks only what a thing is now", () => {
  const box = said({
    text: "Jira To Do → In Progress",
    change: { what: "Jira", from: "To Do", to: "In Progress", mark: { state: "building" } },
  });
  expect(box).toHaveTextContent("Jira To Do → In Progress");
  expect(box.querySelectorAll("[data-state]")).toHaveLength(1);
  expect(box.querySelector("[data-state='building']")!.nextSibling).toHaveTextContent("In Progress");
});
