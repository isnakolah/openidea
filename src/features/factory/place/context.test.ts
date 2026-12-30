import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorInput } from "@/workbench/contributions";
import { askLeadAbout } from "../board/leadAsk";
import { at, lead, member } from "../sample/people";
import { draftedReview } from "../sample/review";
import { card, tableForTwo } from "../sample/table";
import { setNow } from "../shared/format";
import type { RepositorySummary } from "../shared/repositoryTypes";
import { useFactory } from "../store";
import { aboutOf, chooseTask, dropPage, emptyBox, pageOf, useBox, usePage } from "./context";

const shell = vi.hoisted(() => ({
  picked: null as string | null,
  active: null as unknown,
  pick: vi.fn(),
  show: vi.fn(),
  write: vi.fn(),
}));
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  conversationRow: (key: string) => (key === "session:own" ? key : "lead"),
  pickedAgent: () => shell.picked,
  pickAgent: shell.pick,
  writeInTalk: shell.write,
  toolWindowService: () => ({ show: shell.show }),
  maybeEditorService: () => ({ activeInput: () => shell.active }),
}));

const factory = {
  ...tableForTwo(),
  cards: [
    card(52, { title: "Refuse orders" }),
    card(60, {
      title: "Late orders",
      mirror: {
        kind: "assigned",
        key: "ORD-740",
        status: "To Do",
        category: null,
        issueType: null,
        assignee: null,
        updated: null,
        pullRequests: [],
      },
    }),
  ],
  members: [lead, member("builder", 1, { task: 52, worktree: "/work/ORD-733" })],
};
const taskPage = (task: number): EditorInput => ({
  kind: "factory.task",
  key: `t${task}`,
  data: { task, view: "place" },
});

beforeEach(() => {
  vi.clearAllMocks();
  setNow(at("15:07"));
  emptyBox();
  shell.picked = "task:52";
  shell.active = null;
  useFactory.setState({ ...useFactory.getInitialState(), factory }, true);
});

describe("the page the person looks at", () => {
  it("is the task, the ticket or the file, and nothing on the board", () => {
    expect(pageOf(taskPage(52), factory)).toMatchObject({ label: "#52 Refuse orders", task: 52, ticket: null });
    const keyed = { ...factory, cards: [card(52, { title: "Refuse orders", ticket: "ORD-733" })] };
    expect(pageOf(taskPage(52), keyed)).toMatchObject({ label: "ORD-733 Refuse orders", task: 52, ticket: "ORD-733" });
    expect(pageOf(taskPage(60), factory)).toMatchObject({ label: "ORD-740 Late orders", ticket: "ORD-740" });
    expect(pageOf({ kind: "file", key: "f", path: "/app/src/a.ts" }, factory, [], "/app")).toEqual({
      place: "/app/src/a.ts",
      label: "a.ts",
      task: null,
      ticket: null,
      file: "src/a.ts",
    });
    expect(pageOf({ kind: "factory.board", key: "b" }, factory)).toBeNull();
  });

  it("says which other repository a file is in", () => {
    const repository = (id: string, root: string, home = false) =>
      ({ id, name: id, root, home, worktrees: `${root}.worktrees` }) as RepositorySummary;
    const several = {
      ...factory,
      repositories: [repository("home", "/dev/orders", true), repository("payments", "/dev/payments")],
      members: [member("builder", 1, { task: 52, worktree: "/dev/payments.worktrees/ORD-733" })],
    };
    const label = (path: string) => pageOf({ kind: "file", key: "f", path }, several, [], "/dev/orders")?.label;
    expect(label("/dev/payments.worktrees/ORD-733/src/a.cs")).toBe("a.cs, in worktree ORD-733 of payments");
    expect(label("/dev/payments/src/a.cs")).toBe("a.cs, in payments");
    expect(label("/dev/orders/src/a.cs")).toBe("a.cs");
  });

  it("says whose worktree a file is in", () => {
    const file = { kind: "file", key: "f", path: "/work/ORD-733/src/OrderService.cs" };
    expect(pageOf(file, factory, [], "/app")).toEqual({
      place: "/work/ORD-733/src/OrderService.cs",
      label: "OrderService.cs, in worktree ORD-733",
      task: 52,
      ticket: null,
      file: "src/OrderService.cs",
    });
  });

  it("is the view of a task or of the work, in its own words once it has some", () => {
    const changes: EditorInput = { kind: "factory.task", key: "c", data: { task: 52, view: "changes" } };
    expect(pageOf(changes, factory)).toMatchObject({ label: "Changes of #52", task: 52 });
    const keyed = { ...factory, cards: [card(52, { ticket: "ORD-733" })] };
    expect(pageOf(changes, keyed)).toMatchObject({ label: "Changes of ORD-733", task: 52 });
    const words = { "task:52:changes": "Changes, Shop.cs", "work:standup": "Standup, yesterday" };
    expect(pageOf(changes, factory, [], "", { words })).toMatchObject({ label: "Changes, Shop.cs", task: 52 });
    const work = { kind: "factory.board", key: "b" };
    expect(pageOf(work, factory, [], "", { view: "standup" })).toMatchObject({ label: "Standup", task: null });
    expect(pageOf(work, factory, [], "", { view: "standup", words })).toMatchObject({ label: "Standup, yesterday" });
  });

  it("is the section of the Factory view, and only Health goes with the message as such", () => {
    const work = { kind: "factory.board", key: "b" };
    const health = pageOf(work, factory, [], "", { view: "health", section: "health" });
    expect(health).toMatchObject({ label: "Health", task: null });
    const nothing = { task: null, ticket: null, file: null, quote: null };
    expect(aboutOf(health, null)).toEqual({ ...nothing, label: "Health", place: "health" });
    const limits = pageOf(work, factory, [], "", { view: "health", section: "limits" });
    expect(aboutOf(limits, null)).toEqual({ ...nothing, label: "Limits and use" });
    expect(limits?.place).not.toBe(health?.place);
    const repos = pageOf(work, factory, [], "", { view: "health", section: "repos" });
    expect(aboutOf(repos, null)).toEqual({ ...nothing, label: "Repositories" });
  });

  it("is a ticket without a card by its key, and by its title once that is read", () => {
    const ticket: EditorInput = { kind: "factory.ticket", key: "k", data: { key: "ORD-733" } };
    expect(pageOf(ticket, factory)).toMatchObject({ label: "ORD-733", ticket: "ORD-733", task: null });
    const words = { "ticket:ORD-733": "ORD-733 Late orders" };
    expect(pageOf(ticket, factory, [], "", { words })).toMatchObject({ label: "ORD-733 Late orders" });
    const twice = { "ticket:ORD-733": "ORD-733 ORD-733: Late orders" };
    expect(pageOf(ticket, factory, [], "", { words: twice })).toMatchObject({ label: "ORD-733 Late orders" });
  });

  it("says a key once where the title of the task has it too", () => {
    const keyed = { ...factory, cards: [card(52, { title: "[ORD-733] Refuse orders", ticket: "ORD-733" })] };
    expect(pageOf(taskPage(52), keyed)).toMatchObject({ label: "ORD-733 Refuse orders" });
  });

  it("is a review by its pull request", () => {
    const { card: review } = draftedReview();
    expect(pageOf(taskPage(review.id), { ...factory, cards: [review] })).toMatchObject({
      label: `Pull request ${review.review!.pullRequest}, ${review.title}`,
      task: review.id,
    });
  });

  it("comes back after it was left out, once another page was looked at", () => {
    shell.active = taskPage(52);
    const { result, rerender } = renderHook(() => usePage(factory, ""));
    act(() => dropPage(result.current!));
    expect(result.current).toBeNull();
    expect(shell.write).toHaveBeenCalledWith("factory:table-for-two:lead");
    shell.active = taskPage(60);
    rerender();
    expect(result.current).toMatchObject({ task: 60 });
    shell.active = taskPage(52);
    rerender();
    expect(result.current).toMatchObject({ task: 52 });
  });

  it("gives way to a task chosen for this message", () => {
    chooseTask(52);
    expect(useBox.getState().task).toBe(52);
    shell.active = taskPage(52);
    chooseTask(52);
    expect(useBox.getState().task).toBeNull();
  });
});

describe("asking about something", () => {
  it("opens the Lead's window with the quote over the box, and the caret in it", () => {
    askLeadAbout({ label: "Ida Holm in ORD-733", text: "When do they open?", task: 52 });
    expect(shell.show).toHaveBeenCalledWith("agents", false);
    expect(shell.write).toHaveBeenCalledWith("factory:table-for-two:lead", "");
    const { quote } = useBox.getState();
    expect(aboutOf(null, quote)).toEqual({
      label: "",
      task: null,
      ticket: null,
      file: null,
      quote: { label: "Ida Holm in ORD-733", text: "When do they open?", task: 52 },
    });
  });

  it("leaves the picked task picked, and comes from a session of one's own to the Lead", () => {
    askLeadAbout({ label: "a", text: "b" });
    expect(shell.pick).toHaveBeenLastCalledWith("task:52", { quiet: true });
    expect(useBox.getState().quote).toEqual({ label: "a", text: "b", task: null });
    shell.picked = "session:own";
    askLeadAbout({ label: "a", text: "b" });
    expect(shell.pick).toHaveBeenLastCalledWith("lead", { quiet: true });
  });
});
