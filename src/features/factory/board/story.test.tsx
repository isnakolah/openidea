/** Approved designs on the board: the mark of a story, what its card says, and its sub-tasks. */
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { FactorySnapshot, TaskCard } from "@/platform/ipc";
import { orders } from "../sample/board";
import { at } from "../sample/people";
import { bigStoryOrders, pickedUpOrders, STORY, storyOrders } from "../sample/stories";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { Card } from "./Card";
import { whoHas } from "./model";

beforeEach(() => setNow(at("15:06")));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setNow(null);
  useFactory.setState(useFactory.getInitialState(), true);
});

const show = (factory: FactorySnapshot, id: number, over: Partial<TaskCard> = {}) => {
  useFactory.setState({ factory });
  const card = { ...factory.cards.find((c) => c.id === id)!, ...over };
  const open = vi.fn();
  render(<Card card={card} now={at("15:06")} who={whoHas(factory, card)} onOpen={open} onMenu={() => {}} />);
  const shown = document.querySelector<HTMLElement>(`[data-card="${id}"]`)!;
  return { shown, open, mark: within(shown).queryByRole("img", { name: "Story" }) };
};
const ring = (shown: HTMLElement, name: string) => within(shown).getByRole("img", { name });

it("marks a story, a ticket whose type is a story, and nothing else", () => {
  expect(show(storyOrders(), STORY).mark).toBeInTheDocument();
  cleanup();
  // ORD-820 is a story in Jira, ORD-806 a task.
  expect(show(orders(), 60).mark).toBeInTheDocument();
  cleanup();
  expect(show(orders(), 62).mark).toBeNull();
  cleanup();
  expect(show(orders(), 53).mark).toBeNull();
});

it("says in Planned when it starts, how big it is and how many designs look as drawn", () => {
  const { shown, open } = show(storyOrders(), STORY);
  expect(shown).toHaveTextContent("Starts when a Builder is free");
  expect(shown).toHaveTextContent("Medium");
  expect(ring(shown, "0 of 2 designs look as drawn")).toHaveTextContent("0/2");
  fireEvent.click(within(shown).getByRole("button", { name: "Pay and tip" }));
  expect(open).toHaveBeenCalledOnce();
});

it("names the design that is being built, with who has it", () => {
  const { shown } = show(pickedUpOrders(), STORY);
  expect(shown).toHaveTextContent("Building Tip at checkout");
  expect(ring(shown, "1 of 2 designs look as drawn")).toHaveTextContent("1/2");
  expect(shown.querySelector("[data-role=builder]")).toBeInTheDocument();
});

it("counts the sub-tasks of a big one", () => {
  const { shown, mark } = show(bigStoryOrders(), STORY);
  expect(mark).toBeInTheDocument();
  expect(ring(shown, "0 of 5 sub-tasks done")).toHaveTextContent("0/5");
  expect(shown).not.toHaveTextContent("Starts when a Builder is free");
});

it("shows on a sub-task its story, what it comes after and its own designs", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
  const { shown, open, mark } = show(bigStoryOrders(), STORY + 2);
  expect(mark).toBeNull();
  expect(shown).toHaveTextContent(`After #${STORY + 1}`);
  expect(ring(shown, "0 of 12 designs look as drawn")).toHaveTextContent("0/12");
  fireEvent.click(within(shown).getByRole("button", { name: "Sub-task of #54 New look for guests" }));
  expect(run).toHaveBeenCalledWith("factory.task.open", { task: STORY });
  expect(open).not.toHaveBeenCalled();
});

it("comes after nothing once the one before it is done", () => {
  const factory = bigStoryOrders();
  const cards = factory.cards.map((c) => (c.id === STORY + 1 ? { ...c, state: "done" as const } : c));
  expect(show({ ...factory, cards }, STORY + 2).shown).not.toHaveTextContent("After #");
});
