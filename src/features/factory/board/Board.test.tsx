import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import { workScenes } from "../sample/board";
import { draftedReview, sentReview } from "../sample/review";
import { currentScene, setScene } from "../sample/scene";
import { tableForTwo } from "../sample/table";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { Board, BoardEditor } from "./Board";
import { NO_FILTER } from "./model";
import { keepSeen } from "./updates";
import { setView, viewOf } from "./view";
import { registerWorkView } from "./workViews";

const factory = tableForTwo();
const lane = (name: string) => screen.getByRole("region", { name });
const card = (id: number) => document.querySelector<HTMLElement>(`[data-card="${id}"] > button`)!;
const order = () =>
  [...lane("Planned").querySelectorAll<HTMLElement>("[data-card]")].map((c) => Number(c.dataset.card));

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  localStorage.clear();
  setScene({ factory });
  useFactory.setState({ factory, selected: null });
  for (const project of [factory.projectId, "orders"])
    setView(project, {
      view: "board",
      filter: NO_FILTER,
      searching: false,
      selected: null,
      doneOpen: false,
      adding: false,
    });
});
afterEach(() => {
  cleanup();
  setScene(null);
  setNow(null);
  vi.restoreAllMocks();
});

it("walks the cards with the arrows and opens one with a press", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  render(<Board factory={factory} />);
  card(50).focus();
  fireEvent.keyDown(card(50), { key: "ArrowRight" });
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
      filter: { ...NO_FILTER, sizes: ["small"] },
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
  expect(screen.queryByRole("button", { name: "Hand to Team" })).toBeNull();
});

/** The board of the design's Main screen. */
function orders(name = "Main") {
  const scene = workScenes[name]!();
  setScene(scene);
  useFactory.setState({ factory: scene.factory, selected: null });
  return scene.factory!;
}
/** The strip of Done; a search that only finished cards match offers a button of the same name. */
const rail = () => screen.getAllByRole("button", { name: /^Show Done/ }).find((b) => b.dataset.lane === "done")!;

it("keeps Done a strip with its count until it is opened, and remembers the choice", () => {
  orders();
  const first = render(<BoardEditor />);
  expect(rail()).toHaveAttribute("aria-expanded", "false");
  expect(rail()).toHaveTextContent("7");
  expect(screen.queryByRole("region", { name: "Done" })).toBeNull();
  fireEvent.click(rail());
  expect(within(lane("Done")).getByText("Mobile checkout")).toBeTruthy();
  expect(document.activeElement).toBe(card(46));
  expect(JSON.parse(localStorage.getItem("openidea.factory.board.orders")!)).toMatchObject({ doneOpen: true });
  first.unmount();

  render(<BoardEditor />);
  fireEvent.click(within(lane("Done")).getByRole("button", { name: "Collapse Done" }));
  expect(document.activeElement).toBe(rail());
});

it("goes on from the last card to Done, and back", () => {
  orders();
  render(<BoardEditor />);
  act(() => card(48).focus());
  fireEvent.keyDown(card(48), { key: "ArrowRight" });
  expect(document.activeElement).toBe(rail());
  fireEvent.keyDown(rail(), { key: "ArrowLeft" });
  expect(document.activeElement).toBe(card(48));
});

it("shows only what changed in Jira, and what changed in a line", () => {
  orders();
  render(<BoardEditor />);
  const only = screen.getByRole("button", { name: "3 updates" });
  fireEvent.click(only);
  expect(only).toHaveAttribute("aria-pressed", "true");
  expect([...document.querySelectorAll<HTMLElement>("[data-card]")].map((c) => c.dataset.card)).toEqual([
    "60",
    "61",
    "52",
  ]);
  expect(card(60).parentElement!.querySelector("[data-update=comment]")).toHaveTextContent(/^Noor Bakr Support gets/);
});

it("takes a change as seen once its card was opened", async () => {
  orders();
  const stop = keepSeen();
  render(<BoardEditor />);
  await act(async () => useFactory.setState({ openTask: 52 }));
  await vi.waitFor(() => expect(currentScene()!.factory!.cards.find((c) => c.id === 52)!.update).toBeNull());
  stop();
  useFactory.setState({ openTask: null });
});

it("shows only the cards that wait for the person", () => {
  orders();
  render(<BoardEditor />);
  fireEvent.click(screen.getByRole("button", { name: "3 need you" }));
  expect([...document.querySelectorAll<HTMLElement>("[data-card]")].map((c) => c.dataset.card)).toEqual([
    "50",
    "52",
    "43",
  ]);
});

it("says that no card matches, and shows all of them again", () => {
  orders();
  setView("orders", { searching: true, filter: { ...NO_FILTER, text: "loyalty" } });
  render(<BoardEditor />);
  expect(screen.getByText("No card matches.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show All Cards" }));
  expect(viewOf("orders")).toMatchObject({ searching: false, filter: NO_FILTER });
  expect(card(53)).toBeTruthy();
});

it("offers Done when only finished cards match", () => {
  orders();
  setView("orders", { searching: true, filter: { ...NO_FILTER, text: "menu page" } });
  render(<BoardEditor />);
  expect(rail()).toHaveTextContent("1");
  fireEvent.click(screen.getByRole("button", { name: "Show Done" }));
  expect(card(40)).toBeTruthy();
});

it("draws the shapes of cards while Jira is read for the first time", () => {
  orders("Loading");
  render(<BoardEditor />);
  expect(screen.getByText("Reading your Jira tickets.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Reading Jira" })).toBeTruthy();
  expect(card(49)).toBeTruthy();
  expect(within(lane("In review")).queryByText("0")).toBeNull();
});

it("says what to do on the first day", () => {
  orders("Empty");
  render(<BoardEditor />);
  expect(lane("Planned")).toHaveTextContent("Nothing planned. Ask the Lead for something.");
  expect(screen.queryByRole("button", { name: /need you|update/ })).toBeNull();
});

it("offers what a card can do behind its dots, and opens nothing by that press", async () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  orders();
  render(<BoardEditor />);
  fireEvent.click(screen.getByRole("button", { name: "More actions for Waiting list" }));
  fireEvent.click(screen.getByRole("button", { name: "CRT-733" }));
  expect(run).not.toHaveBeenCalledWith("factory.task.open", expect.anything());
  // Anywhere else the card opens its task.
  fireEvent.click(card(49).parentElement!);
  expect(run).toHaveBeenCalledWith("factory.task.open", { task: 49 });
});

it("hands a ticket of the person's own to the team", async () => {
  orders();
  render(<BoardEditor />);
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Hand to Team" })));
  expect(currentScene()!.factory!.cards.find((c) => c.id === 60)).toMatchObject({ mirror: null, ticket: "CRT-820" });
});

it("shows the views other parts add, in the tab's order, and what waits in them", () => {
  const off = [
    registerWorkView({ id: "health", dot: () => "3 suggestions", render: () => <p>How it goes</p> }),
    registerWorkView({ id: "standup", render: () => <p>What happened</p> }),
  ];
  orders();
  render(<BoardEditor />);
  const views = within(screen.getByRole("navigation", { name: "Views" })).getAllByRole("button");
  expect(views.map((v) => v.dataset.workView)).toEqual(["board", "standup", "health"]);
  expect(views[0]).toHaveAttribute("aria-current", "page");
  expect(within(views[2]!).getByRole("img", { name: "3 suggestions" })).toBeTruthy();
  fireEvent.click(views[1]!);
  expect(screen.getByText("What happened")).toBeTruthy();
  expect(document.querySelector("[data-factory-board]")).toBeNull();
  // A view that is not there any more leaves the board.
  act(() => off.forEach((dispose) => dispose()));
  expect(document.querySelector("[data-factory-board]")).toBeTruthy();
});

it("draws a colleague's pull request as what it is, not as a task in review", async () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  const { card: asked } = draftedReview();
  const { card: sent } = sentReview();
  const scene = { ...factory, cards: [...factory.cards, asked, { ...sent, id: 62 }] };
  setScene({ factory: scene });
  useFactory.setState({ factory: scene });
  render(<BoardEditor />);

  const waiting = card(asked.id).parentElement!;
  expect(waiting.closest("section")).toBe(lane("In review"));
  expect(waiting).toHaveTextContent("PR 8790");
  expect(waiting).not.toHaveTextContent(`#${asked.id}`);
  expect(waiting).toHaveTextContent("Noor Bakr asks for your review. 4 comments are drafted");
  expect(within(waiting).queryByRole("img", { name: /checks?/ })).toBeNull();
  fireEvent.click(within(waiting).getByRole("button", { name: "Review" }));
  expect(run).toHaveBeenCalledWith("factory.task.open", { task: asked.id });

  const done = card(62).parentElement!;
  expect(done).toHaveTextContent("1 of your comments was answered");
  expect(done).toHaveTextContent("Reviewed");
  expect(within(done).queryByRole("button", { name: "Review" })).toBeNull();
});
