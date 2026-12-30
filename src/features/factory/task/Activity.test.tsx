import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { registerActions } from "@/platform/actions";
import type { TaskDetail, TicketWorkHistory } from "@/platform/ipc";
import { deposits, lateOrders, lateOrdersFailed, orders } from "../sample/activity";
import { orderPatches } from "../sample/changes";
import { sampleClient } from "../sample/client";
import { at, member } from "../sample/people";
import { setScene } from "../sample/scene";
import { jiraAnswers } from "../sample/story";
import { delivery, say } from "../sample/task-parts";
import { setNow } from "../shared/format";
import { worded } from "../shared/hostWords";
import { useFactory } from "../store";
import { Activity } from "./Activity";
import {
  activityOf,
  attach,
  focusBox,
  markSeen,
  setActivity,
  showQuestion,
  showTab,
  useActivity,
} from "./activityState";
import { closeExchange, showExchange, useStanding } from "./exchange";
import type { HistoryLine } from "./historyLines";
import { usePlace } from "./open";

const world = vi.hoisted(() => ({
  notify: vi.fn(),
  lines: [] as unknown[],
  jira: [],
  jiraState: "read",
  work: [] as unknown[],
  known: null as unknown,
}));
vi.mock("./historyLines", () => ({ historyLines: () => world.lines }));
vi.mock("./jiraHistory", async (load) => ({
  ...(await load<object>()),
  useJiraHistory: () => world.jira,
  useJiraHistoryState: () => world.jiraState,
}));
vi.mock("./workHistory", async (load) => ({
  ...(await load<object>()),
  useWorkLines: () => world.work,
  useWorkHistory: () => world.known,
}));
vi.mock("../shared/hostWords", async (load) => {
  const real = await load<typeof import("../shared/hostWords")>();
  return { ...real, worded: vi.fn(real.worded) };
});
vi.mock("@/editor/lineTokens", () => ({ previewColors: async () => null }));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  notifications: () => ({ notify: world.notify }),
}));

const DAY = 86_400_000;
const line = (id: string, atMs: number, kind: HistoryLine["kind"], who: string, text: string): HistoryLine => ({
  id,
  atMs,
  kind,
  who,
  icon: null,
  text,
});
/** Newest first. */
const LINES = [
  line("review", at("14:52"), "status", "Lead", "Status Testing → In review"),
  line("opened", at("14:52"), "pullRequest", "Lead", "Pull request 8768 Opened"),
  line("assigned", at("08:50") - DAY, "jira", "Ida Holm", "Assigned to **you**"),
  line("created", at("09:14") - 13 * DAY, "jira", "Ida Holm", "Ticket created"),
];

const fresh = useFactory.getInitialState();
let send: MockInstance<typeof sampleClient.act>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  world.lines = LINES;
  world.jiraState = "read";
  world.known = null;
  setNow(at("15:07"));
  useActivity.setState(useActivity.getInitialState(), true);
  useStanding.setState({ pages: {} });
  usePlace.setState({ from: null, show: null, land: null });
  send = vi.spyOn(sampleClient, "act");
});
afterEach(() => {
  setNow(null);
  setScene(null);
  vi.restoreAllMocks();
});

function Page({ task }: { task: number }) {
  const detail = useFactory((s) => s.details.get(task));
  return (
    <div data-testid="page" style={{ overflowY: "auto" }}>
      {detail && <Activity page={{ kind: "task", detail }} />}
    </div>
  );
}

/** Does `what` and waits until the sample has answered. */
const settle = (what: () => unknown) =>
  act(async () => {
    await what();
    await new Promise((done) => setTimeout(done));
  });

async function open(detail: TaskDetail) {
  const task = detail.card.id;
  const factory = orders([detail]);
  setScene({ factory, tasks: { [task]: detail }, texts: orderPatches });
  useFactory.setState({ ...fresh, factory, openTask: task, details: new Map([[task, detail]]) }, true);
  const page = render(<Page task={task} />);
  // The comments are read again when the task opens.
  await settle(() => {});
  return page;
}

/** Another message of the team arrives. */
const arrive = (task: number, id: string, text: string) =>
  act(() =>
    useFactory.setState((s) => {
      const detail = s.details.get(task)!;
      const said = say(id, "Builder-1", "15:06", text);
      return { details: new Map([[task, { ...detail, messages: [...detail.messages, said] }]]) };
    }),
  );

const button = (name: string | RegExp, part: HTMLElement = document.body) => within(part).getByRole("button", { name });
const click = (el: HTMLElement) => settle(() => fireEvent.click(el));
const tab = (name: RegExp) => screen.getByRole("tab", { name });
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-row]")];
const ids = () => rows().map((el) => el.dataset.row);
const row = (id: string) => rows().find((el) => el.dataset.row === id)!;

/** What the sample knows of the work for ORD-806. */
let known: TicketWorkHistory | null = null;
const ticketWork = () => known!;
beforeAll(async () => {
  known = await jiraAnswers.ticketWorkHistory!("ORD-806", false);
});

describe("the tabs", () => {
  it("say how much there is of each, and show it", async () => {
    await open(lateOrders());
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["All", "Comments3", "Team10", "History6"]);
    expect(tab(/^All/)).toHaveAttribute("aria-selected", "true");
    await click(tab(/^Comments/));
    expect(ids()).toEqual(["jira:90210", "pr:8768:12:1", "a1"]);
    expect(activityOf(52).tab).toBe("comments");
  });

  it("leave out one that has nothing", async () => {
    const detail = lateOrders([]);
    world.lines = [];
    await open({ ...detail, messages: detail.messages.filter((m) => m.id === "a2"), changes: [] });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["All", "Team2"]);
  });

  it("fall back to All when the chosen one runs empty", async () => {
    showTab(52, "comments");
    const detail = lateOrders([]);
    await open({ ...detail, messages: detail.messages.filter((m) => m.author !== "You") });
    expect(tab(/^All/)).toHaveAttribute("aria-selected", "true");
  });

  it("are gone through with the arrow keys", async () => {
    await open(lateOrders());
    const user = userEvent.setup();
    act(() => tab(/^All/).focus());
    await user.keyboard("{ArrowRight}");
    expect(tab(/^Comments/)).toHaveFocus();
    expect(tab(/^Comments/)).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(tab(/^History/)).toHaveFocus();
    expect(screen.getAllByRole("tab").filter((t) => t.tabIndex === 0)).toEqual([tab(/^History/)]);
  });
});

describe("the filter and the order", () => {
  const filter = () => button("Filter the activity");

  it("narrows by who and by the kind of event, and says what is shown", async () => {
    await open(lateOrders());
    await click(tab(/^History/));
    expect(filter()).toHaveAttribute("data-tooltip", "Filter by who did it or by kind of event");
    await click(filter());
    const menu = screen.getByRole("menu", { name: "Filter the activity" });
    for (const text of ["By whom", "Kind of event"]) expect(within(menu).getByText(text)).toBeInTheDocument();
    await click(within(menu).getByRole("menuitemcheckbox", { name: /^Jira/ }));
    expect(ids()).toEqual(["assigned", "created"]);
    expect(filter()).toHaveAttribute("data-tooltip", "Showing 2 of 6: Jira");
    expect(filter()).toHaveTextContent("1");
    await click(screen.getByRole("menuitem", { name: "Show Everything" }));
    expect(ids()).toHaveLength(6);
  });

  it("offers no kind of event outside History, and says when nothing is left", async () => {
    await open(lateOrders());
    await click(filter());
    expect(screen.queryByText("Kind of event")).toBeNull();
    await click(screen.getByRole("menuitemcheckbox", { name: /^Noor Bakr/ }));
    expect(ids()).toEqual(["pr:8768:12:1"]);
    await click(tab(/^History/));
    expect(screen.getByText("Nothing of this kind yet.")).toBeInTheDocument();
  });

  it("offers each of several people by name, and finds what they did together", async () => {
    world.lines = [{ ...line("both", at("14:00"), "code", "Ida Holm, You", "**4 commits**"), by: ["Ida Holm", "You"] }];
    await open(lateOrders([]));
    await click(tab(/^History/));
    await click(filter());
    const names = screen.getAllByRole("menuitemcheckbox").map((i) => i.textContent);
    expect(names.some((n) => n!.includes("Ida Holm, You"))).toBe(false);
    await click(screen.getByRole("menuitemcheckbox", { name: /^Ida Holm/ }));
    expect(ids()).toEqual(["both"]);
  });

  it("names the order it is in also where only its arrow has room", async () => {
    await open(lateOrders());
    expect(button("Newest First")).toHaveAttribute("aria-label", "Newest First");
    await click(button("Newest First"));
    expect(button("Oldest First")).toHaveAttribute("aria-label", "Oldest First");
  });

  it("names each of several people once in what it counts", async () => {
    world.lines = Array.from({ length: 7 }, (_, n) => ({
      ...line(`c${n}`, at(`14:0${n}`) - DAY, "code", n ? "Ida Holm" : "Ida Holm, You", "**2 commits**"),
      ...(n === 0 && { by: ["Ida Holm", "You"] }),
    }));
    await open(lateOrders());
    const counted = screen.getByRole("button", { name: "7 changes" }).closest("li")!;
    expect(counted.textContent!.match(/Ida Holm/g)).toHaveLength(1);
  });

  it("has the newest first until it is turned around", async () => {
    await open(lateOrders());
    const newest = ids();
    expect(newest[0]).toBe("opens-at");
    await click(button("Newest First"));
    expect(ids()).toEqual(newest.toReversed());
    expect(button("Oldest First")).toBeInTheDocument();
  });

  it("separates the days, but does not say Today over the first row", async () => {
    await open(lateOrders());
    const days = () => screen.getAllByRole("separator").map((s) => s.getAttribute("aria-label"));
    expect(days()).toEqual(["Yesterday", "9 December"]);
    await click(button("Newest First"));
    expect(days()).toEqual(["9 December", "Yesterday", "Today"]);
  });
});

describe("a question", () => {
  it("is answered with the keyboard where it stands, and stays", async () => {
    await open(deposits());
    const user = userEvent.setup();
    act(() => showQuestion(50, "deposit"));
    const asked = row("deposit");
    expect(asked).toHaveTextContent("@You allow a change to a payment rule?");
    expect(within(asked).getByRole("img", { name: "Waits for you" })).toBeInTheDocument();
    expect(button("Allow for #50 Only", asked)).toHaveFocus();
    await settle(() => user.keyboard("{Enter}"));
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: "decide", decision: "deposit", option: "allow" }),
    );
    expect(row("deposit")).toHaveTextContent("You answered Allow for #50 Only");
    expect(within(row("deposit")).queryByRole("button", { name: "Decline" })).toBeNull();
    expect(within(row("deposit")).getByRole("article")).toHaveFocus();
    // The question says the answer; it is no message as well.
    expect(ids()).not.toContain("answer-deposit");
  });

  it("is found whatever the activity was narrowed to", async () => {
    await open(lateOrders());
    await click(tab(/^History/));
    await click(button("Newest First"));
    act(() => showQuestion(52, "opens-at"));
    expect(tab(/^All/)).toHaveAttribute("aria-selected", "true");
    expect(ids()[0]).toBe("opens-at");
    expect(button("Add It")).toHaveFocus();
  });

  it("has two answers in its row and the rest behind More", async () => {
    const detail = lateOrders();
    const [asked] = detail.decisions;
    const third = { id: "later", label: "Decide Later", detail: null, recommended: false };
    await open({ ...detail, decisions: [{ ...asked!, options: [...asked!.options, third] }] });
    const buttons = within(row("opens-at")).getAllByRole("button");
    expect(buttons).toHaveLength(3);
    await click(button("More", row("opens-at")));
    const whole = await screen.findByRole("dialog");
    expect(within(whole).getAllByRole("button", { name: /Add It|Keep As Is|Decide Later/ })).toHaveLength(3);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(button("More", row("opens-at"))).toHaveFocus());
  });
});

describe("where the person reads", () => {
  const HIGH = 30;
  const HEAD = 30;
  /** `above`: what stands over the list on the page. */
  function layout(above: number) {
    const page = screen.getByTestId("page");
    const box = (top: number, height: number) => new DOMRect(0, top, 400, height);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this === page) return box(0, 600);
      const start = above - page.scrollTop;
      if (this.tagName === "SECTION") return box(start - HEAD, HEAD + rows().length * HIGH);
      if (this.tagName === "HEADER") return box(Math.max(start - HEAD, 0), HEAD);
      const at = rows().indexOf(this as HTMLElement);
      return at < 0 ? box(start, rows().length * HIGH) : box(start + at * HIGH, HIGH);
    });
    return page;
  }

  it("stays while something arrives above it", async () => {
    await open(lateOrders());
    const page = layout(100);
    page.scrollTop = 300;
    arrive(52, "new-1", "Added `opensAt` to the refusal.");
    expect(ids()).toContain("new-1");
    expect(page.scrollTop).toBe(300 + HIGH);
  });

  it("stays while something above it folds, until the person scrolls", async () => {
    const watching = new Set<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        private readonly told: () => void;
        constructor(told: () => void) {
          this.told = told;
        }
        observe(el: HTMLElement) {
          if (el.parentElement?.dataset.testid === "page") watching.add(this.told);
        }
        unobserve() {}
        disconnect() {
          watching.delete(this.told);
        }
      },
    );
    try {
      await open(lateOrders());
      const page = layout(100);
      vi.spyOn(page, "clientHeight", "get").mockReturnValue(600);
      vi.spyOn(page, "scrollHeight", "get").mockReturnValue(2000);
      const scroll = (to: number) => {
        page.scrollTop = to;
        fireEvent.scroll(page);
      };
      // The list did not change; what is over it did, a frame at a time.
      const above = (px: number) => {
        layout(px);
        act(() => watching.forEach((told) => told()));
      };
      scroll(300);
      above(90);
      expect(page.scrollTop).toBe(290);
      above(67);
      expect(page.scrollTop).toBe(267);
      // What arrives meanwhile is counted once.
      arrive(52, "new-1", "Added `opensAt` to the refusal.");
      expect(page.scrollTop).toBe(267 + HIGH);
      scroll(200);
      expect(page.scrollTop).toBe(200);
      above(100);
      expect(page.scrollTop).toBe(233);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps the header where it is when the tab changes, though the list gets shorter", async () => {
    await open(lateOrders());
    const page = layout(400);
    page.scrollTop = 200;
    const top = () => document.querySelector("[data-activity] header")!.getBoundingClientRect().top;
    const was = top();
    vi.spyOn(page, "clientHeight", "get").mockReturnValue(600);
    const press = async (name: RegExp) => {
      // The browser scrolls a page back that is too short for where it is.
      fireEvent.click(tab(name));
      page.scrollTop = Math.min(page.scrollTop, 200);
      await settle(() => {});
      expect(top()).toBe(was);
      expect(page.style.getPropertyValue("--room")).toBe("600px");
    };
    await press(/^Comments/);
    await press(/^History/);
    await press(/^All/);
  });

  const read = () => rows().find((el) => el.getBoundingClientRect().bottom > HEAD)!;
  const place = () => [read().dataset.key, read().getBoundingClientRect().top];

  it("comes back to where the person was after a list without what they read", async () => {
    await open(lateOrders());
    const page = layout(100);
    page.scrollTop = 250;
    const was = place();
    await click(tab(/^Comments/));
    expect(place()).not.toEqual(was);
    // What stands under the header there begins under it.
    expect(read().getBoundingClientRect().top).toBeGreaterThanOrEqual(HEAD);
    await click(tab(/^All/));
    expect(place()).toEqual(was);
  });

  it("keeps the row that is read where it is in every list that has it", async () => {
    await open(lateOrders());
    const page = layout(100);
    vi.spyOn(page, "clientHeight", "get").mockReturnValue(600);
    // The third line of the history from the end.
    await click(tab(/^History/));
    const row = rows().at(-3)!;
    page.scrollTop += row.getBoundingClientRect().top - HEAD + 4;
    const was = place();
    expect(was[0]).toBe(row.dataset.key);
    const top = () =>
      rows()
        .find((el) => el.dataset.key === was[0])!
        .getBoundingClientRect().top;
    await click(tab(/^All/));
    expect(top()).toBe(was[1]);
    await click(button("Newest First"));
    expect(top()).toBe(was[1]);
    await click(button("Oldest First"));
    await click(tab(/^History/));
    expect(place()).toEqual(was);
  });

  it("shows what arrives while the top of the list is in view", async () => {
    await open(lateOrders());
    const page = layout(100);
    page.scrollTop = 50;
    arrive(52, "new-1", "Added `opensAt` to the refusal.");
    expect(page.scrollTop).toBe(50);
  });

  it("starts at the top, also when something waits", async () => {
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    await open(lateOrders());
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("marks a comment that came since the last look", async () => {
    markSeen("orders", 52, at("15:01"));
    await open(lateOrders());
    expect(within(row("jira:90210")).getByRole("img", { name: "New since you last looked" })).toBeInTheDocument();
    expect(within(row("pr:8768:12:1")).queryByRole("img", { name: "New since you last looked" })).toBeNull();
  });
});

describe("a long activity", () => {
  const old = Array.from({ length: 12 }, (_, i) =>
    line(`old-${i}`, at("09:00") - (20 + i) * DAY, "jira", "Noor Bakr", "Sprint changed"),
  );
  beforeEach(() => {
    world.lines = [...LINES, ...old];
  });

  it("shows its beginning when asked, at the end that is older", async () => {
    await open(lateOrders());
    const more = button(/^Show \d+ earlier$/);
    expect(ids()).toHaveLength(20);
    const list = row("opens-at").parentElement!;
    expect(list.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await click(more);
    expect(ids().at(-1)).toBe("old-11");
    expect(button(/^Hide \d+ earlier$/)).toHaveAttribute("aria-expanded", "true");
    await click(button("Newest First"));
    expect(list.isConnected).toBe(true);
    expect(list.compareDocumentPosition(button(/^Hide \d+ earlier$/)) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it("takes nothing away that is shown when more arrives", async () => {
    await open(lateOrders());
    const last = ids().at(-1)!;
    arrive(52, "new-1", "Added `opensAt` to the refusal.");
    expect(ids().at(-1)).toBe(last);
  });

  it("brings what somebody asked for, also when it is folded", async () => {
    await open(lateOrders());
    await click(tab(/^Team/));
    await act(async () => usePlace.setState({ show: { message: "old-11", turn: 1 } }));
    expect(tab(/^All/)).toHaveAttribute("aria-selected", "true");
    expect(row("old-11")).toBeInTheDocument();
    expect(button(/^Hide \d+ earlier$/)).toBeInTheDocument();
  });
});

describe("between what people wrote", () => {
  const many = Array.from({ length: 7 }, (_, i) =>
    line(`many-${i}`, at("09:00") - DAY - i * 60_000, "jira", i ? "Noor Bakr" : "Ida Holm", `Label ${i} set`),
  );

  it("many changes of one day are counted, and open where they are", async () => {
    world.lines = [...LINES.slice(0, 2), ...many];
    await open(lateOrders());
    const counted = button("7 changes");
    expect(counted).toHaveAttribute("aria-expanded", "false");
    expect(counted.closest("li")).toHaveTextContent("7 changesIda Holm, Noor Bakr09:00");
    expect(ids()).not.toContain("many-3");
    await click(counted);
    expect(button("7 changes")).toHaveAttribute("aria-expanded", "true");
    expect(ids()).toContain("many-3");
    await click(tab(/^History/));
    expect(screen.queryByRole("button", { name: "7 changes" })).toBeNull();
    expect(ids()).toContain("many-3");
  });

  it("a counted change that somebody asks for is shown", async () => {
    world.lines = [...LINES.slice(0, 2), ...many];
    await open(lateOrders());
    await act(async () => usePlace.setState({ show: { message: "many-3", turn: 1 } }));
    expect(row("many-3")).toBeInTheDocument();
    await click(button("7 changes"));
    expect(ids()).not.toContain("many-3");
  });

  it("has what people wrote on the ticket's pull requests, and answers it there", async () => {
    const scene = ticketWork();
    world.known = scene;
    await open(lateOrders());
    const note = row("pr:8655:31");
    expect(note).toHaveTextContent("Can reason be empty?");
    expect(note).toHaveTextContent("Yes, it is empty");
    await click(button(/Reply on the Pull Request/, note));
    const box = within(note).getByRole("textbox", { name: "Reply in the thread" });
    expect(box).toHaveFocus();
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(60);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(20);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20);
    fireEvent.change(box, { target: { value: "One\ntwo\nthree" } });
    expect(box.style.height).toBe("60px");
  });
});

describe("what was said about the overview", () => {
  const about = { label: "", task: 52, ticket: null, file: null, quote: null, place: "overview", of: null } as const;
  const wish = (n: number) => [
    say(`wish-${n}`, "You", `15:0${n}`, `Wish ${n}`, {
      about,
      deliveries: [delivery("Lead", "Lead", "answered", `15:0${n}`, { answer: `done-${n}` })],
    }),
    say(`done-${n}`, "Lead", `15:0${n}`, `Done ${n}`, { replyTo: `wish-${n}` }),
  ];

  it("stands under it alone; what is older is here", async () => {
    await open(lateOrders());
    const comments = tab(/^Comments/).textContent;
    const detail = lateOrders();
    cleanup();
    await open({ ...detail, messages: [...detail.messages, ...wish(1), ...wish(2)] });
    expect(ids().filter((id) => /^(wish|done)-/.test(id!))).toEqual([]);
    expect(tab(/^Comments/)).toHaveTextContent(comments!);
    cleanup();
    await open({ ...detail, messages: [...detail.messages, ...wish(1), ...wish(2), ...wish(3)] });
    expect(ids().filter((id) => /^(wish|done)-/.test(id!))).toEqual(["done-1", "wish-1"]);
  });
});

describe("what happened", () => {
  it("says who did it once", async () => {
    await open(lateOrders());
    expect(row("opened")).toHaveTextContent(/^Pull request 8768 OpenedLead14:52$/);
    expect(row("created")).toHaveTextContent(/^Ticket createdIda Holm09:14$/);
  });

  it("is taken back with the keyboard, which stays on its line", async () => {
    const user = userEvent.setup();
    await open(lateOrders());
    const undo = button("Undo: Linked to ORD-733");
    expect(undo.closest("[data-row]")).toBe(row("a3"));
    act(() => button("Reply or ask about it: Linked to ORD-733").focus());
    await user.tab();
    expect(undo).toHaveFocus();
    await settle(() => user.keyboard("{Enter}"));
    expect(send).toHaveBeenLastCalledWith({ type: "undoChange", change: "linked" });
    expect(row("a3")).toContainElement(document.activeElement as HTMLElement);
    expect(row("a3")).toHaveTextContent("Undone");
    expect(within(row("a3")).queryByRole("button", { name: /^(?:Undo|Redo)/ })).toBeNull();
  });
});

/** Presses of Follow, with what each asked for. */
function followed() {
  const asked = vi.fn();
  const off = registerActions([
    { id: "factory.follow.open", title: "Follow", run: ({ arg }) => asked(arg) as undefined },
  ]);
  return { asked, off };
}

// None of them needs a session of this window: before, the button of a Tester did nothing.
it.each(["builder", "committer", "tester", "reviewer"] as const)("follows a %s who is at work", async (role) => {
  const { asked, off } = followed();
  await open(lateOrdersFailed());
  const at52 = member(role, null, {
    task: 52,
    state: "working",
    activity: "Running step 4",
    session: null,
  });
  act(() =>
    useFactory.setState((s) => ({
      factory: { ...s.factory!, members: [at52] },
    })),
  );
  const called = role[0]!.toUpperCase() + role.slice(1);
  expect(screen.getByText(`${called} is running step 4`)).toBeInTheDocument();
  await click(button(`Follow ${called}`));
  expect(asked).toHaveBeenCalledExactlyOnceWith({ task: 52 });
  off();
});

it("shows the work as it was when the task changed hands, for as long as somebody is on it", async () => {
  const { asked, off } = followed();
  world.lines = LINES;
  await open(lateOrdersFailed());
  const then = () => screen.queryAllByRole("button", { name: /^Follow Status Testing/ });
  await click(then()[0]!);
  expect(asked).toHaveBeenCalledExactlyOnceWith({ task: 52, atMs: at("14:52") });
  const over = (s: ReturnType<typeof useFactory.getState>) =>
    s.factory!.cards.map((c) => (c.id === 52 ? { ...c, state: "done" as const } : c));
  act(() => useFactory.setState((s) => ({ factory: { ...s.factory!, cards: over(s) } })));
  expect(then()).toHaveLength(0);
  off();
});

it("keeps what it has when Jira can't be read, and tries again", async () => {
  const read = vi.spyOn(sampleClient, "readComments");
  // A sentence of the host is said in the language of the window.
  vi.mocked(worded).mockImplementation((text) => (text === "You are signed out." ? "Signed out, in words" : text));
  read.mockResolvedValueOnce({ jira: "You are signed out.", pullRequest: null });
  await open(lateOrders());
  expect(screen.getByText(/Jira can't be read now: Signed out, in words/)).toBeInTheDocument();
  expect(row("jira:90210")).toBeInTheDocument();
  await click(button("Try Again"));
  expect(read).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/Jira can't be read now/)).toBeNull();
  vi.mocked(worded).mockReset();
});

describe("when Jira's part of the history is missing", () => {
  const MISSING = "Jira can't be read right now. Its part of the history is missing.";

  it("says so in History alone, and not as a row", async () => {
    world.jiraState = "missing";
    await open(lateOrders());
    expect(screen.queryByText(MISSING)).toBeNull();
    await click(tab(/^History/));
    expect(screen.getByText(MISSING).closest("[data-row]")).toBeNull();
    expect(ids()).toHaveLength(6);
    expect(tab(/^History/)).toHaveTextContent("6");
  });

  it("does not claim that Jira has nothing", async () => {
    world.jiraState = "missing";
    world.lines = LINES.filter((l) => l.kind !== "jira");
    showTab(52, "history");
    setActivity(52, { kinds: new Set(["jira"]) });
    await open(lateOrders());
    expect(ids()).toEqual([]);
    expect(screen.getByText(MISSING)).toBeInTheDocument();
    expect(screen.queryByText("Nothing of this kind yet.")).toBeNull();
  });

  it("says nothing while it is read, or once it was", async () => {
    world.jiraState = "reading";
    await open(lateOrders());
    await click(tab(/^History/));
    expect(screen.queryByText(MISSING)).toBeNull();
  });
});

it("leaves to the open chat what that shows, until it closes", async () => {
  await open(lateOrders());
  act(() => showExchange(52, "a11"));
  expect(ids()).not.toContain("a11");
  expect(tab(/^Team/)).toHaveTextContent("9");
  act(() => closeExchange(52, "a11"));
  expect(row("a11")).toHaveAttribute("data-mo-from", "say:a11");
});

it("attaches what the next message is about, and lets it go", () => {
  const what = { place: "comment", of: "jira:90210", who: "Ida Holm", text: "Can it?", source: "jira" } as const;
  attach("ORD-733", what);
  expect(activityOf("ORD-733")).toMatchObject({ attached: what, to: "jira" });
  attach("ORD-733", null);
  expect(activityOf("ORD-733").attached).toBeNull();
  // Without a box on screen there is nowhere for the keyboard to go.
  expect(focusBox("ORD-733")).toBe(false);
});
