import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import * as actions from "@/platform/actions";
import { setLocale } from "@/platform/i18n";
import type { OwnWork, TaskCard } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { provideNotificationService, type notifications } from "@/workbench/contributions";
import { notificationServiceImpl, useNotifications } from "@/workbench/notificationStore";
import { workScenes } from "../sample/board";
import { sampleClient } from "../sample/client";
import { draftedReview, sentReview } from "../sample/review";
import { currentScene, setScene } from "../sample/scene";
import { card as makeCard, tableForTwo } from "../sample/table";
import type { CardMark } from "../setup/plan/foundCard";
import { setNow } from "../shared/format";
import { act as change, useFactory } from "../store";
import { activityOf } from "../task/activityState";
import { activateBoard } from "./activate";
import { Board, BoardEditor } from "./Board";
import { Lane } from "./Lane";
import { NO_FILTER } from "./model";
import { keepSeen } from "./updates";
import { setView, viewOf } from "./view";
import { registerWorkView } from "./workViews";

vi.mock("../setup/page/SetupPage", () => ({
  SetupPage: () => <h1>The start page</h1>,
  StartedStrip: () => <p>The factory was just started</p>,
}));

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

it("shows the start page while there is no factory, and what was started over the columns", () => {
  useFactory.setState({ factory: null });
  render(<BoardEditor />);
  expect(screen.getByRole("heading", { name: "The start page" })).toBeTruthy();
  act(() => useFactory.setState({ factory }));
  expect(screen.queryByRole("heading", { name: "The start page" })).toBeNull();
  const strip = screen.getByText("The factory was just started");
  expect(strip.compareDocumentPosition(lane("Planned")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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

it("tells the keyboard's focus what every control of its row does, as it tells the pointer", () => {
  const scene = workScenes.Main!();
  setScene(scene);
  useFactory.setState({ factory: scene.factory });
  render(<BoardEditor />);
  const row = document.querySelector<HTMLElement>("[data-work-tools]")!;
  const controls = [
    ...within(row).getAllByRole("button"),
    screen.getByRole("button", { name: "More Pages" }),
    screen.getByRole("button", { name: "New Task" }),
  ];
  expect(within(row).getByRole("button", { name: /need you$/ })).toBeInTheDocument();
  expect(controls.length).toBeGreaterThan(5);
  for (const control of controls) {
    expect(control.dataset.tooltip, control.getAttribute("aria-label")!).toBeTruthy();
    expect(control, control.getAttribute("aria-label")!).toHaveAttribute("data-tooltip-focus");
  }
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

describe("Undo of Hand to Team", () => {
  /** Hands ORD-820 over, and presses Undo; `takeBack` is how the factory answers that. */
  async function undo(takeBack: () => void) {
    const notify = vi.fn<ReturnType<typeof notifications>["notify"]>();
    provideNotificationService({ notify });
    render(<BoardEditor />);
    const real = sampleClient.act;
    vi.spyOn(sampleClient, "act").mockImplementation(async (action) => {
      if (action.type !== "takeFromTeam") return real(action);
      takeBack();
      const { revision } = currentScene()!.factory!;
      return { revision, task: action.task, message: null, made: null, next: null, repeated: false };
    });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Hand to Team" })));
    await vi.waitFor(() => expect(notify).toHaveBeenCalled());
    act(() => card(49).focus());
    await act(async () => void notify.mock.lastCall![0].actions![0]!.run());
    return notify;
  }
  afterEach(() => void provideNotificationService(notificationServiceImpl));

  it("makes the card the person's ticket again, with the keyboard on it", async () => {
    const main = orders();
    await undo(() => setScene({ factory: { ...main, revision: main.revision + 2 } }));
    await vi.waitFor(() => expect(document.activeElement).toBe(card(60)));
    expect(card(60).parentElement!).toHaveAttribute("data-mirror", "assigned");
    expect(screen.getByRole("button", { name: "Hand to Team" })).toBeTruthy();
  });

  it("says why it came too late, by the ticket's key, and leaves the keyboard where it is", async () => {
    orders();
    const notify = await undo(() => {
      throw new Error("The team has begun #60. Use Set Aside to stop it.");
    });
    await vi.waitFor(() =>
      expect(notify).toHaveBeenLastCalledWith(
        expect.objectContaining({ level: "error", body: "The team has begun ORD-820. Use Set Aside to stop it." }),
      ),
    );
    expect(card(60).parentElement!).not.toHaveAttribute("data-mirror");
    expect(document.activeElement).toBe(card(49));
  });
});

it("keeps what was written for a new task when it is closed, and the keyboard on the button", async () => {
  orders();
  render(<BoardEditor />);
  const add = screen.getByRole("button", { name: "New Task" });
  add.focus();
  fireEvent.click(add);
  const title = () => screen.getByRole<HTMLInputElement>("textbox", { name: "What do you want?" });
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
  const comments = (id: number) =>
    within(card(id).parentElement!).getByRole("button", { name: /comments? in Jira$|to answer$/ });
  expect(comments(60)).toHaveAccessibleName("2 comments in Jira");
  expect(comments(62)).toHaveAccessibleName("1 comment in Jira");
  expect(comments(52)).toHaveAccessibleName("2 comments to answer");
});

it("tells the number of comments and the status of a ticket apart in Chinese", async () => {
  await setLocale("zh");
  try {
    const main = orders();
    render(<BoardEditor />);
    const at = within(card(62).parentElement!);
    const { mirror } = main.cards.find((c) => c.id === 62)!;
    expect(at.getByRole("button", { name: "Jira 中有 1 条评论" })).toBeTruthy();
    expect(at.getByText(mirror!.status).closest<HTMLElement>("[data-tooltip]")!.dataset.tooltip).toContain(
      mirror!.status,
    );
    expect(at.getByText(mirror!.status).closest<HTMLElement>("[data-tooltip]")!.dataset.tooltip).not.toContain("评论");
  } finally {
    await setLocale("en");
  }
});

it("reads a card's name and what goes on with it after its title", () => {
  orders();
  render(<BoardEditor />);
  expect(card(52)).toHaveAccessibleName("Refuse orders after closing");
  expect(card(52)).toHaveAccessibleDescription(/^ORD-733 /);
});

it("goes on from what was set aside to the next one, and from the last one to its card", async () => {
  const main = orders();
  const setAside = [39, 41].map((id) => ({ ...main.cards.find((c) => c.id === 49)!, id, title: `Idea ${id}` }));
  const factory = { ...main, setAside };
  setScene({ factory });
  useFactory.setState({ factory });
  render(<BoardEditor />);
  fireEvent.click(screen.getByRole("button", { name: "Set aside 2" }));
  const back = () => screen.getAllByRole("button", { name: "Take Back" });
  const press = (button: HTMLElement) => {
    button.focus();
    return act(async () => void fireEvent.click(button));
  };
  await press(back()[0]!);
  await vi.waitFor(() => expect(back()).toHaveLength(1));
  await vi.waitFor(() => expect(document.activeElement).toBe(back()[0]));
  await press(back()[0]!);
  await vi.waitFor(() => expect(document.activeElement).toBe(card(41)));
});

it("hands over what waits since a start without tasks", async () => {
  const main = orders();
  const hold = { reason: "setAside" as const, text: "The factory started without tasks.", sinceMs: 1 };
  const setAside = [{ ...main.cards.find((c) => c.id === 49)!, id: 39, title: "Gift cards", hold }];
  const factory = { ...main, setAside };
  setScene({ factory });
  useFactory.setState({ factory });
  render(<BoardEditor />);
  fireEvent.click(screen.getByRole("button", { name: "Set aside 1" }));
  expect(screen.queryByRole("button", { name: "Take Back" })).toBeNull();
  const aside = document.querySelector<HTMLElement>("[data-take-back]")!;
  expect(aside).toHaveTextContent("Hand to Team");
  await act(async () => void fireEvent.click(aside));
  await vi.waitFor(() => expect(card(39)).toBeTruthy());
});

it("opens the comments of a card from their mark", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  orders();
  render(<BoardEditor />);
  const mark = screen.getAllByRole("button", { name: "2 comments to answer" })[0]!;
  expect(mark.tabIndex).toBe(-1);
  fireEvent.click(mark);
  expect(activityOf(52).tab).toBe("comments");
  expect(run).toHaveBeenCalledExactlyOnceWith("factory.task.open", { task: 52 });
});

it("calls a card by its ticket, once, and says where its work is", () => {
  orders();
  render(<BoardEditor />);
  const late = card(52).parentElement!;
  const name = within(late).getByText("ORD-733");
  expect(name.dataset.tooltip).toBe("ORD-733 in Jira, linked automatically");
  expect(late).not.toHaveTextContent("#52");
  expect(within(late).getByRole("img", { name: "High priority in Jira" })).toBeTruthy();
  expect(
    within(late).getByRole("button", { name: /^Pull request \d+ in Azure DevOps: .*\. Worktree ORD-733$/ }),
  ).toBeTruthy();
  const own = card(49).parentElement!;
  expect(within(own).getByText("#49").dataset.tooltip).toBe("A task of the team, not in Jira");
  expect(within(own).getByRole("img", { name: "In worktree task-49. No pull request yet" })).toBeTruthy();
  expect(within(card(60).parentElement!).getByText("ORD-820").dataset.tooltip).toBe(
    "A Jira issue the team does not have",
  );
});

it("speaks of no pull request and no Jira on a project that has neither", () => {
  const plain = tableForTwo();
  const built = { ...plain.cards.find((c) => c.state === "building")!, id: 49, candidate: "A" };
  useFactory.setState({ factory: { ...plain, cards: [built] } });
  render(<BoardEditor />);
  const own = card(49).parentElement!;
  expect(within(own).getByText("#49").dataset.tooltip).toBe("A task of the team");
  expect(within(own).getByRole("img", { name: /^In (its own )?worktree[^.]*$/ })).toBeTruthy();
  expect(own.outerHTML).not.toMatch(/pull request|Jira/i);
});

it("draws no In review before the record is read, unless the project is known to open pull requests", () => {
  const review = () => screen.queryByRole("region", { name: "In review" });
  const reading = () => {
    cleanup();
    useFactory.setState({ factory: undefined, unread: null });
    render(<BoardEditor />);
    expect(screen.getByText("Reading the factory…")).toBeTruthy();
  };
  useProject.setState({ project: { root: "/dev/orders", name: "orders" } as never });
  onTestFinished(() => useProject.setState({ project: null }));
  reading();
  expect(lane("Testing")).toBeTruthy();
  expect(review()).toBeNull();
  const landing = { type: "pullRequest", target: null } as const;
  act(() => useFactory.setState({ factory: { ...factory, delegation: { ...factory.delegation, landing } } }));
  expect(review()).toBeTruthy();
  reading();
  expect(review()).toBeTruthy();
  // It merges its own work now.
  act(() => useFactory.setState({ factory }));
  reading();
  expect(review()).toBeNull();
});

it("keeps In review until the board is opened again", () => {
  const plain = tableForTwo();
  const show = (cards: TaskCard[]) => act(() => useFactory.setState({ factory: { ...plain, cards } }));
  const review = () => screen.queryByRole("region", { name: "In review" });
  const task = plain.cards.find((c) => c.state === "planned")!;
  show([task]);
  const board = render(<BoardEditor />);
  expect(review()).toBeNull();
  show([{ ...task, state: "review" }]);
  expect(review()).toBeTruthy();
  show([task]);
  expect(review(), "nothing moves while the person looks").toBeTruthy();
  board.unmount();
  render(<BoardEditor />);
  expect(review()).toBeNull();
});

it("shows a branch of the person's own dashed, and hands it to the team", async () => {
  const main = orders();
  const lastMs = Date.now() - 9 * 24 * 60 * 60_000;
  const work: OwnWork = {
    kind: "branch",
    label: "card-deposits",
    branch: "card-deposits",
    commit: "c1",
    commits: 6,
    uncommitted: 0,
    lastMs,
    session: null,
    agent: null,
    pullRequest: null,
    url: null,
    threads: 0,
    author: null,
    asksReview: false,
  };
  const branch = { ...main.cards[0]!, id: 71, title: "Gift cards", line: "Your branch, 6 commits", own: work };
  const factory = { ...main, cards: [...main.cards, branch] };
  setScene({ factory });
  setNow(Date.now());
  useFactory.setState({ factory });
  render(<BoardEditor />);
  const mine = card(71).parentElement!;
  expect(mine.className).toContain("mirror");
  expect(mine).toHaveTextContent("card-deposits");
  expect(mine).not.toHaveTextContent("#71");
  expect(within(mine).getByText("9 d")).toBeTruthy();
  await act(async () => void fireEvent.click(within(mine).getByRole("button", { name: "Hand to Team" })));
  expect(currentScene()!.factory!.cards.find((c) => c.id === 71)!.own).toBeNull();
});

it("shows a question about a file that stays out as any other, and counts it", () => {
  const main = orders();
  const asked = { ...main.decisions[0]!, id: "commit-49", task: 49, kind: "choice" as const, blocks: [] };
  useFactory.setState({ factory: { ...main, decisions: [...main.decisions, asked] } });
  render(<BoardEditor />);
  const at = card(49).parentElement!;
  expect(within(at).getByRole("button", { name: "Needs your decision" })).toBeTruthy();
  expect(at.className).toContain("asks");
  expect(screen.getByRole("button", { name: "4 need you" })).toBeTruthy();
});

it("keeps the words of a counter for those who hear it, and has its number for a narrow row", () => {
  orders();
  render(<BoardEditor />);
  const needs = screen.getByRole("button", { name: "3 need you" });
  expect(needs).toHaveAttribute("aria-label", "3 need you");
  expect(needs.querySelector("[class*=short]")).toHaveTextContent(/^3$/);
});

it("says what was read from where, and that a new reading brought nothing", async () => {
  const main = orders();
  const notify = vi.fn();
  provideNotificationService({ notify });
  vi.spyOn(sampleClient, "refreshSources").mockImplementation(async () => {
    setScene({ factory: { ...main, outside: { ...main.outside!, lastMs: main.outside!.lastMs! + 60_000 } } });
  });
  render(<BoardEditor />);
  fireEvent.click(screen.getByRole("button", { name: /ago$|^just now$/ }));
  expect(screen.getByText(/^Jira: 5 tickets, read /)).toBeTruthy();
  expect(screen.getByText(/^Azure DevOps: 3 pull requests, read /)).toBeTruthy();
  await act(async () => void fireEvent.click(screen.getByRole("menuitem", { name: "Read Now" })));
  await vi.waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Read. Nothing new." })));
  provideNotificationService(notificationServiceImpl);
});

it("says how old the cards are when Jira does not answer, and why", () => {
  const main = orders();
  const lastMs = main.outside!.lastMs!;
  setNow(lastMs + 12 * 60_000);
  const outside = { reading: false, lastMs, problem: "The sign-in has expired" };
  useFactory.setState({ factory: { ...main, outside } });
  render(<BoardEditor />);
  const sync = screen.getByRole("button", { name: "Jira not reachable" });
  expect(sync.dataset.tooltip).toBe(
    "Jira does not answer. Cards show what was read 12 min ago. The sign-in has expired",
  );
  fireEvent.click(sync);
  expect(screen.getByText("Jira: not reachable, last read 12 min ago")).toBeTruthy();
});

it("names the day once Jira was read longer ago than half a day", () => {
  const main = orders();
  const lastMs = main.outside!.lastMs!;
  setNow(lastMs + 24 * 3_600_000 + 7 * 60_000);
  useFactory.setState({ factory: { ...main, outside: { reading: false, lastMs, problem: null } } });
  render(<BoardEditor />);
  fireEvent.click(screen.getByRole("button", { name: "yesterday" }));
  expect(screen.getByText(/^Jira: \d+ tickets, read yesterday$/)).toBeTruthy();
});

it("keeps the work under way flat while paused, and a review the person can do as it is", () => {
  orders("Paused");
  render(<BoardEditor />);
  expect(card(49).parentElement!.className).toContain("still");
  for (const id of [50, 60, 61]) expect(card(id).parentElement!.className).not.toContain("still");
});

it("goes on in the board once the sign of the pause is gone with its button", async () => {
  orders("Paused");
  vi.spyOn(actions, "executeAction").mockImplementation(async () => (await change({ type: "resume" })) !== null);
  render(<BoardEditor />);
  const resume = screen.getByRole("button", { name: "Resume the Factory" });
  act(() => resume.focus());
  await act(async () => void fireEvent.click(resume));
  await vi.waitFor(() => expect(screen.queryByRole("button", { name: "Resume the Factory" })).toBeNull());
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

describe("Work opened on a card", () => {
  let stop = () => {};
  const frames = () => act(async () => void (await new Promise((r) => setTimeout(r, 100))));
  const open = (arg?: unknown) => act(async () => void (await actions.executeAction("factory.board.open", arg)));
  beforeEach(() => {
    orders();
    stop = activateBoard();
  });
  afterEach(() => stop());

  it("has the keyboard on the card, and the card in view", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    render(<BoardEditor />);
    await open({ task: 60 });
    await vi.waitFor(() => expect(document.activeElement).toBe(card(60)));
    expect(useFactory.getState().selected).toBe(60);
    expect(scroll.mock.contexts).toContain(card(60).parentElement);
  });

  it("waits for a board that is still to be drawn", async () => {
    await open({ task: 60 });
    render(<BoardEditor />);
    await vi.waitFor(() => expect(document.activeElement).toBe(card(60)));
  });

  it("has it on Done when the card is in there and Done is closed", async () => {
    render(<BoardEditor />);
    await open({ task: 46 });
    await vi.waitFor(() => expect(document.activeElement).toBe(rail()));
    expect(rail()).toHaveAttribute("aria-expanded", "false");
  });

  it("leaves the keyboard where it is when no card is named", async () => {
    render(<BoardEditor />);
    act(() => card(49).focus());
    await open();
    await frames();
    expect(document.activeElement).toBe(card(49));
  });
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
  expect(run).not.toHaveBeenCalledWith("factory.task.open", expect.anything());
  // Anywhere else the card opens its task.
  fireEvent.click(card(49).parentElement!);
  expect(run).toHaveBeenCalledWith("factory.task.open", { task: 49 });
});

it("hands a ticket of the person's own to the team", async () => {
  orders();
  render(<BoardEditor />);
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Hand to Team" })));
  expect(currentScene()!.factory!.cards.find((c) => c.id === 60)).toMatchObject({ mirror: null, ticket: "ORD-820" });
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

it("goes on to the page of the view it was left on, without the board before it, and has the board under it", async () => {
  let opened = () => {};
  const open = vi.fn(() => new Promise<void>((done) => (opened = done)));
  const off = registerWorkView({ id: "design", page: open, render: () => null });
  orders();
  const project = useFactory.getState().factory!.projectId;
  setView(project, { view: "design" });
  render(<BoardEditor />);
  expect(open).toHaveBeenCalledOnce();
  expect(document.querySelector("[data-factory-board]")).toBeNull();
  await act(async () => opened());
  expect(viewOf(project).view).toBe("board");
  expect(open).toHaveBeenCalledOnce();
  expect(document.querySelector("[data-factory-board]")).toBeTruthy();
  off();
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

describe("cards before the start", () => {
  const show = (cards: TaskCard[], marks?: ReadonlyMap<number, CardMark>, onOpen = vi.fn()) => {
    useFactory.setState({ factory: null });
    const none = new Map<number, never>();
    render(
      <Lane
        project="plan"
        lane={{ state: "planned", total: cards.length, cards, asking: new Set(), limit: null, held: null }}
        title="Planned"
        count={cards.length}
        now={Date.now()}
        selected={null}
        tabbable={null}
        stale={false}
        unsized
        still={false}
        holders={none}
        asks={none}
        stuck={new Set()}
        marks={marks}
        onOpen={onOpen}
        onSelect={() => {}}
        onMenu={() => {}}
        onHand={() => {}}
      />,
    );
    return onOpen;
  };
  const work: OwnWork = {
    kind: "branch",
    label: "card-deposits",
    branch: "card-deposits",
    commit: null,
    commits: 6,
    uncommitted: 0,
    lastMs: 0,
    session: null,
    agent: null,
    pullRequest: null,
    url: null,
    threads: 0,
    author: null,
    asksReview: false,
  };

  it("say what their marks say", () => {
    show(
      [makeCard(-1, { checksTotal: 3 }), makeCard(-2, { own: work }), makeCard(-3, { own: work })],
      new Map<number, CardMark>([
        [-1, { name: "#53", tag: "First", checks: "3 checks are drafted" }],
        [-2, { branch: "A branch of yours" }],
        [-3, { name: "Conversation", kept: true }],
      ]),
    );
    const at = (id: number) => card(id).parentElement!;
    expect(at(-1)).toHaveTextContent("#53");
    expect(at(-1)).toHaveTextContent("First");
    expect(within(at(-1)).getByRole("img", { name: "3 checks are drafted" })).toHaveTextContent("0/3");
    expect(within(at(-2)).getByRole("img", { name: "A branch of yours" })).toBeTruthy();
    expect(within(at(-2)).getByRole("button", { name: "Hand to Team" })).toBeTruthy();
    expect(at(-3)).toHaveTextContent("Conversation");
    expect(within(at(-3)).queryByRole("button", { name: "Hand to Team" })).toBeNull();
  });

  it("open a pull request to review where it is, and the card without a mark", () => {
    const { review } = draftedReview().card;
    const onReview = vi.fn();
    const cards = [makeCard(-4, { review }), makeCard(61, { review })];
    const onOpen = show(cards, new Map([[-4, { onReview }]]));
    const press = (id: number) =>
      fireEvent.click(within(card(id).parentElement!).getByRole("button", { name: "Review" }));
    press(-4);
    expect(onReview).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
    press(61);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("never show a number below zero or a time nobody knows, whatever they are given", () => {
    show([
      makeCard(-5, { state: "done", sinceMs: 0 }),
      makeCard(-6, { state: "building", sinceMs: 0 }),
      makeCard(-7, { ticket: "ORD-733" }),
      makeCard(-8, { own: { ...work, branch: null, kind: "conversation" } }),
    ]);
    const text = lane("Planned").textContent!;
    expect(text).not.toMatch(/#-?\d|1970|1 Jan|\d+ (?:min|h|d)\b/);
    expect(card(-5).parentElement!).toHaveTextContent("New");
    expect(card(-7).parentElement!).toHaveTextContent("ORD-733");
  });
});

describe("a card that waits for a Builder", () => {
  const crowded = () => {
    const main = orders();
    const cards = main.cards.map((c) => (c.id === 48 ? { ...c, state: "building" as const } : c));
    return { ...main, cards, limits: { ...main.limits, builders: 2 } };
  };

  it("names the tasks that hold the Builders, each a link to its page", () => {
    const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
    const full = crowded();
    useFactory.setState({ factory: full });
    render(<Board factory={full} />);
    const waits = card(53).parentElement!;
    expect(waits).toHaveTextContent("Builders busy: #49, #48");
    expect(waits).not.toHaveTextContent("Starts when a Builder is free");
    fireEvent.click(within(waits).getByRole("button", { name: /#49/ }));
    expect(run).not.toHaveBeenCalledWith("factory.task.open", { task: 53 });
  });
});

it("says on the work under way that it is paused, in place of how long it runs", () => {
  orders("Paused");
  render(<BoardEditor />);
  expect(card(49).parentElement!).toHaveTextContent("Paused");
  expect(card(53).parentElement!).not.toHaveTextContent("Paused");
});

it("tells the two counters apart by a mark of their own, also where only the numbers show", () => {
  const main = orders();
  render(<Board factory={main} />);
  const needs = screen.getByRole("button", { name: /^\d+ needs? you$/ });
  const updates = screen.getByRole("button", { name: /updates?$/ });
  expect(needs.querySelector("[data-status=needsYou] svg")).not.toBeNull();
  expect(updates.querySelector("svg")).not.toBeNull();
  expect(updates.querySelector("[data-status]")).toBeNull();
});

describe("⌘Z on the board", () => {
  const undo = vi.fn();
  beforeEach(() => {
    undo.mockReset();
    useNotifications.setState({ items: [] });
    provideNotificationService(notificationServiceImpl);
    notificationServiceImpl.notify({
      level: "info",
      title: "Set aside",
      actions: [{ label: "Undo", undo: true, run: undo }],
    });
  });
  afterEach(() => useNotifications.setState({ items: [] }));
  const press = (el: Element) => fireEvent.keyDown(el, { key: "z", code: "KeyZ", metaKey: true });

  it("runs the Undo that stands in the status bar, once", () => {
    render(<Board factory={factory} />);
    card(50).focus();
    press(card(50));
    press(card(50));
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("is about the words in a text field", () => {
    setView(factory.projectId, { searching: true });
    render(<Board factory={factory} />);
    press(screen.getByRole("textbox", { name: "Search cards" }));
    expect(undo).not.toHaveBeenCalled();
  });
});
