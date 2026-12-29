import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useLayoutEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FoundTask, Setup, SetupEdit, SetupFacts, SetupLine, SetupLook, TriedCommand } from "@/platform/ipc";
import { useContextMenuStore } from "@/ui";
import { provideNotificationService, provideTalk, type TalkProps } from "@/workbench/contributions";
import { historyRead } from "../../sample/setup";
import { teamCards, useSetup, type FactId } from "../store";
import { doFirst, leaveAlone, leaveSourceOut, readSourceAgain } from "./corrections";
import { CardPopover } from "./CardPopover";
import { FactPopover } from "./FactPopover";
import { numberOf } from "./foundCard";
import { PlanBoard } from "./PlanBoard";
import { PlanLead } from "./PlanLead";
import { planMenu } from "./planMenus";

const client = vi.hoisted(() => ({
  setup: vi.fn(),
  setupEdit: vi.fn(),
  setupStart: vi.fn(),
  setupTry: vi.fn(),
  setupAsk: vi.fn(),
  setupLook: vi.fn(),
}));
vi.mock("../../client", () => ({ factoryClient: () => client }));
const executeAction = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/platform/actions", async (original) => ({
  ...(await original<typeof import("@/platform/actions")>()),
  executeAction,
}));

const found = (id: string, title: string, over: Partial<FoundTask> = {}): FoundTask => ({
  id,
  title,
  size: "medium",
  priority: "normal",
  state: "started",
  origin: `Branch ${id}`,
  who: "you",
  sources: [],
  commits: [],
  checks: [],
  partial: false,
  accepted: true,
  whose: "you",
  column: "building",
  evidence: [
    { id: `branch:${id}`, kind: "branch", text: id, meta: "6 commits", url: null },
    { id: "commit:4be1c07", kind: "commit", text: "Round the deposit", meta: "9 Dec", url: null },
  ],
  ...over,
});

const branch = (uncommitted = 0): FoundTask["work"] => ({
  kind: "branch",
  label: "table-deposits",
  branch: "table-deposits",
  commit: null,
  commits: 6,
  uncommitted,
  lastMs: null,
  session: null,
  agent: null,
  pullRequest: null,
  url: null,
  threads: 0,
  author: null,
  asksReview: false,
});

const deposits = found("table-deposits", "Table deposits", { work: branch() });
const basket = found("basket", "Basket total", { whose: "team", column: "planned", order: 1, number: 12 });
const hours = found("hours", "Opening hours", { whose: "team", column: "planned", order: 2, key: "ORD-733" });

const tried = (over: Partial<TriedCommand> = {}): TriedCommand => ({
  command: "pnpm test",
  from: "package.json",
  state: "passed",
  ms: 41_000,
  passed: 311,
  total: 311,
  failing: [],
  missing: null,
  note: null,
  ...over,
});
const facts = (over: Partial<SetupFacts> = {}): SetupFacts => ({
  build: tried({ command: "pnpm build", passed: null, total: null }),
  tests: tried(),
  runs: ["Orders"],
  follows: [{ path: "CLAUDE.md", lines: 42, items: null, skill: false }],
  tickets: [],
  left: [],
  oldBranches: 0,
  git: "ready",
  commitsRead: 412,
  ...over,
});

const plan = (over: Partial<Setup> = {}): Setup =>
  historyRead({
    found: [deposits, basket, hours],
    corrections: [],
    facts: facts(),
    talk: [],
    stopped: false,
    acceptedMs: null,
    ...over,
  });

/** The host: makes the change it is asked for, one revision further. */
function host(setup: Setup) {
  let now = setup;
  const edits: SetupEdit[] = [];
  client.setup.mockImplementation(async () => now);
  client.setupEdit.mockImplementation(async (revision: number, edit: SetupEdit) => {
    expect(revision).toBe(now.revision);
    edits.push(edit);
    await Promise.resolve();
    now = { ...now, revision: revision + 1, found: now.found.map((f) => changed(f, edit, now.found)) };
    if (edit.type === "setDelegation") now = { ...now, delegation: edit.delegation };
    return now;
  });
  useSetup.setState({ setup });
  return edits;
}

function changed(f: FoundTask, edit: SetupEdit, all: readonly FoundTask[]): FoundTask {
  const orders = all.map((o) => o.order ?? 0);
  if (edit.type === "order") {
    // Those not named come behind them as they were.
    const at = edit.tasks.indexOf(f.id);
    if (f.whose !== "team" && f.id !== edit.toTeam) return f;
    const order = at < 0 ? edit.tasks.length + 1 + (f.order ?? 0) : at + 1;
    return { ...f, whose: "team", column: "planned", order };
  }
  if (!("task" in edit) || edit.task !== f.id) return f;
  if (edit.type === "whose")
    return {
      ...f,
      whose: edit.whose,
      column: edit.whose === "team" ? "planned" : "building",
      order: Math.max(...orders) + 1,
    };
  if (edit.type === "first") return { ...f, order: Math.min(...orders) - 1 };
  if (edit.type === "accept") return { ...f, accepted: edit.accepted };
  if (edit.type === "notPart") return { ...f, evidence: f.evidence?.filter((e) => e.id !== edit.evidence) };
  return f;
}

/** The board with the popover the page puts beside the card that is open. */
function Board() {
  const setup = useSetup((s) => s.setup)!;
  const open = useSetup((s) => s.open);
  const id = open && "card" in open ? open.card : null;
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  useLayoutEffect(
    // oxlint-disable-next-line react/set-state-in-effect -- the card is in the DOM only once the board has rendered
    () => setAnchor(id === null ? null : document.querySelector<HTMLElement>(`[data-card="${numberOf(id)}"]`)),
    [id],
  );
  return (
    <>
      <PlanBoard setup={setup} />
      {id !== null && anchor && (
        <CardPopover setup={setup} card={id} anchor={anchor} onClose={() => useSetup.setState({ open: null })} />
      )}
    </>
  );
}
const card = (title: string) => screen.getByRole("button", { name: title });
const lane = (name: string) => screen.getByRole("region", { name });

interface Told {
  title: string;
  actions?: { label: string; run: () => void }[];
}
const notify = vi.fn<(n: Told) => void>();
const told = () => notify.mock.calls.map(([n]) => n.title);
const undo = () => act(async () => notify.mock.lastCall![0].actions!.find((a) => a.label === "Undo")!.run());

let stop = () => {};
beforeEach(() => {
  useSetup.setState(useSetup.getInitialState(), true);
  for (const f of Object.values(client)) f.mockReset();
  client.setupLook.mockResolvedValue(null);
  client.setupTry.mockResolvedValue(undefined);
  client.setupAsk.mockResolvedValue(undefined);
  executeAction.mockClear();
  notify.mockReset();
  provideNotificationService({ notify } as never);
});
afterEach(() => {
  cleanup();
  stop();
  stop = () => {};
});

const byPullRequest = (): Setup["delegation"] => ({
  ...plan().delegation,
  landing: { type: "pullRequest", target: null },
});

describe("the board before the start", () => {
  it("has In review only where work goes out by pull request, or while a card is in it", () => {
    const review = () => screen.queryByRole("region", { name: "In review" });
    const show = (over: Partial<Setup>) => act(() => useSetup.setState({ setup: plan(over) }));
    host(plan({ reading: true }));
    render(<Board />);
    expect(review()).toBeNull();
    show({ delegation: byPullRequest() });
    expect(review()).toBeInTheDocument();
    // The person chooses to merge here instead.
    show({});
    expect(review()).toBeNull();
    show({ found: [basket, { ...deposits, column: "review" }] });
    expect(review()).toBeInTheDocument();
    show({ found: [basket] });
    expect(review(), "nothing moves when the card leaves").toBeInTheDocument();
  });

  it("has the team's cards in the Lead's order and the rest where it stands", () => {
    host(plan());
    render(<Board />);
    const planned = within(lane("Planned"));
    expect(
      planned.getAllByRole("button", { name: /^(Basket total|Opening hours)$/ }).map((b) => b.textContent),
    ).toEqual(["Basket total", "Opening hours"]);
    expect(planned.getByText("in the Lead's order")).toBeInTheDocument();
    expect(within(lane("Building")).getByRole("button", { name: "Table deposits" })).toBeInTheDocument();
  });

  it("draws shapes while it is read, and none once that stopped", () => {
    host(plan({ reading: true, found: [basket], delegation: byPullRequest() }));
    const { container } = render(<Board />);
    const shapes = (state: string) =>
      container.querySelectorAll(`[data-lane=${state}] [aria-hidden=true] > i + i`).length;
    expect([shapes("planned"), shapes("building"), shapes("testing"), shapes("review")]).toEqual([1, 2, 0, 2]);
    expect(screen.queryByText("in the Lead's order")).toBeNull();
    act(() => useSetup.setState({ setup: plan({ stopped: true, found: [basket] }) }));
    expect([shapes("planned"), shapes("building"), shapes("review")]).toEqual([0, 0, 0]);
  });

  it("says that nothing is planned; what to do about it stands beside Start", () => {
    host(plan({ found: [] }));
    render(<Board />);
    expect(screen.getByText("Nothing is planned.")).toBeInTheDocument();
  });

  it("lists the newest finished work and the rest when asked", async () => {
    const done = Array.from({ length: 9 }, (_, i) => found(`old-${i}`, `Finished ${i}`, { state: "delivered" }));
    host(plan({ found: [basket, ...done] }));
    render(<Board />);
    fireEvent.click(screen.getByRole("button", { name: "Show Done, 9 tasks" }));
    expect(screen.getAllByRole("button", { name: /^Finished \d$/ })).toHaveLength(7);
    fireEvent.click(screen.getByRole("button", { name: "And 2 older ones." }));
    expect(screen.getAllByRole("button", { name: /^Finished \d$/ })).toHaveLength(9);
    fireEvent.click(screen.getByRole("button", { name: "Collapse Done" }));
    expect(screen.getByRole("button", { name: "Show Done, 9 tasks" })).toHaveFocus();
  });
});

describe("corrections", () => {
  it("hands the person's work to the team and takes it back", async () => {
    const edits = host(plan());
    render(<Board />);
    fireEvent.click(within(lane("Building")).getByRole("button", { name: "Hand to Team" }));
    await waitFor(() => expect(told()).toEqual(["Table deposits is in the plan. Your branch stays as it is."]));
    expect(within(lane("Planned")).getByRole("button", { name: "Table deposits" })).toBeInTheDocument();
    await undo();
    await waitFor(() => expect(within(lane("Building")).getByRole("button", { name: "Table deposits" })).toBeVisible());
    expect(edits).toEqual([
      { type: "whose", task: "table-deposits", whose: "team" },
      { type: "whose", task: "table-deposits", whose: "you" },
    ]);
  });

  it("names the files that are not committed", async () => {
    host(plan({ found: [{ ...deposits, work: branch(3) }] }));
    render(<Board />);
    fireEvent.click(screen.getByRole("button", { name: "Hand to Team" }));
    await waitFor(() =>
      expect(told()).toEqual([
        "Table deposits is in the plan. Your branch stays as it is, and so do its 3 files that are not committed.",
      ]),
    );
  });

  it("loses none of several made at once while it is read", async () => {
    const edits = host(plan({ reading: true }));
    render(<Board />);
    const choose = (task: FoundTask, label: string) => {
      const items = planMenu(useSetup.getState().setup!, task, { x: 0, y: 0 }, null, () => {});
      const item = items.find((i) => "label" in i && i.label === label);
      if (item && "run" in item) item.run?.();
    };
    act(() => {
      choose(deposits, "Hand to Team");
      choose(basket, "Leave It Alone");
      choose(hours, "Do First");
      choose(hours, "Take Off the Board");
    });
    await waitFor(() => expect(edits).toHaveLength(4));
    expect(edits.map((e) => e.type)).toEqual(["whose", "whose", "first", "accept"]);
    await waitFor(() =>
      expect(told()).toEqual([
        "Table deposits is in the plan. Your branch stays as it is.",
        "The team leaves Basket total alone.",
        "Opening hours goes first.",
        "Opening hours is off the board. Nothing else changed.",
      ]),
    );
    // Every one of them can be taken back.
    expect(notify.mock.calls.map(([n]) => n.actions?.map((a) => a.label))).toEqual(told().map(() => ["Undo"]));
  });

  describe("the order of the plan", () => {
    const four = ["Alpha", "Beta", "Gamma", "Delta"].map((title, i) =>
      found(title.toLowerCase(), title, { whose: "team", column: "planned", order: i + 1 }),
    );
    const [, beta, gamma, delta] = four as [FoundTask, FoundTask, FoundTask, FoundTask];
    const order = () => teamCards(useSetup.getState().setup!).map((f) => f.id);
    const takeBack = (title: string) =>
      act(async () =>
        notify.mock.calls
          .map(([n]) => n)
          .find((n) => n.title === title)!
          .actions![0]!.run(),
      );

    it("is exactly as before once Do First is undone, in one step", async () => {
      const edits = host(plan({ found: four }));
      await doFirst(gamma);
      expect(order()).toEqual(["gamma", "alpha", "beta", "delta"]);
      await takeBack("Gamma goes first.");
      await waitFor(() => expect(order()).toEqual(["alpha", "beta", "gamma", "delta"]));
      expect(edits).toEqual([
        { type: "first", task: "gamma" },
        { type: "order", tasks: ["alpha", "beta", "gamma", "delta"], undoFirst: "gamma" },
      ]);
    });

    it("changes nothing when the host refuses, and says why", async () => {
      host(plan({ found: four }));
      await doFirst(gamma);
      client.setupEdit.mockRejectedValue(new Error("Beta is not in the plan"));
      await takeBack("Gamma goes first.");
      await waitFor(() => expect(told()).toEqual(["Gamma goes first.", "Beta is not in the plan."]));
      expect(order()).toEqual(["gamma", "alpha", "beta", "delta"]);
      expect(useSetup.getState().error).toBeNull();
    });

    it("names the card that is gone, not the one that was moved", async () => {
      host(plan({ found: four }));
      await doFirst(gamma);
      client.setupEdit.mockRejectedValue(new Error("There is no card beta in this review"));
      await takeBack("Gamma goes first.");
      await waitFor(() => expect(told()).toEqual(["Gamma goes first.", "Beta is not on the board any more."]));
    });

    it("keeps what was changed in between", async () => {
      host(plan({ found: four }));
      await doFirst(gamma);
      await doFirst(delta);
      await leaveAlone(beta);
      expect(order()).toEqual(["delta", "gamma", "alpha"]);
      await takeBack("Gamma goes first.");
      await waitFor(() => expect(order()).toEqual(["delta", "alpha", "gamma"]));
    });

    it("counts changes that were still on their way", async () => {
      host(plan({ found: four }));
      await Promise.all([doFirst(delta), doFirst(gamma)]);
      expect(order()).toEqual(["gamma", "delta", "alpha", "beta"]);
      await takeBack("Gamma goes first.");
      await waitFor(() => expect(order()).toEqual(["delta", "alpha", "beta", "gamma"]));
    });

    it("has a card at its old place after Leave It Alone is undone", async () => {
      const edits = host(plan({ found: four }));
      await leaveAlone(beta);
      await takeBack("The team leaves Beta alone.");
      await waitFor(() => expect(order()).toEqual(["alpha", "beta", "gamma", "delta"]));
      expect(edits.slice(1)).toEqual([{ type: "order", tasks: ["alpha", "beta", "gamma", "delta"], toTeam: "beta" }]);
    });

    it("puts a card back between what was moved since", async () => {
      host(plan({ found: four }));
      await leaveAlone(beta);
      await doFirst(delta);
      await takeBack("The team leaves Beta alone.");
      await waitFor(() => expect(order()).toEqual(["delta", "alpha", "beta", "gamma"]));
    });

    it("has the only card of the plan back", async () => {
      host(plan({ found: [beta] }));
      await leaveAlone(beta);
      expect(order()).toEqual([]);
      await takeBack("The team leaves Beta alone.");
      await waitFor(() => expect(order()).toEqual(["beta"]));
    });

    it("leaves a card out of the plan when its Do First is undone after it was left alone", async () => {
      const edits = host(plan({ found: four }));
      await doFirst(gamma);
      await leaveAlone(gamma);
      await takeBack("Gamma goes first.");
      await waitFor(() => expect(edits).toHaveLength(3));
      expect(edits[2]).toEqual({ type: "order", tasks: ["alpha", "beta", "delta"], undoFirst: "gamma" });
      expect(order()).toEqual(["alpha", "beta", "delta"]);
    });

    it.each([
      ["Alpha is not in the plan", "Alpha is not in the plan."],
      ["Beta is finished already", "Beta is finished already."],
      ["There is no card beta in this review", "Beta is not on the board any more."],
    ])("leaves the card with the person when the host says: %s", async (why, said) => {
      host(plan({ found: four }));
      await leaveAlone(beta);
      client.setupEdit.mockRejectedValue(new Error(why));
      await takeBack("The team leaves Beta alone.");
      await waitFor(() => expect(told()).toEqual(["The team leaves Beta alone.", said]));
      expect(order()).toEqual(["alpha", "gamma", "delta"]);
      expect(useSetup.getState().setup!.found.find((f) => f.id === "beta")!.whose).toBe("you");
    });
  });

  it("says when the card is gone", async () => {
    host(plan());
    client.setupEdit.mockRejectedValue(new Error("There is no card table-deposits in this review"));
    render(<Board />);
    fireEvent.click(screen.getByRole("button", { name: "Hand to Team" }));
    await waitFor(() => expect(told()).toEqual(["Table deposits is not on the board any more."]));
    expect(useSetup.getState().error).toBeNull();
  });

  it("offers nobody else's card to the team, and nothing once it was started", () => {
    const labels = (setup: Setup, task: FoundTask) =>
      planMenu(setup, task, { x: 0, y: 0 }, null, () => {}).flatMap((i) => ("label" in i ? [i.label] : []));
    const theirs = { ...deposits, whose: "other" as const };
    expect(labels(plan(), theirs)).toEqual(["Show Where It Came From", "Same as Another Card…", "Take Off the Board"]);
    expect(labels(plan(), basket)).toContain("Do First");
    expect(labels(plan(), deposits)).not.toContain("Do First");
    expect(labels(plan({ acceptedMs: 1 }), basket)).toEqual(["Show Where It Came From"]);
  });
});

describe("where a card came from", () => {
  it("opens beside the card and gives the focus back", async () => {
    host(plan());
    render(<Board />);
    const button = card("Table deposits");
    button.focus();
    fireEvent.click(button);
    const popover = await screen.findByRole("dialog", { name: "Table deposits" });
    await waitFor(() => expect(within(popover).getByRole("button", { name: "Hand to Team" })).toHaveFocus());
    // What the card is about can't be taken off it.
    expect(within(popover).getAllByRole("button", { name: "Not part of this" })).toHaveLength(1);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(button).toHaveFocus();
  });

  it("takes a commit off the card, keeps the focus inside, and puts it back", async () => {
    const edits = host(plan());
    render(<Board />);
    fireEvent.click(card("Table deposits"));
    const popover = await screen.findByRole("dialog", { name: "Table deposits" });
    const off = within(popover).getByRole("button", { name: "Not part of this" });
    off.focus();
    fireEvent.click(off);
    await waitFor(() =>
      expect(told()).toEqual(["Round the deposit is not part of Table deposits any more. The Lead sorts it out."]),
    );
    expect(within(popover).queryByText("Round the deposit")).toBeNull();
    expect(popover).toContainElement(document.activeElement as HTMLElement);
    await undo();
    await waitFor(() => expect(edits).toHaveLength(2));
    expect(edits[1]).toEqual({ type: "correct", correction: "apart:table-deposits:commit:4be1c07", apply: true });
  });

  it("opens Done for a finished card that the Lead names", async () => {
    host(plan({ found: [basket, found("old", "Menu page", { state: "delivered" })] }));
    render(<Board />);
    act(() => useSetup.setState({ open: { card: "old" } }));
    const popover = await screen.findByRole("dialog", { name: "Menu page" });
    expect(within(popover).queryByRole("button", { name: "Hand to Team" })).toBeNull();
    fireEvent.click(within(popover).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(card("Menu page")).toBeInTheDocument();
  });

  it("says what handing it over does to the branch, before it is handed over", () => {
    host(plan());
    render(<Board />);
    fireEvent.click(card("Table deposits"));
    expect(screen.getByText(/the team goes on in a copy and your branch stays as it is\.$/)).toBeInTheDocument();
  });

  it("only shows it once the team was started", async () => {
    host(plan({ acceptedMs: 1 }));
    render(<Board />);
    fireEvent.click(card("Table deposits"));
    const popover = await screen.findByRole("dialog", { name: "Table deposits" });
    expect(
      within(popover)
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label") ?? b.textContent),
    ).toEqual(["Close"]);
  });
});

describe("a title that has the key of its ticket", () => {
  const keyed = { ...hours, title: "ORD-733: Opening hours" };

  it("does not repeat it in the popover, which is called like the card", async () => {
    host(plan({ found: [keyed] }));
    render(<Board />);
    fireEvent.click(card("Opening hours"));
    expect(await screen.findByRole("dialog", { name: "Opening hours" })).toBeInTheDocument();
  });

  it("says it once in the choice of the same work", () => {
    host(plan({ found: [basket, keyed, { ...hours, id: "bare", title: "ORD-733" }] }));
    const same = planMenu(useSetup.getState().setup!, basket, { x: 0, y: 0 }, null, () => {}).find(
      (i) => "label" in i && i.label === "Same as Another Card…",
    );
    if (same && "run" in same) same.run?.();
    const { items } = useContextMenuStore.getState().menu!;
    expect(items.flatMap((i) => ("run" in i ? [i.label] : []))).toEqual(["ORD-733 Opening hours", "ORD-733"]);
    useContextMenuStore.setState({ menu: null });
  });

  it("leaves it out of the tooltip of a link with that key", () => {
    host(plan({ found: [keyed], talk: [] }));
    const said: SetupLine = {
      id: "a",
      who: "Lead",
      text: "ORD-733 first.",
      atMs: 1,
      options: [],
      question: null,
      answered: false,
      pending: false,
    };
    const off = provideTalk({
      Talk: ({ lines }: TalkProps) => lines.map((l) => "node" in l && l.node),
      write: vi.fn(),
    });
    render(<PlanLead setup={plan({ found: [keyed], talk: [said] })} />);
    expect(screen.getByRole("button", { name: "ORD-733" })).toHaveAttribute("data-tooltip", "Opening hours");
    off();
  });
});

describe("facts", () => {
  const open = (fact: FactId, over: Partial<Setup> = {}) => {
    const edits = host(plan(over));
    const anchor = document.body.appendChild(document.createElement("button"));
    const onClose = vi.fn();
    const Fact = () => <FactPopover setup={useSetup((s) => s.setup)!} fact={fact} anchor={anchor} onClose={onClose} />;
    render(<Fact />);
    return { edits, onClose };
  };

  it("tries a command that was changed with Enter", async () => {
    const { edits, onClose } = open("tests");
    const field = await screen.findByRole("textbox", { name: "Test command" });
    fireEvent.change(field, { target: { value: "pnpm test:unit" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onClose).toHaveBeenCalled();
    await waitFor(() => expect(client.setupTry).toHaveBeenCalledExactlyOnceWith(["tests"]));
    expect(edits).toEqual([{ type: "command", which: "tests", line: "pnpm test:unit" }]);
  });

  it("names the tests that fail, and leaves them when asked", async () => {
    const repair = found("repair:tests", "Repair 2 failing tests", { whose: "team", column: "planned", order: 0 });
    const { edits } = open("tests", {
      found: [repair, basket],
      facts: facts({
        tests: tried({
          state: "failed",
          passed: 309,
          failing: [{ name: "Deposit.Rounds", why: "Expected 12, got 13" }],
        }),
      }),
    });
    expect(await screen.findByRole("dialog", { name: "2 of 311 tests fail on main" })).toBeInTheDocument();
    expect(screen.getByText("Deposit.Rounds")).toBeInTheDocument();
    expect(screen.getByText("Expected 12, got 13")).toBeInTheDocument();
    expect(screen.getByText(/Repairing them is first in the plan\.$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Leave Them" }));
    await waitFor(() => expect(edits).toEqual([{ type: "accept", task: "repair:tests", accepted: false }]));
  });

  it("installs a missing tool in a terminal and offers to try again", async () => {
    const missing = { name: ".NET 9", said: "The project needs .NET 9", install: "brew install dotnet" };
    open("build", { facts: facts({ build: tried({ state: "canNotRun", missing }) }) });
    expect(await screen.findByRole("dialog", { name: ".NET 9 is missing" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(executeAction).toHaveBeenCalledWith("terminal.runLines", {
      lines: ["brew install dotnet"],
      name: "Install .NET 9",
    });
    act(() => notify.mock.lastCall![0].actions![0]!.run());
    expect(client.setupTry).toHaveBeenCalledExactlyOnceWith(["build", "tests"]);
  });

  it("takes several folders off the list one after the other", async () => {
    const base = plan().delegation;
    const { edits } = open("only", { delegation: { ...base, protected: ["deploy", "secrets", "api"] } });
    const off = (path: string) => screen.getByRole("button", { name: `The team may change ${path}` });
    await screen.findByRole("dialog");
    act(() => {
      fireEvent.click(off("deploy"));
      fireEvent.click(off("api"));
    });
    await waitFor(() => expect(edits).toHaveLength(2));
    expect(useSetup.getState().setup!.delegation.protected).toEqual(["secrets"]);
  });

  it("offers the trackers when none is connected", async () => {
    open("tickets");
    fireEvent.click(await screen.findByRole("button", { name: "Connect Jira…" }));
    expect(executeAction).toHaveBeenCalledWith("file.settings", "vcs.jira");
  });

  it("says what the start writes besides its own folder", () => {
    const files = [{ path: ".openidea/workflow.toml", text: "", exists: false }];
    open("left", { files });
    expect(screen.getByText(/and your Jira site in \.openidea\/workflow\.toml\.$/)).toBeInTheDocument();
    expect(screen.queryByText(/adds one folder/)).toBeNull();
  });

  it("says before the start what becomes of the person's folders and branches", () => {
    const { delegation } = plan();
    const left = [{ path: "../orders-deposits", uncommitted: 4, here: false }];
    open("left", {
      facts: facts({ left }),
      delegation: { ...delegation, branch: "main", landing: { type: "pullRequest", target: "main" } },
    });
    expect(screen.getByText(/never writes in these folders\. Each task works on a branch of its own; yours stay/));
    expect(
      screen
        .getAllByRole("listitem")
        .slice(0, 2)
        .map((row) => row.textContent),
    ).toEqual([expect.stringContaining("this folder"), expect.stringContaining("../orders-deposits")]);
    cleanup();
    open("left", { delegation: { ...delegation, branch: "main", landing: { type: "merge" } } });
    expect(screen.queryByText(/never writes/)).toBeNull();
    expect(
      screen.getByText(/A folder on main gets finished work, and nothing else\. .* Finished work goes into main;/),
    );
  });

  it("joins trackers with or where it says no", () => {
    const of = (tracker: string) => ({ tracker, mine: 1, others: 0, pullRequests: 0, read: 1, total: 1 });
    open("tickets", { facts: facts({ tickets: [of("Jira"), of("Azure DevOps")] }) });
    expect(
      screen.getByText(/Nothing is written to Jira or Azure DevOps before you hand a ticket over\./),
    ).toBeVisible();
  });

  const sourceOf = (id: string, title: string, over: Partial<Setup["sources"][number]> = {}) => ({
    id,
    title,
    detail: "",
    state: "done" as const,
    read: 1,
    total: null,
    lastMs: 1,
    changes: [],
    ...over,
  });
  const LEFT = { state: "skipped" as const, detail: "You left it out" };

  it("leaves a tracker out where its tickets are counted, also before it was read", async () => {
    const tickets = [{ tracker: "GitHub", mine: 2, others: 0, pullRequests: 0, read: 2, total: null }];
    const sources = [sourceOf("github", "GitHub issues"), sourceOf("jira", "Jira", { state: "waiting" })];
    open("tickets", { facts: facts({ tickets }), sources, reading: true });
    fireEvent.click(await screen.findByRole("button", { name: "Leave Out GitHub" }));
    expect(executeAction).toHaveBeenLastCalledWith("factory.setup.source.leaveOut", { source: "github" });
    fireEvent.click(screen.getByRole("button", { name: "Leave Out Jira" }));
    expect(executeAction).toHaveBeenLastCalledWith("factory.setup.source.leaveOut", { source: "jira" });
  });

  it("has a way back for a tracker that was left out, also when no other is there", async () => {
    open("tickets", { sources: [sourceOf("github", "GitHub issues", LEFT)] });
    expect(await screen.findByText("You left it out")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Read GitHub Again" }));
    expect(executeAction).toHaveBeenLastCalledWith("factory.setup.source.bringBack", { source: "github" });
    cleanup();
    open("tickets", { sources: [sourceOf("github", "GitHub issues", LEFT)], acceptedMs: 1 });
    await screen.findByText("You left it out");
    expect(screen.queryByRole("button", { name: "Read GitHub Again" })).toBeNull();
  });

  it("reads a tracker that is taken back, after a reading that is under way", async () => {
    const waiting = plan({ sources: [sourceOf("github", "GitHub issues", { state: "waiting" })] });
    const edits = host(waiting);
    client.setupStart.mockResolvedValue(waiting);
    await leaveSourceOut("github");
    await readSourceAgain("github");
    expect(edits).toEqual([
      { type: "skip", source: "github" },
      { type: "bringBack", source: "github" },
    ]);
    expect(client.setupStart).toHaveBeenCalledOnce();

    host({ ...waiting, reading: true });
    const back = readSourceAgain("github");
    await waitFor(() => expect(useSetup.getState().setup!.revision).toBe(waiting.revision + 1));
    expect(client.setupStart).toHaveBeenCalledOnce();
    act(() => useSetup.setState({ setup: { ...waiting, revision: waiting.revision + 2 } }));
    await back;
    expect(client.setupStart).toHaveBeenCalledTimes(2);
  });

  it("names no machine when it reads again: the factory lives where the project is", async () => {
    client.setupStart.mockResolvedValue(plan({ reading: true }));
    const tickets = [{ tracker: "Jira", mine: 1, others: 0, pullRequests: 0, read: 1, total: 1 }];
    open("tickets", { facts: facts({ tickets }), host: { ...plan().host, kind: "server", name: "shop-server" } });
    fireEvent.click(await screen.findByRole("button", { name: "Read Again" }));
    await waitFor(() => expect(client.setupStart).toHaveBeenCalledWith(expect.objectContaining({ host: null })));
  });

  it("changes nothing once the team was started", async () => {
    open("tests", { acceptedMs: 1 });
    await screen.findByRole("dialog", { name: "Tests" });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Try It" })).toBeNull();
  });
});

describe("the Lead", () => {
  const line = (id: string, text: string, over: Partial<SetupLine> = {}): SetupLine => ({
    id,
    who: "Lead",
    text,
    atMs: 1,
    options: [],
    question: null,
    answered: false,
    pending: false,
    ...over,
  });

  function Talk({ lines, after, placeholder, off, send }: TalkProps) {
    const [text, setText] = useState("");
    const [files, setFiles] = useState<string[]>([]);
    return (
      <>
        {lines.map((l) => l.kind !== "answered" && <div key={l.id}>{l.node}</div>)}
        {after}
        {off && <p>{off}</p>}
        <input aria-label="Message" placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} />
        <button type="button" onClick={() => setFiles(["menu.png"])}>
          Attach
        </button>
        <button type="button" onClick={() => void send({ text, files, images: [] })}>
          Send
        </button>
      </>
    );
  }

  const show = (talk: SetupLine[]) => {
    const edits = host(plan({ talk }));
    stop = provideTalk({ Talk, write: vi.fn() });
    const Lead = () => <PlanLead setup={useSetup((s) => s.setup)!} />;
    render(<Lead />);
    return edits;
  };
  const say = (text: string) => {
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: text } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
  };

  it("asks what comes first; an answer is a button or the person's own words", async () => {
    const asks = line("lead:first", "What should come first?", {
      question: "first",
      options: ["Add tests for ordering"],
    });
    const edits = show([asks]);
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveAttribute(
      "placeholder",
      "Say what should come first",
    );
    say("The deposit");
    fireEvent.click(screen.getByRole("button", { name: "Add Tests for Ordering" }));
    await waitFor(() => expect(edits).toHaveLength(2));
    expect(edits).toEqual([
      { type: "answerQuestion", line: "lead:first", text: "The deposit" },
      { type: "answerQuestion", line: "lead:first", text: "Add tests for ordering" },
    ]);
    expect(client.setupAsk).not.toHaveBeenCalled();
  });

  it("opens the card of a number or a key it names", () => {
    show([line("a", "I begin with #12, then ORD-733. ORD-999 is not here.")]);
    fireEvent.click(screen.getByRole("button", { name: "#12" }));
    expect(useSetup.getState().open).toEqual({ card: "basket" });
    fireEvent.click(screen.getByRole("button", { name: "ORD-733" }));
    expect(useSetup.getState().open).toEqual({ card: "hours" });
    expect(screen.queryByRole("button", { name: "ORD-999" })).toBeNull();
  });

  it("passes words on, and says that it reads no files yet", async () => {
    show([line("doing", "", { pending: true })]);
    expect(screen.getByRole("status")).toHaveTextContent("Lead is reading it");
    say("Do the deposit first");
    await waitFor(() => expect(client.setupAsk).toHaveBeenCalledExactlyOnceWith("Do the deposit first"));
    fireEvent.click(screen.getByRole("button", { name: "Attach" }));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(told()).toHaveLength(1));
    expect(client.setupAsk).toHaveBeenCalledTimes(1);
  });

  it("says why it can't answer, but still takes the answer to its question", () => {
    useSetup.setState({ look: { agent: "Claude Code", agentInstalled: false } as SetupLook });
    show([]);
    const why = /^Claude Code is not installed here/;
    expect(screen.getByText(why)).toBeInTheDocument();
    act(() =>
      useSetup.setState({
        setup: plan({ talk: [line("lead:first", "What should come first?", { question: "first" })] }),
      }),
    );
    expect(screen.queryByText(why)).toBeNull();
  });
});
