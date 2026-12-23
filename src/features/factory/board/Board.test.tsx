import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import { workScenes } from "../sample/board";
import { draftedReview, sentReview } from "../sample/review";
import { currentScene, setScene } from "../sample/scene";
import { tableForTwo } from "../sample/table";
import { setNow } from "../shared/format";
import { act as change, useFactory } from "../store";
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

it("leaves the attribute of the tool window areas to them", () => {
  render(<Board factory={factory} />);
  expect(document.querySelectorAll("[data-card-slot]").length).toBeGreaterThan(0);
  // The built-in browser takes these for windows over its page.
  expect(document.querySelectorAll("[data-slot]")).toHaveLength(0);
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
  const list = lane("Planned").querySelector<HTMLElement>("[data-card-slot]")!.parentElement!;
  list.scrollTop = 30;
  fireEvent.scroll(list);
  first.unmount();

  render(<BoardEditor />);
  expect(order()).toEqual([53]);
  expect(card(46)).toHaveAttribute("aria-current", "true");
  expect(lane("Planned").querySelector<HTMLElement>("[data-card-slot]")!.parentElement!.scrollTop).toBe(30);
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

it("gives the focus to the card beside one that leaves the board", async () => {
  orders();
  render(<BoardEditor />);
  card(49).focus();
  await act(async () => void (await change({ type: "setAside", task: 49, reason: "" })));
  await vi.waitFor(() => expect(card(49)).toBeNull());
  expect(document.activeElement).toBe(card(62));
});

it("keeps the focus on a ticket that was handed to the team", async () => {
  orders();
  render(<BoardEditor />);
  card(60).focus();
  const hand = screen.getByRole("button", { name: "Hand to Team" });
  hand.focus();
  await act(async () => void fireEvent.click(hand));
  await vi.waitFor(() => expect(screen.queryByRole("button", { name: "Hand to Team" })).toBeNull());
  expect(document.activeElement).toBe(card(60));
});

it("keeps what was written for a new task when it is closed, and the keyboard on the button", async () => {
  orders();
  render(<BoardEditor />);
  const add = screen.getByRole("button", { name: "New Task" });
  add.focus();
  fireEvent.click(add);
  const title = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Title" });
  fireEvent.change(title(), { target: { value: "Tips for the kitchen" } });
  fireEvent.keyDown(title(), { key: "Escape" });
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(add);
  fireEvent.click(add);
  expect(title().value).toBe("Tips for the kitchen");
  await act(async () => void fireEvent.submit(title().closest("form")!));
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(add);
  expect(title().value).toBe("");
});

it("gives the keyboard back to where the search was opened from", () => {
  orders();
  render(<BoardEditor />);
  const button = screen.getByRole("button", { name: "Search Cards" });
  const field = () => screen.getByRole("textbox", { name: "Search cards" });
  fireEvent.click(button);
  expect(document.activeElement).toBe(field());
  fireEvent.keyDown(field(), { key: "Escape" });
  expect(document.activeElement).toBe(button);
  act(() => card(49).focus());
  fireEvent.keyDown(card(49), { key: "f", ctrlKey: true });
  expect(document.activeElement).toBe(field());
  fireEvent.keyDown(field(), { key: "Escape" });
  expect(document.activeElement).toBe(card(49));
});

it("says on a finished card that its merge moved it, and nothing twice on any", () => {
  const main = orders();
  setView("orders", { doneOpen: true });
  const cards = main.cards.map((c) => (c.id === 49 ? { ...c, state: "planned" as const, line: c.title } : c));
  useFactory.setState({ factory: { ...main, cards } });
  render(<BoardEditor />);
  expect(card(46).parentElement!).toHaveTextContent("Merged, moved here by itself");
  expect(within(card(49).parentElement!).getAllByText("Waiting list")).toHaveLength(1);
});

it("counts the comments of a ticket, also of one the board only shows", () => {
  orders();
  render(<BoardEditor />);
  const comments = (id: number) => within(card(id).parentElement!).getByRole("img", { name: /comment/ });
  expect(comments(60)).toHaveAccessibleName("2 comments in Jira");
  expect(comments(62)).toHaveAccessibleName("1 comment in Jira");
});

it("keeps the work under way dim while paused, and a review the person can do as it is", () => {
  orders("Paused");
  render(<BoardEditor />);
  expect(card(49).parentElement!.className).toContain("still");
  for (const id of [50, 60, 61]) expect(card(id).parentElement!.className).not.toContain("still");
});

it("goes on in the board once the paused note is gone with its button", async () => {
  orders("Paused");
  vi.spyOn(actions, "executeAction").mockImplementation(async () => (await change({ type: "resume" })) !== null);
  render(<BoardEditor />);
  const resume = screen.getByRole("button", { name: "Resume" });
  act(() => resume.focus());
  await act(async () => void fireEvent.click(resume));
  await vi.waitFor(() => expect(screen.queryByRole("button", { name: "Resume" })).toBeNull());
  expect(document.activeElement?.closest("[data-card]")).not.toBeNull();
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
    "62",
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
  expect(screen.getByText(/14 of 31\. Cards appear/)).toBeTruthy();
  expect(card(49)).toBeTruthy();
  expect(rail()).toHaveTextContent("7");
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
  expect(run).toHaveBeenCalledWith("factory.ticket.open", "CRT-733");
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
  const scene = { ...factory, cards: [...factory.cards, asked, { ...sent, id: 70 }] };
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

  const done = card(70).parentElement!;
  expect(done).toHaveTextContent("1 comment answered");
  expect(done).toHaveTextContent("Reviewed");
  expect(within(done).queryByRole("button", { name: "Review" })).toBeNull();
});

it("calls who has a card by role, with a number only among several", () => {
  const main = orders();
  const face = () => document.querySelector("[data-card='49'] [data-role=builder]")?.getAttribute("aria-label");
  const first = render(<Board factory={main} />);
  expect(face()).toMatch(/^Builder 1\b/);
  first.unmount();
  render(<Board factory={{ ...main, members: main.members.filter((m) => m.role !== "builder" || m.task === 49) }} />);
  expect(face()).toMatch(/^Builder( ·|$)/);
});
