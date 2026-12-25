import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import { reposOrders } from "../sample/repos";
import { decision } from "../sample/table";
import { useFactory } from "../store";
import { QuestionRow } from "./QuestionRow";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useFactory.setState(useFactory.getInitialState(), true);
});

const options = [
  { id: "approve", label: "Approve", detail: null, recommended: true },
  { id: "refuse", label: "Not in payments", detail: null, recommended: false },
];
const names = () => screen.getAllByRole("button").map((b) => b.textContent);

it("only opens the page for the first work in a repository", async () => {
  useFactory.setState({ factory: reposOrders() });
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  const ask = decision("first-work-payments", "First work in payments. Let the team work there?", 0, {
    task: 58,
    kind: "firstWork",
    options,
  });
  render(<QuestionRow decision={ask} reading={false} />);
  expect(names()).toEqual(["Open"]);
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await waitFor(() => expect(run).toHaveBeenCalledWith("factory.task.open", { task: 58 }));
});

it("answers any other question where it stands", () => {
  useFactory.setState({ factory: reposOrders() });
  render(<QuestionRow decision={decision("d58", "Allow it?", 0, { task: 58, options })} reading={false} />);
  expect(names()).toEqual(["Approve", "Not in payments", "More"]);
});
