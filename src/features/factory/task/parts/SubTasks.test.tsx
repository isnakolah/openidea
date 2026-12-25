import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { FactorySnapshot, TaskCard } from "@/platform/ipc";
import { CANCEL, CANCEL_UNTIL, cancelParent, EVENT, splitOrders, splitTasks, TAKE_OFF } from "../../sample/repos";
import { useFactory } from "../../store";
import { SubTasks } from "./SubTasks";
import type { InParts } from "./types";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useFactory.setState(useFactory.getInitialState(), true);
});

const show = (factory: FactorySnapshot = splitOrders(), task = CANCEL) => {
  useFactory.setState({ factory });
  return render(<SubTasks detail={splitTasks()[task]!} />);
};
const row = (id: number) => document.querySelector<HTMLElement>(`[data-part="${id}"]`)!;
const withCard = (id: number, over: Partial<TaskCard> & InParts): FactorySnapshot => {
  const factory = splitOrders();
  return { ...factory, cards: factory.cards.map((c) => (c.id === id ? { ...c, ...over } : c)) };
};

it("lists each with where it is and how it stands", () => {
  show();
  const list = screen.getByRole("region", { name: "Sub-tasks" });
  expect(list).toHaveTextContent("0 of 3 done, one repository each");
  expect(within(list).getAllByRole("button")).toEqual([row(EVENT), row(CANCEL_UNTIL), row(TAKE_OFF)]);
  expect(row(EVENT)).toHaveTextContent("CRT-831");
  expect(row(EVENT)).toHaveTextContent("Building");
  expect(row(EVENT)).toHaveTextContent("shared-contracts");
  expect(row(CANCEL_UNTIL)).toHaveTextContent("waits for CRT-831");
  expect(row(CANCEL_UNTIL)).toHaveTextContent("orders");
});

it("opens the page of one", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
  show();
  fireEvent.click(row(TAKE_OFF));
  expect(run).toHaveBeenCalledWith("factory.task.open", { task: TAKE_OFF });
});

it("names one that Jira gave no key by its number, and says why on it", () => {
  const line = "No sub-task in Jira: the project has none.";
  show(withCard(EVENT, { ticket: null, external: null, line }));
  expect(row(EVENT)).toHaveTextContent("#61");
  expect(row(EVENT)).toHaveAttribute("data-tooltip", line);
  expect(row(CANCEL_UNTIL)).toHaveTextContent("waits for #61");
});

it("counts what the board knows, not what the page was read with", () => {
  const factory = withCard(EVENT, { state: "done" });
  const cards = factory.cards.map((c) =>
    c.id === CANCEL ? cancelParent({ parts: { total: 3, done: 1, building: 1 } }) : c,
  );
  show({ ...factory, cards });
  expect(screen.getByText("1 of 3 done, one repository each")).toBeInTheDocument();
  expect(row(CANCEL_UNTIL)).not.toHaveTextContent("waits");
});

it("keeps one that was set aside, last", () => {
  const factory = splitOrders();
  const [event] = factory.cards.filter((c) => c.id === EVENT);
  show({ ...factory, cards: factory.cards.filter((c) => c.id !== EVENT), setAside: [event!] });
  expect(screen.getAllByRole("button").at(-1)).toBe(row(EVENT));
  expect(row(EVENT)).toHaveTextContent("set aside");
});

it("shows nothing for a task without sub-tasks", () => {
  const { container } = show(splitOrders(), EVENT);
  expect(container).toBeEmptyDOMElement();
});
