import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import { setScene } from "../sample/scene";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { Board, BoardEditor } from "./Board";
import { setView } from "./view";

const factory = tableForTwo();
const lane = (name: string) => screen.getByRole("region", { name });
const card = (id: number) => document.querySelector<HTMLElement>(`[data-card="${id}"] > button`)!;
const order = () =>
  [...lane("Planned").querySelectorAll<HTMLElement>("[data-card]")].map((c) => Number(c.dataset.card));

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  setScene({ factory });
  useFactory.setState({ factory, selected: null });
  setView(factory.projectId, {
    filter: { text: "", sizes: [], priorities: [], people: [], attention: false },
    searching: false,
    selected: null,
    allDone: false,
  });
});
afterEach(() => {
  cleanup();
  setScene(null);
  vi.restoreAllMocks();
});

it("walks the cards with the arrows and opens one with a press", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  render(<Board factory={factory} />);
  card(50).focus();
  fireEvent.keyDown(card(50), { key: "ArrowLeft" });
  expect(document.activeElement).toBe(card(42));
  fireEvent.keyDown(card(42), { key: "ArrowDown" });
  expect(document.activeElement).toBe(card(45));
  expect(useFactory.getState().selected).toBe(45);
  fireEvent.click(card(45));
  expect(run).toHaveBeenCalledWith("factory.task.open", { task: 45 });
});

it("is one stop for Tab", () => {
  render(<Board factory={factory} />);
  expect(document.querySelectorAll('[data-card] > button[tabindex="0"]')).toHaveLength(1);
  expect(card(50).tabIndex).toBe(0);
});

it("shows Work as it was left: filter, selection and scrolling", () => {
  const first = render(<BoardEditor />);
  act(() =>
    setView(factory.projectId, {
      filter: { text: "", sizes: ["small"], priorities: [], people: [], attention: false },
    }),
  );
  act(() => card(46).focus());
  const list = lane("Planned").querySelector<HTMLElement>("[data-slot]")!.parentElement!;
  list.scrollTop = 30;
  fireEvent.scroll(list);
  first.unmount();

  render(<BoardEditor />);
  expect(order()).toEqual([53]);
  expect(card(46).parentElement!.className).toContain("selected");
  expect(lane("Planned").querySelector<HTMLElement>("[data-slot]")!.parentElement!.scrollTop).toBe(30);
});

it("orders Planned from the keyboard and says where the card stands", async () => {
  render(<BoardEditor />);
  card(53).focus();
  await act(async () => void fireEvent.keyDown(card(53), { key: "ArrowUp", altKey: true }));
  expect(order()).toEqual([47, 53, 52]);
  expect(screen.getByText("#53 is number 2 of 3 in Planned")).toBeTruthy();
});

it("keeps the focus on a card that moves to another column", () => {
  render(<BoardEditor />);
  card(47).focus();
  const cards = factory.cards.map((c) => (c.id === 47 ? { ...c, state: "building" as const, order: 9 } : c));
  act(() => useFactory.setState({ factory: { ...factory, cards } }));
  expect(within(lane("Building")).getByText("Email confirmation")).toBeTruthy();
  expect(document.activeElement).toBe(card(47));
});

it("lets nothing change while the computer is out of reach", () => {
  render(<Board factory={{ ...factory, host: { ...factory.host, connected: false } }} />);
  expect(screen.queryByRole("button", { name: "New Task" })).toBeNull();
  expect(screen.queryByText("Ask the Lead")).toBeNull();
});
