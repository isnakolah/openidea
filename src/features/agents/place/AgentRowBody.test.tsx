import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { AgentRow } from "@/workbench/contributions";
import { AgentRowBody } from "./AgentRowBody";

const row = (patch: Partial<AgentRow>): AgentRow => ({
  key: "task:7",
  group: "now",
  mark: "working",
  title: "#7 Menu page",
  ...patch,
});
const mark = (container: HTMLElement) => container.querySelector<HTMLElement>("[data-status]");

it("draws where a task is in front of its word", () => {
  const { container } = render(
    <AgentRowBody row={row({ end: "Testing", state: { kind: "testing", word: "Testing" } })} />,
  );
  expect(mark(container)!.dataset.status).toBe("testing");
  expect(screen.getAllByText("Testing")).toHaveLength(1);
  // The row has a tooltip of its own.
  expect(container.querySelector("[data-tooltip]")).toBeNull();
});

it("names the mark where the row says something else at its end", () => {
  render(
    <AgentRowBody row={row({ mark: "waiting", end: "Waiting", state: { kind: "progress", word: "Building" } })} />,
  );
  const drawn = screen.getByRole("img", { name: "Building" });
  expect(drawn.dataset).toMatchObject({ status: "progress", tooltip: "Building" });
  expect(screen.getByText("Waiting")).toBeInTheDocument();
});

it("tells that a check failed, beside the word of the state", () => {
  const state = { kind: "failed", word: "Testing", about: "Testing, a check failed" } as const;
  const { container } = render(<AgentRowBody row={row({ end: "Testing", state })} />);
  expect(mark(container)!.dataset).toMatchObject({ status: "failed", tooltip: "Testing, a check failed" });
});

it("draws needs you and waiting as every other place does, never as stuck or planned", () => {
  const { rerender } = render(<AgentRowBody row={row({ mark: "asks", note: "asks you" })} />);
  const drawn = (name: string) => mark(screen.getByRole("img", { name }))!.dataset.status;
  expect(drawn("Needs you")).toBe("needsYou");
  rerender(<AgentRowBody row={row({ mark: "waiting" })} />);
  expect(drawn("Waiting")).toBe("waiting");
});

it("leaves a session, which is no task, with its own mark alone", () => {
  const { container } = render(<AgentRowBody row={row({ end: "5 min" })} />);
  expect(mark(container)).toBeNull();
  expect(screen.getByRole("img", { name: "Working" })).toBeInTheDocument();
  expect(screen.getByText("5 min")).toBeInTheDocument();
});
