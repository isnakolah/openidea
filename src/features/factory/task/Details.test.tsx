import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type {
  FactoryAction,
  FactorySnapshot,
  JiraActivity,
  JiraDossier,
  TaskCard,
  TaskDetail,
  TicketWork,
} from "@/platform/ipc";
import * as model from "../board/model";
import * as contributions from "@/workbench/contributions";
import { lateOrders, lateOrdersFailed, pullRequest } from "../sample/activity";
import { at, member } from "../sample/people";
import { CANCEL, EVENT, splitOrders, splitTasks } from "../sample/repos";
import { reposTaskScenes } from "../sample/scenes/reposTask";
import { card, decision, tableForTwo } from "../sample/table";
import { checksOf, detailOf } from "../sample/task-parts";
import { ticketScenes } from "../sample/ticket";
import { sheetOf } from "../sample/sheet";
import { setNow } from "../shared/format";
import { cardOfTicket } from "../shared/ticketSummary";
import { useFactory } from "../store";
import { activityOf, boxMounted, useActivity } from "./activityState";
import { Details } from "./Details";
import { forgetTickets } from "./jira";
import { forgetJiraHistory } from "./jiraHistory";
import type { PageOf } from "./pageOf";
import * as views from "./taskViews";
import * as tickets from "./ticket";
import { forgetWorkHistory } from "./workHistory";

const host = vi.hoisted(() => ({
  act: vi.fn(),
  snapshot: vi.fn(),
  ticket: vi.fn(),
  ticketHistory: vi.fn(),
  ticketWorkHistory: vi.fn(),
}));
vi.mock("../client", () => ({
  factoryClient: () => ({ ...host, workDiff: async () => ({ base: "", diff: "" }) }),
}));

let notify: ReturnType<typeof vi.fn>;
const offViews: (() => void)[] = [];

beforeEach(() => {
  setNow(at("15:05"));
  forgetTickets();
  forgetJiraHistory();
  forgetWorkHistory();
  host.ticket.mockRejectedValue(new Error("No Jira here"));
  host.ticketHistory.mockResolvedValue([]);
  host.ticketWorkHistory.mockResolvedValue({ commits: [], pullRequests: [], me: null, missing: null });
  host.snapshot.mockImplementation(async () => useFactory.getState().factory);
  vi.spyOn(actions, "executeAction").mockResolvedValue(true);
  notify = vi.fn();
  vi.spyOn(contributions, "notifications").mockReturnValue({ notify } as never);
  for (const id of ["changes", "checks", "flows", "usage"] as const)
    offViews.push(views.registerTaskSubView({ id, render: () => null }));
});
afterEach(() => {
  cleanup();
  for (const off of offViews.splice(0)) off();
  vi.restoreAllMocks();
  setNow(null);
  useFactory.setState(useFactory.getInitialState(), true);
  useActivity.setState(useActivity.getInitialState(), true);
});

const board = (cards: TaskCard[], over: Partial<FactorySnapshot> = {}) =>
  tableForTwo({ cards, setAside: [], decisions: [], ...over });

/** Draws the side, and waits for what it reads when it opens. */
async function show(page: PageOf, factory: FactorySnapshot, over = false) {
  useFactory.setState({ factory });
  const onClose = vi.fn();
  render(<Details page={page} over={over} onClose={onClose} />);
  await act(async () => {});
  return onClose;
}
const showTask = (detail: TaskDetail, over: Partial<FactorySnapshot> = {}) =>
  show({ kind: "task", detail }, board([detail.card], over));

const work = () => screen.getByRole("region", { name: "Where the work is" });
/** Every row with its mark and its words. */
const rows = () =>
  Object.fromEntries(
    [...work().querySelectorAll<HTMLElement>("[data-work]")].map((row) => [
      row.dataset.work,
      `${row.dataset.mark}: ${row.textContent}`,
    ]),
  );
const row = (id: string) => within(work().querySelector<HTMLElement>(`[data-work="${id}"]`)!);

const BY_PULL_REQUEST: Partial<FactorySnapshot> = {
  delegation: { ...tableForTwo().delegation, landing: { type: "pullRequest", target: null } },
};
const EVERY_ROW = ["branch", "changes", "commits", "checks", "flows", "pullRequest", "build", "merged"];

describe("where the work of a task is", () => {
  it("has no checks and no flows for a quick task, and counts the whole suite while it runs", async () => {
    const quick = { tokens: 64_000, cap: 150_000, suite: { done: 211, total: 312 }, workedMs: 0 };
    await showTask(detailOf(card(60, { state: "testing", candidate: "A", quick })));
    expect(Object.keys(rows())).toEqual(["branch", "changes", "commits", "build", "merged"]);
    expect(rows().build).toBe("now: Whole suiteRunning: 211 of 312");
    cleanup();
    // This runner prints nothing until it ends.
    await showTask(detailOf(card(60, { state: "testing", quick: { ...quick, suite: null } })));
    expect(rows().build).toBe("now: Whole suiteRunning");
  });

  it.each([
    ["1 of 312 tests fails with it in main. What now?", "bad: Whole suite1 of 312 fails"],
    ["3 of 312 tests fail with it in main. What now?", "bad: Whole suite3 of 312 fail"],
  ])("says how the suite ended a quick task: %s", async (question, text) => {
    const quick = { tokens: 64_000, cap: 150_000, suite: null, workedMs: 0 };
    const asked = decision("quick-suite-60-A", question, at("10:00"), { task: 60, kind: "stuck" });
    await showTask(detailOf(card(60, { state: "needsYou", quick }), { decisions: [asked] }));
    expect(rows().build).toBe(text);
  });

  it("has every row before anything began", async () => {
    await showTask(detailOf(card(60), { checks: checksOf(["It works", "It stays"]) }), BY_PULL_REQUEST);
    expect(rows()).toEqual({
      branch: "none: BranchNot created yet",
      changes: "none: ChangesNone yet",
      commits: "none: CommitsNone yet",
      checks: "none: ChecksNot run yet",
      flows: "none: FlowsNot run yet",
      pullRequest: "none: Pull requestNot open yet",
      build: "none: BuildRuns with the pull request",
      merged: "none: MergedNot yet",
    });
    expect(screen.getByText("Nobody yet")).toBeVisible();
  });

  it("speaks of no pull request where the factory merges the work itself", async () => {
    const task = detailOf(card(60), { checks: checksOf(["It works", "It stays"]) });
    await showTask(task);
    expect(Object.keys(rows())).toEqual(EVERY_ROW.filter((id) => id !== "pullRequest"));
    expect(rows().build).toBe("none: Whole suiteRuns before it lands");
    expect(rows().merged).toBe("none: In mainNot yet");
    expect(work()).not.toHaveTextContent(/pull request/i);
    cleanup();
    const landing = { version: 3, commit: "9ab10c2", branch: "main", suitePassed: 41, suiteTotal: 41 };
    const landed = { ...task, card: card(60, { state: "done" }), landing: landing as TaskDetail["landing"] };
    await showTask(landed);
    expect(rows()).toMatchObject({
      build: "ok: Whole suite41 pass",
      merged: "ok: In mainVersion 3",
    });
    cleanup();
    // No tests were counted: that is not said to have passed.
    const uncounted = { ...landing, suitePassed: null, suiteTotal: null };
    await showTask({ ...landed, landing: uncounted as TaskDetail["landing"] });
    expect(rows().build).toBe("none: Whole suiteNone");
  });

  it("waits for the checks while it is tested", async () => {
    const testing = detailOf(card(60, { state: "testing" }), { checks: checksOf(["It works", "It stays"]) });
    await showTask(testing, BY_PULL_REQUEST);
    expect(rows().checks).toBe("now: Checks0 of 2 run");
    expect(Object.keys(rows())).toEqual(EVERY_ROW);
  });

  it("lands on the branch it began on, or waits to start over from the new one", async () => {
    const next = { delegation: { ...tableForTwo().delegation, branch: "next" } };
    await showTask(detailOf(card(60)), next);
    expect(rows().merged).toBe("none: In nextNot yet");
    cleanup();
    await showTask(detailOf(card(60, { state: "building", fromBranch: "main" })), next);
    expect(rows().merged).toBe("none: In mainNot yet");
    cleanup();
    await showTask(detailOf(card(60, { state: "building", fromBranch: "main", startsOver: true })), next);
    expect(rows().merged).toBe("now: In mainStarts over from next when the turn ends");
  });

  it("is with the Committer while the files are sorted", async () => {
    const detail = { ...lateOrdersFailed(), sheet: sheetOf("work") };
    const members = [member("committer", null, { task: detail.card.id, state: "working" })];
    await showTask(detail, { members });
    expect(screen.queryByText("Nobody yet")).toBeNull();
    expect(screen.getAllByText(/Committer/).length).toBeGreaterThan(0);
  });

  it("says what failed", async () => {
    await showTask(lateOrdersFailed(), BY_PULL_REQUEST);
    expect(rows()).toMatchObject({
      changes: "ok: Changes3 files, +27 −2",
      commits: "ok: Commits2b90f3c",
      checks: "bad: Checks1 of 3 pass, 1 failed",
      flows: "bad: FlowsStep 4 failed",
      pullRequest: "none: Pull requestNot open yet",
    });
    expect(Object.keys(rows())).toEqual(EVERY_ROW);
  });

  it("counts the files that are sorted, then those in the commits, and leads to them with one link", async () => {
    const opened = vi.spyOn(views, "openTaskSubView").mockResolvedValue(undefined);
    await showTask({ ...lateOrdersFailed(), sheet: sheetOf("work") });
    expect(rows().changes).toMatch(/^now: Changes8 files, /);
    expect(rows().commits).toBe("now: CommitsSorting 8 files");
    cleanup();
    await showTask({ ...lateOrdersFailed(), sheet: sheetOf("left") });
    expect(rows()).toMatchObject({
      changes: "ok: Changes3 files, +27 −2",
      commits: "ok: Commits2 commits, 5 left out",
    });
    expect(row("commits").getAllByRole("button")).toHaveLength(1);
    fireEvent.click(row("commits").getByRole("button", { name: "2 commits, 5 left out" }));
    expect(opened).toHaveBeenCalledWith(52, "changes", undefined);
  });

  it("says who is waited for once the pull request is open", async () => {
    await showTask(lateOrders());
    expect(rows()).toMatchObject({
      checks: "ok: Checks3 of 3 pass",
      pullRequest: "now: Pull request8768No approvals",
      build: "ok: BuildValidation passed",
      merged: "you: MergedWaits for your answer",
    });
    expect(screen.getByText("You, to answer")).toBeVisible();
  });

  it("counts approvals only when it is known how many it takes", async () => {
    const open = (over: object) => {
      const { card: of, ...rest } = lateOrders();
      const pr = { ...pullRequest, approvals: 1, threads: 0, ...over };
      return { ...rest, card: { ...of, state: "review" as const, pullRequest: pr }, decisions: [] };
    };
    await showTask(open({ required: 2 }));
    expect(rows()).toMatchObject({
      pullRequest: "now: Pull request87681 of 2 approvals",
      merged: "now: MergedWaits for 1 approval",
    });
    cleanup();
    await showTask(open({ required: null, build: "running" }));
    expect(rows()).toMatchObject({
      pullRequest: "now: Pull request87681 approval",
      merged: "now: MergedWaits for the build",
    });
  });

  it("ends with the version it is in", async () => {
    const { card: of, ...rest } = lateOrders();
    const pr = { ...pullRequest, state: "merged" as const, approvals: 2 };
    const landing = { version: 8, commit: "9ab10c2", branch: "main", atMs: at("15:01"), candidate: "B" };
    await showTask({
      ...rest,
      card: { ...of, state: "done", pullRequest: pr },
      decisions: [],
      landing: landing as TaskDetail["landing"],
    });
    expect(rows()).toMatchObject({
      pullRequest: "ok: Pull request8768Merged",
      merged: "ok: MergedInto main, version 8",
    });
    expect(screen.getByText("Nobody, it is done")).toBeVisible();
  });

  it("promises nothing more for a task that ended without them", async () => {
    await showTask(detailOf(card(60, { state: "done" })), BY_PULL_REQUEST);
    expect(Object.keys(rows())).toEqual(EVERY_ROW);
    expect(rows()).toMatchObject({ branch: "none: BranchNone", merged: "none: MergedNone" });
  });

  it("opens the view a row is about", async () => {
    const open = vi.spyOn(views, "openTaskSubView").mockResolvedValue(undefined);
    await showTask(lateOrders());
    fireEvent.click(row("checks").getByRole("button", { name: "3 of 3 pass" }));
    expect(open).toHaveBeenLastCalledWith(52, "checks", undefined);
    fireEvent.click(row("commits").getByRole("button", { name: "7c1e04d" }));
    expect(actions.executeAction).toHaveBeenLastCalledWith("vcs.showCommit", "7c1e04d");
  });

  it("says when it began and what it took", async () => {
    const open = vi.spyOn(views, "openTaskSubView").mockResolvedValue(undefined);
    const rounds = [{ number: 1, askedMs: at("14:05"), asked: [] }] as unknown as TaskDetail["rounds"];
    await showTask({ ...detailOf(card(60, { state: "building", costUsd: 2.91 })), rounds });
    expect(screen.getByText("Today, 14:05")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "$2.91" }));
    expect(open).toHaveBeenLastCalledWith(60, "usage");
  });
});

it("counts what waits for the person when it is more than one thing, and lists it", async () => {
  const ask = (id: string) => decision(id, `${id}?`, at("15:00"), { task: 60, blocks: [60] });
  const detail = detailOf(card(60, { state: "needsYou" }));
  await showTask(detail, { decisions: [ask("One")] });
  expect(screen.queryByRole("button", { name: /wait for you$/ })).toBeNull();
  cleanup();
  await showTask(detail, { decisions: [ask("One"), ask("Two")] });
  fireEvent.click(screen.getByRole("button", { name: "2 things wait for you" }));
  const list = await screen.findByRole("dialog", { name: "Needs you" });
  expect(
    within(list)
      .getAllByRole("button")
      .map((b) => b.textContent),
  ).toEqual([expect.stringMatching(/^One\?/), expect.stringMatching(/^Two\?/)]);
});

describe("a ticket nobody on the team has", () => {
  const KEY = "ORD-806";
  let taken: { work: TicketWork; at: number } | null = null;

  /** Takes work off the ticket and puts it back, as the host does. */
  const answer = async (action: FactoryAction) => {
    const { factory } = useFactory.getState();
    const change = (edit: (work: TicketWork[]) => TicketWork[]) =>
      useFactory.setState({
        factory: {
          ...factory!,
          tickets: factory!.tickets!.map((n) => (n.key === KEY ? { ...n, work: edit([...(n.work ?? [])]) } : n)),
        },
      });
    if (action.type === "undoChange")
      change((all) => {
        const index = all.findIndex((w) => w.change === action.change);
        taken = { work: all[index]!, at: index };
        return all.toSpliced(index, 1);
      });
    if (action.type === "putBackWork") change((all) => all.toSpliced(taken!.at, 0, taken!.work));
    return { revision: 2, task: null, message: null, made: null, next: null, repeated: false };
  };

  const showTicket = async (over: Partial<JiraDossier> = {}) => {
    host.act.mockImplementation(answer);
    const scene = ticketScenes.TicketFollow!();
    const dossier = { ...scene.tickets![KEY]!, ...over };
    host.ticket.mockResolvedValue(dossier);
    const page: PageOf = { kind: "ticket", key: KEY, card: cardOfTicket(scene.factory!, KEY), dossier };
    await show(page, scene.factory!);
  };
  const card58 = () => cardOfTicket(ticketScenes.TicketFollow!().factory!, KEY)!;
  const off = (what: string) => row(what).getByRole("button", { name: /^Take the .* off ORD-806$/ });
  const kinds = () => [...work().querySelectorAll<HTMLElement>("[data-work]")].map((r) => r.dataset.work);

  it("shows a pull request only its history knows, in GitHub's words", async () => {
    const pr = {
      id: 36,
      title: "Refuse late orders",
      author: { id: "ida-holm", displayName: "Ida Holm", uniqueName: "" },
      sourceBranch: "feature/late",
      targetBranch: "main",
      status: "abandoned",
      isDraft: false,
      mergeStatus: null,
      createdAt: "2024-03-04T10:00:00Z",
      closedAt: "2024-03-05T10:00:00Z",
      reviewers: [],
      labels: [],
      webUrl: "https://github.com/example/orders/pull/36",
    };
    const votes = [-5, 10].map((vote, i) => ({ who: "Noor Bakr", vote, atMs: i }));
    const history = { commits: [], me: null, missing: null };
    const pullRequests = [{ host: "gitHub", mergedBy: null, pr, votes, threads: [] }];
    host.ticketWorkHistory.mockResolvedValue({ ...history, pullRequests });
    await showTicket();
    fireEvent.click(await row("pullRequest").findByRole("button", { name: "2 pull requests" }));
    const list = within(await screen.findByRole("dialog", { name: "2 pull requests" }));
    const old = list.getByRole("button", { name: /Refuse late orders/ });
    expect(old.dataset.tooltip).toContain("feature/late → main\n1 approval");
    expect(old.closest("li")).toHaveTextContent("Closed");
  });

  it("shows what was found for it, and that the team leaves it alone", async () => {
    await showTicket();
    expect(within(work()).getByText("Found by itself. The team does not work on it.")).toBeVisible();
    expect(kinds()).toEqual(["conversation", "branch", "commits", "pullRequest"]);
    expect(row("commits").getByRole("button", { name: "3 commits" })).toBeVisible();
    expect(row("pullRequest").getByRole("button", { name: "Pull request 8812" })).toBeVisible();
    expect(row("pullRequest").getByText("Draft")).toBeVisible();
    expect(screen.queryByText("Now with")).toBeNull();
  });

  it("counts several of a kind, and lists them newest first", async () => {
    await showTicket();
    const talk = (id: string, title: string, time: string): TicketWork => ({
      ...useFactory.getState().factory!.tickets!.find((n) => n.key === KEY)!.work![0]!,
      id: `conversation:${id}`,
      target: id,
      title,
      state: "resting",
      atMs: at(time),
      change: `found-${id}`,
    });
    act(() =>
      useFactory.setState((s) => ({
        factory: {
          ...s.factory!,
          tickets: s.factory!.tickets!.map((n) =>
            n.key === KEY ? { ...n, work: [talk("a", "Columns", "11:00"), talk("b", "Sums", "12:00")] } : n,
          ),
        },
      })),
    );
    fireEvent.click(row("conversation").getByRole("button", { name: "2 conversations" }));
    const list = within(await screen.findByRole("dialog", { name: "2 conversations" }));
    expect(list.getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Sums12:00", "Columns11:00"]);
    fireEvent.click(list.getAllByRole("button", { name: "Take the conversation off ORD-806" })[0]!);
    await waitFor(() => expect(row("conversation").getByRole("button", { name: "1 conversation" })).toBeVisible());
    expect(work()).toContainElement(document.activeElement as HTMLElement);
    fireEvent.click(row("conversation").getByRole("button", { name: "1 conversation" }));
    expect(actions.executeAction).toHaveBeenLastCalledWith("agents.openTask", "a");
  });

  it("takes the branch off, keeps the keyboard near, and puts it back", async () => {
    await showTicket();
    const cross = off("branch");
    expect(cross).toHaveAccessibleName("Take the branch off ORD-806");
    cross.focus();
    fireEvent.click(cross);
    await waitFor(() => expect(kinds()).toEqual(["conversation", "commits", "pullRequest"]));
    expect(off("commits")).toHaveFocus();
    const [said] = notify.mock.lastCall as [{ title: string; actions: { label: string; run: () => void }[] }];
    expect(said.title).toBe("Taken off ORD-806. It stays off unless new work names the ticket.");
    expect(said.actions[0]!.label).toBe("Undo");
    act(() => said.actions[0]!.run());
    await waitFor(() => expect(kinds()).toEqual(["conversation", "branch", "commits", "pullRequest"]));
    expect(host.act).toHaveBeenLastCalledWith({
      type: "putBackWork",
      task: cardOfTicket(useFactory.getState().factory!, KEY)!.id,
      work: "branch:feature/ORD-806-refund-report",
    });
  });

  it("gives the keyboard to the row before when the last one goes, and to the section after all", async () => {
    await showTicket();
    const press = async (what: string, left: number) => {
      const cross = off(what);
      cross.focus();
      fireEvent.click(cross);
      await waitFor(() => expect(work().querySelectorAll("[data-off]")).toHaveLength(left));
    };
    await press("pullRequest", 3);
    expect(off("commits")).toHaveFocus();
    await press("commits", 2);
    await press("branch", 1);
    await press("conversation", 0);
    expect(work()).toHaveFocus();
    // The board still knows of the pull request.
    expect(kinds()).toEqual(["pullRequest"]);
  });

  it("has the ticket's fields, and moves it where Jira lets it go", async () => {
    const move = vi.spyOn(tickets, "moveTicketTo").mockResolvedValue(undefined);
    await showTicket();
    const jira = within(screen.getByRole("region", { name: "In Jira" }));
    for (const field of ["Task", "Medium", "Sprint 31", "Ida Holm", "You"]) expect(jira.getByText(field)).toBeVisible();
    fireEvent.click(jira.getByRole("button", { name: "Status: In Progress" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "In Review" }));
    await waitFor(() => expect(move).toHaveBeenCalledWith(KEY, "12"));
  });

  it("leads to the box for a comment in Jira", async () => {
    const name = `Comment on ${KEY} in Jira, as you`;
    const comment = () => within(screen.getByRole("region", { name: "In Jira" })).getByRole("button", { name });
    await showTicket();
    const place = card58().id;
    const gone = boxMounted(place);
    fireEvent.click(comment());
    expect(activityOf(place).to).toBe("jira");
    expect(useActivity.getState().focus?.task).toBe(place);
    gone();
    cleanup();
    // Over the page the details go first, so that the box is in sight.
    const scene = ticketScenes.TicketFollow!();
    const page: PageOf = { kind: "ticket", key: KEY, card: cardOfTicket(scene.factory!, KEY), dossier: null };
    const onClose = await show(page, scene.factory!, true);
    fireEvent.click(comment());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("has no way to a comment where the factory only shows its record", async () => {
    const scene = ticketScenes.TicketFollow!();
    const page: PageOf = { kind: "ticket", key: KEY, card: cardOfTicket(scene.factory!, KEY), dossier: null };
    vi.spyOn(model, "isFixed").mockReturnValue(true);
    await show(page, scene.factory!);
    expect(screen.getByRole("region", { name: "In Jira" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Comment on/ })).toBeNull();
  });

  it("does not offer a move while Jira can't be read", async () => {
    await showTicket({ offline: "Jira does not answer" });
    expect(screen.queryByRole("button", { name: /^Status:/ })).toBeNull();
    expect(within(screen.getByRole("region", { name: "In Jira" })).getByText("In Progress")).toBeVisible();
  });

  it("speaks to the person of what Jira tells by the name it shows for them", async () => {
    const at0 = new Date(at("09:00")).toISOString();
    const assigned = { kind: "assignee", author: "Ida Holm", at: at0, from: null, to: "Dana", text: null, url: "" };
    host.ticketHistory.mockResolvedValue([assigned]);
    await showTicket();
    const history = within(screen.getByRole("region", { name: "History" }));
    const line = history.getByText(/^Assigned to/).closest("li")!;
    expect(line).toHaveTextContent("Assigned to you09:00");
    expect(line.dataset.tooltip).toMatch(/Assigned to you\nIda Holm, /);
  });

  it("opens what it is linked to", async () => {
    const open = vi.spyOn(tickets, "openTicket").mockResolvedValue(undefined);
    await showTicket();
    const linked = within(screen.getByRole("region", { name: "Linked" }));
    fireEvent.click(linked.getByRole("button", { name: /^Is blocked by.*ORD-820/ }));
    expect(open).toHaveBeenCalledWith("ORD-820");
  });
});

describe("the history", () => {
  const event = (minute: number): JiraActivity => ({
    kind: "priority",
    author: "Ida Holm",
    at: new Date(at(`13:0${minute}`)).toISOString(),
    from: "Low",
    to: `High ${minute}`,
    text: null,
    url: "https://jira.example.test/browse/ORD-733",
  });
  const detail = () => detailOf(card(60, { state: "building", ticket: "ORD-733" }));
  const history = () => screen.getByRole("region", { name: "History" });

  it("shows the last five, and the way to all of them", async () => {
    host.ticketHistory.mockResolvedValue([1, 2, 3, 4, 5, 6].map(event));
    await showTask(detail());
    expect(await within(history()).findAllByRole("listitem")).toHaveLength(5);
    expect(within(history()).getAllByRole("listitem")[0]).toHaveTextContent("Priority Low → High 613:06");
    fireEvent.click(within(history()).getByRole("button", { name: "Show All 6" }));
    expect(useActivity.getState().tasks[60]).toMatchObject({ tab: "history" });
  });

  it("says one past day once, and the time in each line", async () => {
    const day = (minute: number) => ({ ...event(minute), at: new Date(at(`13:0${minute}`, -1)).toISOString() });
    host.ticketHistory.mockResolvedValue([1, 2].map(day));
    await showTask(detail());
    const all = await within(history()).findAllByRole("listitem");
    expect(within(history()).getByRole("heading")).toHaveTextContent("Historyyesterday");
    expect(all.map((l) => l.querySelector("time")!.textContent)).toEqual(["13:02", "13:01"]);
  });

  it("offers no more than there is, and nothing at all when nothing happened", async () => {
    host.ticketHistory.mockResolvedValue([1, 2].map(event));
    await showTask(detail());
    expect(await within(history()).findAllByRole("listitem")).toHaveLength(2);
    expect(within(history()).queryByRole("button")).toBeNull();
    cleanup();
    await showTask(detailOf(card(61)));
    expect(screen.queryByRole("region", { name: "History" })).toBeNull();
  });

  it("says that Jira's part is missing", async () => {
    host.ticketHistory.mockRejectedValue(new Error("Jira does not answer"));
    await showTask(detail());
    expect(await screen.findByText("Jira can't be read right now. Its part of the history is missing.")).toBeVisible();
    expect(notify).not.toHaveBeenCalled();
  });
});

it("over the page takes the keyboard, and Escape closes it", async () => {
  const detail = detailOf(card(60));
  const page: PageOf = { kind: "task", detail };
  const close = await show(page, board([detail.card]), true);
  const side = screen.getByRole("complementary", { name: "Details" });
  expect(side).toHaveFocus();
  fireEvent.keyDown(side, { key: "Escape" });
  expect(close).toHaveBeenCalledTimes(1);
  cleanup();
  const beside = await show(page, board([detail.card]));
  fireEvent.keyDown(screen.getByRole("complementary", { name: "Details" }), { key: "Escape" });
  expect(beside).not.toHaveBeenCalled();
});

describe("the repository of a task", () => {
  const several = () => reposTaskScenes.ReposNew!();

  it("comes first and can be chosen until somebody began", async () => {
    const { factory, tasks } = several();
    await show({ kind: "task", detail: tasks![58]! }, factory!);
    expect(Object.keys(rows())).toEqual(["repository", ...EVERY_ROW]);
    expect(row("repository").getByRole("button", { name: "Repository: payments" })).toHaveAttribute(
      "aria-haspopup",
      "menu",
    );
  });

  it("only says where it is once somebody has it", async () => {
    const { factory, tasks } = several();
    const detail = tasks![58]!;
    const begun = {
      ...detail,
      card: { ...detail.card, state: "building" as const, people: ["Builder-1"], hold: null },
    };
    await show({ kind: "task", detail: begun }, factory!);
    expect(rows().repository).toBe("ok: Repositorypayments");
    expect(row("repository").queryByRole("button")).toBeNull();
  });
});

describe("a task with sub-tasks", () => {
  const page = (task: number) => ({ kind: "task" as const, detail: splitTasks()[task]! });

  it("has no branch, checks or pull request of its own", async () => {
    await show(page(CANCEL), splitOrders());
    expect(work()).toHaveTextContent("In its 3 sub-tasks, one repository each.");
    expect(work().querySelectorAll("[data-work]")).toHaveLength(0);
    expect(screen.getByText("In its sub-tasks")).toBeInTheDocument();
    expect(screen.queryByText("Sub-task of")).toBeNull();
  });

  it("is named first on the page of a sub-task, and opens from there", async () => {
    await show(page(EVENT), splitOrders());
    expect(screen.getByText("Sub-task of")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /ORD-820/ }));
    expect(actions.executeAction).toHaveBeenCalledWith("factory.task.open", expect.objectContaining({ task: CANCEL }));
    expect(work().querySelectorAll("[data-work]").length).toBeGreaterThan(0);
  });
});
