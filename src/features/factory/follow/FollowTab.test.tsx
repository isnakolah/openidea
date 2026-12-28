import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FactorySnapshot, Member, ProjectInfo, TaskCard, WaitingStart } from "@/platform/ipc";
import { registerActions } from "@/platform/actions";
import { useProject } from "@/platform/project";
import { provideNotificationService } from "@/workbench/contributions";
import { offer, OLDER_ONLY } from "../sample/models";
import { lead, member } from "../sample/people";
import { card, decision, tableForTwo } from "../sample/table";
import { detailOf } from "../sample/task-parts";
import { forgetLeft } from "../shared/left";
import { setNow } from "../shared/format";
import { useModels } from "../shared/models";
import { useFactory } from "../store";
import { FollowTab } from "./FollowTab";
import { followInput, type Target } from "./kind";
import { follow, startFollowStore, useFollow } from "./store";
import { body, running, step } from "./testing";
import type { FollowEvent, WorkStep } from "./types";

const client = vi.hoisted(() => ({
  follow: vi.fn(),
  cancel: vi.fn(),
  steps: vi.fn(),
  step: vi.fn(),
  picture: vi.fn(),
}));
vi.mock("./client", async (real) => ({ ...(await real<object>()), followClient: () => client }));
const host = vi.hoisted(() => ({ act: vi.fn(), snapshot: vi.fn(), task: vi.fn(), models: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => host }));

const LATE: Target = { type: "task", task: 52 };
const builder = (over: Partial<Member> = {}) => member("builder", 5, { state: "working", task: 52, ...over });
const late = (over: Partial<TaskCard> = {}) =>
  card(52, {
    title: "Refuse orders after closing",
    ticket: "ORD-733",
    state: "building",
    people: ["Builder-5"],
    ...over,
  });
const factoryOf = (over: Partial<FactorySnapshot> = {}): FactorySnapshot => {
  const base = tableForTwo();
  return tableForTwo({
    cards: [late(), card(49, { title: "Waiting list", state: "building", people: ["Builder-1"] })],
    setAside: [],
    members: [lead, builder(), member("builder", 1, { state: "working", task: 49 })],
    decisions: [],
    modelTrouble: [],
    paused: false,
    ...over,
    usage: { ...base.usage, queue: [], ...over.usage },
  });
};

let tell: (event: FollowEvent) => void;
let stop: () => void;
let offActions: () => void;
const ran = vi.fn();
const notify = vi.fn();
const settle = () => act(async () => {});
const newer = (one: WorkStep) => act(() => tell({ type: "step", step: one }));
const upTo = (n: number) => Array.from({ length: n }, (_, i) => step(i + 1, i === n - 1 ? running : {}));

/** The tab with `steps` told, after the host answered. */
async function open(steps: WorkStep[] = upTo(3), over: Partial<FactorySnapshot> = {}, target: Target = LATE) {
  const factory = factoryOf(over);
  host.snapshot.mockResolvedValue(factory);
  useFactory.setState({ ...useFactory.getInitialState(), factory }, true);
  client.follow.mockImplementation((_: unknown, __: unknown, onEvent: typeof tell) => {
    tell = onEvent;
    onEvent(
      target.type === "everyone"
        ? { type: "now", steps }
        : { type: "steps", page: { steps, total: steps.length, more: false }, body: body("newest") },
    );
    return new Promise(() => {});
  });
  stop = startFollowStore();
  useFollow.setState({ target: null });
  follow(target);
  const shown = render(<FollowTab input={followInput(target)} />);
  await settle();
  return shown;
}
const tab = () => screen.getByRole("region", { name: "Follow" });
const press = (key: string, on: Element = tab()) => fireEvent.keyDown(on, { key });
const button = (name: string | RegExp) => screen.queryByRole("button", { name });
const noteBar = () => document.querySelector("[data-follow-note-bar]");

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  forgetLeft();
  setNow(60_000);
  host.act.mockResolvedValue({ revision: 2, task: null });
  host.task.mockImplementation(async (id: number) => detailOf(late({ id }), {}));
  host.models.mockResolvedValue([offer(OLDER_ONLY)]);
  client.step.mockImplementation(async (_: unknown, id: number) => body(`output ${id}`));
  provideNotificationService({ notify } as never);
  useProject.setState({ project: { root: "/work/orders", name: "orders" } as ProjectInfo });
  offActions = registerActions(
    ["factory.board.open", "factory.resume", "factory.limits.open", "factory.starts.now", "factory.task.restart"].map(
      (id) => ({ id, title: id, run: ({ arg }) => ran(id, arg) }),
    ),
  );
});
afterEach(() => {
  cleanup();
  stop?.();
  offActions();
  setNow(null);
  useFollow.setState(useFollow.getInitialState(), true);
  useFactory.setState(useFactory.getInitialState(), true);
  useProject.setState({ project: null });
});

describe("controls", () => {
  it("lets the person write to the Builder and stop them", async () => {
    await open();
    expect(button("Write to the Builder 5")).toBeInTheDocument();
    fireEvent.click(button("Stop at Its Next Step")!);
    expect(host.act).toHaveBeenCalledWith({ type: "holdMember", member: "Builder-5", hold: true });
    await settle();
  });

  it("does not stop the Committer or the Lead, who have nothing to stop", async () => {
    await open([step(1, { member: "Committer", role: "committer", ...running })], {
      members: [lead, member("committer", null, { state: "working", task: 52 })],
    });
    expect(button("Write to the Committer")).toBeInTheDocument();
    expect(button("Stop at Its Next Step")).toBeNull();
    cleanup();
    stop();
    await open([step(1, { task: null, member: "Lead", role: "lead", ...running })], {}, { type: "lead" });
    expect(button("Write to the Lead")).toBeInTheDocument();
    expect(button("Stop at Its Next Step")).toBeNull();
    expect(button("Show Changes So Far")).toBeNull();
  });

  it("changes nothing in a task that is done", async () => {
    await open([step(1)], { cards: [late({ state: "done" })], members: [lead] });
    expect(button(/^Write to/)).toBeNull();
    expect(button("Stop at Its Next Step")).toBeNull();
    expect(button("Show Changes So Far")).toBeInTheDocument();
  });
});

describe("the one line over the picture", () => {
  it("is not there while the work goes on", async () => {
    await open();
    expect(noteBar()).toBeNull();
  });

  it("tells of a hand-over", async () => {
    await open([step(1), step(2, { member: "Tester-2", role: "tester", ...running })]);
    expect(noteBar()).toHaveTextContent("Builder 5 → Tester 2");
  });

  it("gives back who was stopped", async () => {
    await open(upTo(2), { members: [lead, builder({ state: "paused" })] });
    expect(noteBar()).toHaveTextContent("The Builder stopped after this step.");
    fireEvent.click(within(noteBar() as HTMLElement).getByRole("button", { name: "Hand It Back" }));
    expect(host.act).toHaveBeenCalledWith({ type: "holdMember", member: "Builder-5", hold: false });
    await settle();
  });

  it("goes on with a paused factory", async () => {
    await open(upTo(2), { paused: true });
    fireEvent.click(within(noteBar() as HTMLElement).getByRole("button", { name: "Resume" }));
    expect(ran).toHaveBeenCalledWith("factory.resume", undefined);
    await settle();
  });

  it("says what a start waits for, and how many are ahead", async () => {
    const wait = (task: number, id: string): WaitingStart => ({
      kind: "check",
      task,
      member: null,
      what: null,
      reason: "memory",
      text: "Waits for memory",
      sinceMs: 1_000,
      id,
      state: "held",
    });
    const { usage } = tableForTwo();
    await open(upTo(2), { usage: { ...usage, queue: [wait(49, "a"), wait(52, "b")] } });
    expect(noteBar()).toHaveTextContent("Waits for memory. 1 start is ahead of it.");
    fireEvent.click(button("Go On Now")!);
    expect(ran).toHaveBeenCalledWith("factory.starts.now", expect.objectContaining({ id: "b" }));
    await settle();
  });

  it("goes on with a model that is allowed", async () => {
    useModels.setState({ offers: [offer(OLDER_ONLY)] });
    await open(upTo(2), {
      members: [lead, builder({ state: "notAnswering" })],
      modelTrouble: [{ role: "builder", model: "Sonnet 5.6", instead: null, sinceMs: 0 }],
    });
    expect(noteBar()).toHaveTextContent("Sonnet 5.6 is not allowed here.");
    fireEvent.click(screen.getByRole("button", { name: /^Go On With / }));
    expect(host.act).toHaveBeenCalledWith(expect.objectContaining({ type: "setModel", member: "Builder-5" }));
    await settle();
  });

  it("starts somebody again who does not answer", async () => {
    await open(upTo(2), { members: [lead, builder({ state: "notAnswering" })] });
    expect(noteBar()).toHaveTextContent("The Builder does not answer.");
    fireEvent.click(button("Restart It Now")!);
    expect(ran).toHaveBeenCalledWith("factory.task.restart", { task: 52 });
    await settle();
  });

  it("answers a question where one sees what it is about", async () => {
    const asked = decision("q", "Add opensAt?", 1_000, {
      task: 52,
      state: "waiting",
      options: [
        { id: "no", label: "Keep As Is", detail: null, recommended: false },
        { id: "add", label: "Add It", detail: null, recommended: true },
      ],
    });
    await open(upTo(2), { decisions: [asked] });
    const question = screen.getByRole("region", { name: "Question" });
    expect(
      within(question)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Add It", "Keep As Is"]);
    fireEvent.click(within(question).getByRole("button", { name: "Add It" }));
    expect(host.act).toHaveBeenCalledWith(expect.objectContaining({ type: "decide", decision: "q", option: "add" }));
    await settle();
  });
});

describe("keys", () => {
  it("turn the steps, hold and catch up", async () => {
    await open();
    press("ArrowLeft");
    expect(useFollow.getState().at).toBe(2);
    // The newest one is Live again.
    press("ArrowRight");
    expect(useFollow.getState().at).toBeNull();
    press("ArrowLeft");
    press("End");
    expect(useFollow.getState().at).toBeNull();
    press(" ");
    expect(useFollow.getState().at).toBe(3);
    press(" ");
    expect(useFollow.getState().at).toBeNull();
  });

  it("choose whom to follow by number, and everyone", async () => {
    await open();
    const other = document.querySelector<HTMLElement>('[data-follow-face="49"]')!;
    press(other.getAttribute("data-tooltip-shortcut") ?? "2");
    expect(useFollow.getState().target).toEqual({ type: "task", task: 49 });
    press("0");
    expect(useFollow.getState().target).toEqual({ type: "everyone" });
    await settle();
  });

  it("do nothing while the person writes, but Escape closes the box and then goes back", async () => {
    await open();
    press("m");
    const field = await screen.findByRole("textbox", { name: "Write to the Builder 5" });
    expect(field).toHaveFocus();
    for (const key of ["ArrowLeft", "End", " ", "2", "0", "m"]) press(key, field);
    expect(useFollow.getState()).toMatchObject({ at: null, target: LATE });
    press("Escape", field);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(button("Write to the Builder 5")).toHaveFocus();
    expect(ran).not.toHaveBeenCalled();
    press("Escape");
    await settle();
    expect(ran).toHaveBeenCalledWith("factory.board.open", undefined);
    expect(useFollow.getState().target).toEqual(LATE);
  });
});

describe("somebody who reads or writes", () => {
  it("keeps the focus and the caret while steps come", async () => {
    await open();
    press("m");
    const field = await screen.findByRole<HTMLInputElement>("textbox");
    fireEvent.change(field, { target: { value: "One place, please" } });
    field.setSelectionRange(4, 4);
    for (const id of [4, 5, 6]) newer(step(id, running));
    expect(field).toHaveFocus();
    expect(field).toHaveValue("One place, please");
    expect(field.selectionStart).toBe(4);
  });

  it("has the picture stand still when it is held, and is told what is new", async () => {
    await open();
    press(" ");
    const stage = document.querySelector("[data-follow-stage]")!;
    for (const id of [4, 5]) newer(step(id));
    expect(document.querySelector("[data-follow-stage]")).toBe(stage);
    expect(stage).toHaveAttribute("data-follow-stage", "3");
    expect(screen.getByText("2 new")).toBeInTheDocument();
    fireEvent.click(button("Catch Up")!);
    await waitFor(() =>
      expect(document.querySelector("[data-follow-stage]")).toHaveAttribute("data-follow-stage", "5"),
    );
  });

  it("gets no focus from a step that comes", async () => {
    render(<input aria-label="Elsewhere" />);
    screen.getByRole("textbox", { name: "Elsewhere" }).focus();
    await open();
    newer(step(4, running));
    expect(screen.getByRole("textbox", { name: "Elsewhere" })).toHaveFocus();
  });
});

it("sends the words to who works, and closes the box", async () => {
  await open();
  press("m");
  const field = await screen.findByRole("textbox");
  fireEvent.change(field, { target: { value: "One place" } });
  fireEvent.submit(field.closest("form")!);
  await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
  expect(host.act).toHaveBeenCalledWith(
    expect.objectContaining({ type: "post", task: 52, text: "@Builder-5 One place" }),
  );
});

it("tells what happened while the person was away, once", async () => {
  await open(upTo(9));
  act(() => useFollow.setState({ at: 3, shown: 3, seen: 3, seenMs: 60_000 - 25 * 60_000 }));
  const away = screen.getByRole("region", { name: /^While you were away/ });
  expect(within(away).getAllByRole("listitem").length).toBeLessThanOrEqual(4);
  fireEvent.click(within(away).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("region", { name: /^While you were away/ })).toBeNull();
});

describe("everyone", () => {
  it("has a row for each at work, and goes to one", async () => {
    await open([step(3, running), step(4, { task: 49, member: "Builder-1", ...running })], {}, { type: "everyone" });
    const rows = [...document.querySelectorAll<HTMLElement>("[data-follow-row]")];
    expect(rows.map((r) => r.dataset.followRow)).toEqual(expect.arrayContaining(["52", "49"]));
    press("ArrowDown");
    expect(rows[0]!.querySelector("[data-follow-open]")).toHaveFocus();
    fireEvent.click(document.querySelector('[data-follow-row="49"] [data-follow-open]')!);
    expect(useFollow.getState().target).toEqual({ type: "task", task: 49 });
    await settle();
  });

  it("says that nobody works, and what is next", async () => {
    await open(
      [],
      { cards: [card(53, { title: "Staff view", next: true })], members: [{ ...lead, state: "idle" }] },
      { type: "everyone" },
    );
    expect(screen.getByRole("heading", { name: "Nobody is working right now" })).toBeInTheDocument();
    expect(button("Open #53")).toBeInTheDocument();
  });
});
