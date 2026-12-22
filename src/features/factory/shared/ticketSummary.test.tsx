import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { FactorySnapshot, TaskCard, Version } from "@/platform/ipc";
import { at } from "../sample/people";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { ticketSummary } from "./ticketSummary";
import { FactoryRow } from "./ui";

afterEach(() => {
  cleanup();
  useFactory.setState({ factory: null });
  vi.restoreAllMocks();
});

const base = tableForTwo();
const card = (id: number, state: TaskCard["state"]): TaskCard => ({ ...base.cards[0]!, id, state });
const version = (number: number, task: number | null, atMs: number, restores: number | null = null): Version => ({
  ...base.versions[0]!,
  number,
  task,
  atMs,
  restores,
});
const byPullRequest = (over: Partial<FactorySnapshot> = {}): FactorySnapshot => ({
  ...base,
  delegation: { ...base.delegation, landing: { type: "pullRequest", target: null } },
  host: { ...base.host, asOfMs: at("10:10") },
  ...over,
});

it("counts building and in-review cards and the tasks merged in the last seven days", () => {
  const factory = byPullRequest({
    cards: [card(1, "building"), card(2, "building"), card(3, "review"), card(4, "planned")],
    versions: [
      version(4, 7, at("09:00")),
      version(3, 7, at("08:00", -1)),
      version(2, 8, at("12:00", -6)),
      version(1, 9, at("12:00", -8)),
    ],
  });
  expect(ticketSummary(factory)).toEqual([
    { lane: "building", count: 2 },
    { lane: "review", count: 1 },
    { lane: "done", count: 2 },
  ]);
});

it("leaves out empty parts, restores and versions without a task", () => {
  const factory = byPullRequest({
    cards: [card(3, "review")],
    versions: [version(2, null, at("09:00")), version(3, 5, at("09:30"), 1)],
  });
  expect(ticketSummary(factory)).toEqual([{ lane: "review", count: 1 }]);
});

it("shows the ticket summary in place of the stages when work lands by pull request", () => {
  useFactory.setState({
    factory: byPullRequest({ cards: [card(1, "building"), card(3, "review")], versions: [] }),
  });
  render(<FactoryRow left={null} />);
  expect(screen.getByRole("button", { name: "1 building" })).toBeVisible();
  expect(screen.getByRole("button", { name: "1 in review" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /Show all stages/ })).toBeNull();
});

it("says nothing is in progress when every part is empty", () => {
  useFactory.setState({ factory: byPullRequest({ cards: [card(4, "planned")], versions: [] }) });
  render(<FactoryRow left={null} />);
  expect(screen.getByText("Nothing in progress")).toBeVisible();
});

it("keeps the stages when work is merged here", () => {
  useFactory.setState({ factory: base });
  render(<FactoryRow left={null} />);
  expect(screen.getByRole("button", { name: /Show all stages/ })).toBeVisible();
  expect(screen.queryByText(/in review|building/)).toBeNull();
});

it("opens the board at the column a part counts", async () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  useFactory.setState({ factory: byPullRequest({ cards: [card(3, "review")], versions: [] }) });
  render(
    <>
      <FactoryRow left={null} />
      <section data-lane="review">
        <div data-card="3">
          <button type="button">CRT-722</button>
        </div>
      </section>
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "1 in review" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "CRT-722" })).toHaveFocus());
  expect(run).toHaveBeenCalledWith("factory.board.open");
});
