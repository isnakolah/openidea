import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Decision, FactoryAction, FactoryReceipt, FactorySnapshot, Standup, StandupRange } from "@/platform/ipc";
import * as actions from "@/platform/actions";
import { setLocale } from "@/platform/i18n";
import { standupScenes } from "../sample/scenes/standup";
import { applyStandup, dayBefore, openOn48, standup, standupOf } from "../sample/standup";
import { setNow } from "../shared/format";
import { notifications } from "@/workbench/contributions";
import { useFactory } from "../store";
import { StandupView } from "./Standup";
import { chipsOf, copyStandup, markOf, rangeText, standupText, useStandup, whereText } from "./standupView";

const copyText = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/ui", async (original) => ({ ...(await original<object>()), copyText }));
const host = vi.hoisted(() => ({ act: vi.fn(), standup: vi.fn(), snapshot: vi.fn(), task: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => host }));
vi.mock("../shared/NeedsBadge", () => ({
  NeedsBadge: ({ decision }: { decision: Decision }) => <button type="button">{decision.question}</button>,
}));

let standups: Standup[];
let factory: FactorySnapshot;
const fresh = useStandup.getInitialState();
const sent = () => host.act.mock.calls.map(([a]) => a as FactoryAction);

beforeEach(() => {
  factory = standupScenes.Standup!().factory!;
  standups = [standup(), dayBefore()];
  useStandup.setState(fresh, true);
  useFactory.setState({ factory });
  host.snapshot.mockImplementation(async () => factory);
  copyText.mockClear();
  host.standup
    .mockReset()
    .mockImplementation(async (range: StandupRange, day: string | null) => standupOf(standups, range, day));
  host.act.mockReset().mockImplementation(async (action: FactoryAction): Promise<FactoryReceipt> => {
    standups = applyStandup(standups, action);
    factory = { ...factory, revision: factory.revision + 1 };
    return { revision: factory.revision, task: null, message: null, made: null, next: null, repeated: false };
  });
});
afterEach(() => {
  setNow(null);
  vi.restoreAllMocks();
});

const show = async () => {
  render(<StandupView />);
  await screen.findByRole("heading", { name: "Standup" });
};
const press = async (name: string | RegExp, place: ReturnType<typeof within> = screen) => {
  const button = await place.findByRole("button", { name });
  await act(async () => fireEvent.click(button));
};
const item = (task: number) => within(document.querySelector<HTMLElement>(`[data-task="${task}"]`)!);
const section = (name: string) => within(screen.getByRole("region", { name }));
const box = () => screen.getByRole("textbox", { name: "Ask about the standup, or say what to change" });
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const send = () => press("Send");
/** The answer arrives: the question goes, and with the new reading the task moves again. */
const answer52 = () =>
  act(async () => {
    standups = applyStandup(standups, { type: "decide", decision: "d52" } as FactoryAction);
    const decisions = factory.decisions.filter((d) => d.id !== "d52");
    factory = { ...factory, revision: factory.revision + 1, decisions };
    useFactory.setState({ factory });
  });
const SENTENCE_48 = "Pages fit small phones: nothing scrolls sideways, buttons are big enough to tap";

describe("the page", () => {
  it("says when, by whom and what, then every task in its section", async () => {
    await show();
    expect(screen.getByText("Tuesday, 22 December")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Since yesterday, 09:15" })).toBeInTheDocument();
    expect(screen.getByText("Written by the Lead, 09:12")).toBeInTheDocument();
    expect(screen.getByText(/^Two things were released/)).toBeInTheDocument();
    const counts = screen
      .getAllByRole("region")
      .map((r) => [r.getAttribute("aria-label"), r.querySelectorAll("li").length]);
    expect(counts).toEqual([
      ["Done", 2],
      ["Moving", 3],
      ["Held up", 4],
      ["Next", 2],
    ]);
  });

  it("says where a task is and shows its facts", async () => {
    await show();
    expect(item(46).getByText("Released today, Version 7")).toBeInTheDocument();
    expect(item(46).getByText("8755 merged")).toBeInTheDocument();
    expect(item(46).getByText("6 files, +212 −148")).toBeInTheDocument();
    expect(item(41).getByText("Released yesterday, Version 6")).toBeInTheDocument();
    expect(item(41).getByText("4 API flows pass")).toBeInTheDocument();
    expect(item(48).getByText("8761, 2 comments open")).toBeInTheDocument();
    expect(item(45).getByText("worktree CRT-741, no pull request yet")).toBeInTheDocument();
    expect(item(50).getByText("stopped in worktree task-50")).toBeInTheDocument();
    expect(item(44).getByText("Testing, sent back once")).toBeInTheDocument();
    expect(item(44).getByText("1 of 4 checks failed")).toBeInTheDocument();
    expect(item(47).getByText("After CRT-733")).toBeInTheDocument();
    expect(item(45).getByText("Ask Noor Bakr")).toBeInTheDocument();
  });

  it("opens the task from its name, the ticket's key, which stands there once", async () => {
    const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
    await show();
    await press("CRT-733", item(52));
    expect(run).toHaveBeenLastCalledWith("factory.task.open", { task: 52 });
    expect(item(52).getAllByText("CRT-733")).toHaveLength(1);
    expect(item(52).queryByText("#52")).toBeNull();
    await press("#46", item(46));
    expect(run).toHaveBeenLastCalledWith("factory.task.open", { task: 46 });
    expect(document.body.textContent).not.toContain("#CRT");
  });

  it("names a task whose card is gone by the ticket the standup kept", async () => {
    factory = { ...factory, cards: factory.cards.filter((c) => c.id !== 52) };
    useFactory.setState({ factory });
    await show();
    expect(item(52).getByRole("button", { name: "CRT-733" })).toBeInTheDocument();
    expect(item(52).getByRole("button", { name: "Ask About CRT-733" })).toBeInTheDocument();
  });

  it("has the question in place of where the task is, until it is answered", async () => {
    await show();
    expect(item(52).getByRole("button", { name: "Add opensAt to the refusal?" })).toBeInTheDocument();
    await answer52();
    await waitFor(() => expect(section("Moving").getByText("CRT-733")).toBeInTheDocument());
    expect(item(52).queryByRole("button", { name: "Add opensAt to the refusal?" })).toBeNull();
    expect(item(52).getByText("In review")).toBeInTheDocument();
  });

  it("shows the plain facts when no Lead wrote it", async () => {
    standups = [standup({ writtenMs: null, summary: "Two things were released." })];
    await show();
    expect(screen.getByText("From the record")).toBeInTheDocument();
  });

  it("says why it could not be read, and tries again", async () => {
    host.standup.mockRejectedValueOnce(new Error("The host is away"));
    render(<StandupView />);
    expect(await screen.findByRole("alert")).toHaveTextContent("The host is away");
    await press("Try Again");
    expect(screen.getByRole("heading", { name: "Standup" })).toBeInTheDocument();
  });

  it("only shows an earlier day", async () => {
    await show();
    await act(async () => useStandup.setState({ day: "2026-12-21" }));
    expect(await screen.findByText("Monday, 21 December")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Ask About/ })).toBeNull();
    await press("Show Today");
    expect(await screen.findByText("Tuesday, 22 December")).toBeInTheDocument();
  });

  it("changes nothing while the factory's computer is out of reach", async () => {
    factory = { ...factory, host: { ...factory.host, connected: false } };
    useFactory.setState({ factory });
    await show();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Write the Standup Again" })).toBeDisabled();
    // Nothing newer than the last reading can be told.
    act(() => setNow(standup().atMs + 3_600_000));
    act(() => useFactory.setState({ factory: { ...factory } }));
    expect(screen.getByText("up to 15:06")).toBeInTheDocument();
  });

  it("says up to when it reaches, beside the button that has it written again", async () => {
    await show();
    const until = screen.getByText("up to 15:06");
    const again = within(until).getByRole("button", { name: "Write the Standup Again" });
    expect(again).toHaveAttribute("data-tooltip", expect.stringContaining("from the record as it is now"));
    await press("Write the Standup Again");
    expect(sent()).toEqual([{ type: "standupRefresh", range: "lastWorkday" }]);
    expect(await screen.findByText("Written by the Lead, 15:06")).toBeInTheDocument();
    // Time goes on, and with no change on the board it is still true.
    vi.useFakeTimers();
    try {
      cleanup();
      render(<StandupView />);
      act(() => {
        setNow(standup().atMs + 7 * 3_600_000);
        vi.advanceTimersByTime(30_000);
      });
      expect(screen.getByText("up to 16:12")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the focus on that button while the Lead writes, and asks once", async () => {
    standups = [standup({ writing: true })];
    await show();
    const again = screen.getByRole("button", { name: "Write the Standup Again" });
    again.focus();
    expect(again).toHaveFocus();
    await press("Write the Standup Again");
    expect(sent()).toEqual([]);
  });

  it("uses the names and marks of the cards and columns", async () => {
    await show();
    const mark = (task: number) =>
      document.querySelector(`[data-task="${task}"] [data-status]`)!.getAttribute("data-status");
    expect(item(45).getByText("Testing")).toBeInTheDocument();
    expect(item(49).getByText("Building")).toBeInTheDocument();
    expect(item(48).getByText("In review, changes asked")).toBeInTheDocument();
    expect([45, 49, 48, 52, 44, 46, 53].map(mark)).toEqual([
      "testing",
      "progress",
      "review",
      "needsYou",
      "failed",
      "done",
      "todo",
    ]);
    const of = standup().sections[1]!.items.find((i) => i.task === 49)!;
    expect([whereText({ ...of, place: "stopped" }), markOf({ ...of, place: "stopped" })]).toEqual(["Stuck", "stuck"]);
    expect(whereText({ ...of, place: "question" })).toBe("Needs you");
    // The Builder is at it again: its card stands under Building.
    expect(whereText({ ...of, place: "changesAsked" })).toBe("Building, changes asked");
    expect(whereText({ ...of, place: "sentBack", returns: 2 })).toBe("Building, sent back 2 times");
  });

  it("counts what waits for the person as the board does", async () => {
    await show();
    const waiting = factory.decisions.filter((d) => d.task !== null && d.state === "waiting").map((d) => d.task);
    const held = standup().sections.find((s) => s.id === "held")!;
    expect(held.items.filter((i) => i.place === "question").map((i) => i.task)).toEqual(
      expect.arrayContaining([50, 43, 52]),
    );
    expect(waiting).toEqual(expect.arrayContaining([50, 43, 52]));
    expect(screen.getByText(/three of those wait for you/)).toBeInTheDocument();
  });

  it("has icons with tooltips for copying it and for removing an answer", async () => {
    standups = [standup({ notes: [openOn48] })];
    await show();
    const remove = item(48).getByRole("button", { name: "Remove" });
    const copy = screen.getByRole("button", { name: "Copy the Standup as Text" });
    for (const button of [remove, copy]) {
      expect(button).toHaveTextContent("");
      expect(button).toHaveAttribute("data-tooltip", button.getAttribute("aria-label"));
    }
    await press("Copy the Standup as Text");
    await waitFor(() => expect(copyText).toHaveBeenCalledTimes(1));
  });

  it("takes a long branch name's middle and has the whole name in a tooltip, in the row and in the box", async () => {
    const scene = standupScenes.StandupLongName!();
    factory = scene.factory!;
    standups = scene.standups!;
    useFactory.setState({ factory });
    await show();
    const branch = factory.cards.find((c) => c.id === 49)!.own!.branch!;
    const name = item(49).getByRole("button", { name: branch });
    expect(name).toHaveAttribute("data-tooltip", `${branch}\nOpen the task`);
    expect([...name.querySelectorAll("span > span")].map((s) => s.textContent)).toEqual([
      branch.slice(0, -12),
      branch.slice(-12),
    ]);
    expect(item(46).getByRole("button", { name: "#46" })).toHaveAttribute("data-tooltip", "Open the task");
    await press(`Ask About ${branch}`, item(49));
    const chip = document.querySelector("[data-context]")!;
    // The chip never cuts a name; this one stands as its title, which gives way in its middle.
    expect(chip.querySelector("b")).toBeNull();
    expect(chip).toHaveTextContent(branch);
    expect(chip.querySelector("[data-tooltip]")).toHaveAttribute("data-tooltip", `${branch}\nWaiting list`);
  });

  it("does not cut what a task does", () => {
    const css = readFileSync("src/features/factory/board/standup.module.css", "utf8");
    const title = /^\.title \{([^}]*)\}/m.exec(css)![1]!;
    expect(title).toContain("white-space: normal");
    expect(title).not.toContain("ellipsis");
  });

  it("names the days of an earlier standup as they are seen today", async () => {
    await show();
    await act(async () => useStandup.setState({ day: "2026-12-21" }));
    expect(await screen.findByRole("button", { name: "Since Friday, 09:15" })).toBeInTheDocument();
    expect(screen.getByText("up to 09:14")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Write the Standup Again" })).toBeNull();
    const { sinceMs } = standup();
    expect(rangeText({ today: false, range: "today", sinceMs })).toBe("That day");
    expect(rangeText({ today: false, range: "lastWorkday", sinceMs })).toBe("Since yesterday, 09:15");
    expect(rangeText({ today: false, range: "monday", sinceMs: sinceMs - 9 * 86_400_000 })).toBe("Since 12 Dec, 09:15");
    const released = { ...standup().sections[0]!.items[0]!, placeMs: sinceMs };
    expect(whereText(released)).toBe("Released yesterday, Version 7");
  });
});

describe("the focus", () => {
  const focused = async (name: string, place: ReturnType<typeof within> = screen) => {
    const button = await place.findByRole("button", { name });
    button.focus();
    await act(async () => fireEvent.click(button));
    await waitFor(() => expect(button).not.toBeInTheDocument());
  };
  const sentence = (task: number, name: string | RegExp) => item(task).getByRole("button", { name });

  it("goes from a removed answer to its task, its section or the question's box", async () => {
    const at = (id: string, over: object) => ({ ...openOn48, id, ...over });
    standups = [
      standup({
        notes: [openOn48, at("n2", { task: null, section: "held" }), at("n3", { task: null, section: null })],
      }),
    ];
    await show();
    await focused("Remove", item(48));
    await waitFor(() => expect(sentence(48, SENTENCE_48)).toHaveFocus());
    await focused("Remove", section("Held up"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Ask About Held up" })).toHaveFocus());
    await focused("Remove");
    await waitFor(() => expect(box()).toHaveFocus());
  });

  it("goes from a wish to the one beside it, and from the last one to the question's box", async () => {
    standups = [standup({ form: { short: [], people: [], wishes: ["In Dutch", "No numbers"] } })];
    await show();
    await focused("Forget In Dutch");
    await waitFor(() => expect(screen.getByRole("button", { name: "Forget No numbers" })).toHaveFocus());
    await focused("Forget No numbers");
    await waitFor(() => expect(box()).toHaveFocus());
  });

  it("stays with what the standup covers after Show Today and Try Again", async () => {
    await show();
    await act(async () => useStandup.setState({ day: "2026-12-21" }));
    await focused("Show Today");
    const range = () => screen.getByRole("button", { name: "Since yesterday, 09:15" });
    expect(range()).toHaveFocus();
    host.standup.mockRejectedValueOnce(new Error("The host is away"));
    await act(async () => useStandup.setState({ range: "today" }));
    await focused("Try Again");
    await waitFor(() => expect(screen.getByRole("button", { name: "Today" })).toHaveFocus());
  });

  it("goes from an answered question to its task", async () => {
    await show();
    item(52).getByRole("button", { name: "Add opensAt to the refusal?" }).focus();
    await answer52();
    await waitFor(() => expect(section("Moving").getByText("CRT-733")).toBeInTheDocument());
    await waitFor(() => expect(sentence(52, /^Orders placed after closing/)).toHaveFocus());
  });

  it("is not taken from where the person went meanwhile", async () => {
    standups = [standup({ notes: [openOn48] })];
    await show();
    await press("Remove", item(48));
    await waitFor(() => expect(item(48).queryByRole("button", { name: "Remove" })).toBeNull());
    await new Promise((done) => setTimeout(done));
    expect(document.body).toHaveFocus();
  });
});

describe("asking", () => {
  it("can be done about every task, however little of it is shown", async () => {
    const keys: Record<number, string> = { 52: "CRT-733", 45: "CRT-741", 47: "CRT-719" };
    const all = [46, 41, 52, 48, 45, 49, 50, 43, 44, 53, 47];
    const about = (task: number) => item(task).getByRole("button", { name: `Ask About ${keys[task] ?? `#${task}`}` });
    await show();
    for (const task of all) expect(about(task)).toBeInTheDocument();
    await press("Make It Shorter");
    await waitFor(() => expect(item(46).queryByText("8755 merged")).toBeNull());
    for (const task of all) expect(about(task)).toBeInTheDocument();
  });

  it("puts the answer to a chip's question under its task, where it can be removed", async () => {
    await show();
    await press("What is still open on #48?");
    expect(sent()).toEqual([
      { type: "standupAsk", range: "lastWorkday", task: 48, section: null, text: "What is still open on #48?" },
    ]);
    expect(await item(48).findByText(/^Two comments from Noor Bakr/)).toBeInTheDocument();
    expect(item(48).getByText("You asked what is still open.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "What is still open on #48?" })).toBeNull();
    await press("Remove", item(48));
    await waitFor(() => expect(item(48).queryByText(/^Two comments from Noor Bakr/)).toBeNull());
  });

  it("shows a chip's question with the ticket's key and sends it with the number of the record", async () => {
    const s = standup();
    const sections = s.sections.map((x) => ({
      ...x,
      items: x.items.map((i) => (i.task === 52 ? { ...i, place: "changesAsked" as const } : i)),
    }));
    standups = [{ ...s, sections, notes: [openOn48] }];
    await show();
    await press("What is still open on CRT-733?");
    const text = "What is still open on #52?";
    expect(sent()).toEqual([{ type: "standupAsk", range: "lastWorkday", task: 52, section: null, text }]);
  });

  it("has the ticket's key in the question's box and in what waits for an answer", async () => {
    const pending = { message: "m1", task: null, section: null, question: "Is #52 late?", atMs: 0, blocked: null };
    standups = [standup({ pending: [pending] })];
    await show();
    expect(screen.getByText("Is CRT-733 late?")).toBeInTheDocument();
    await press("Ask About CRT-733", item(52));
    expect(document.querySelector("[data-context]")).toHaveTextContent("CRT-733 Refuse orders after closing");
    // Once in the box: the button for what the question is about is for the whole and its sections.
    expect(
      box()
        .closest("form")!
        .textContent!.match(/CRT-733/g),
    ).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /^About / })).toBeNull();
  });

  it("says the key once where the title has it too, and drops the task with Backspace in an empty box", async () => {
    const cards = factory.cards.map((c) => (c.id === 52 ? { ...c, title: "CRT-733: Refuse orders" } : c));
    act(() => useFactory.setState({ factory: { ...factory, cards } }));
    await show();
    await press("Ask About CRT-733", item(52));
    const chip = () => document.querySelector("[data-context]");
    expect(chip()!.textContent).toBe("CRT-733 Refuse orders");
    type("Is it late?");
    fireEvent.keyDown(box(), { key: "Backspace" });
    expect(chip()).not.toBeNull();
    type("");
    fireEvent.keyDown(box(), { key: "Backspace" });
    expect(chip()).toBeNull();
  });

  it("has one sign that it was asked: the line where the answer comes, brought into view", async () => {
    const notify = vi.spyOn(notifications(), "notify");
    const into = vi.fn(function (this: Element) {
      return this;
    });
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(into as never);
    const pending = { message: "m1", task: 48, section: null, question: "Is it late?", atMs: 0, blocked: null };
    host.act.mockImplementation(async (): Promise<FactoryReceipt> => {
      standups = [standup({ pending: [pending] })];
      factory = { ...factory, revision: factory.revision + 1 };
      return { revision: factory.revision, task: null, message: "m1", made: null, next: null, repeated: false };
    });
    await show();
    await press(SENTENCE_48, item(48));
    type("Is it late?");
    await send();
    const line = await item(48).findByText("The Lead is looking it up…");
    await waitFor(() => expect(into).toHaveBeenCalledTimes(1));
    expect((into.mock.results[0]!.value as Element).contains(line)).toBe(true);
    expect(notify).not.toHaveBeenCalled();
    expect(useStandup.getState().awaited).toBe(false);
  });

  it("does not scroll to what stood there before", async () => {
    const into = vi.spyOn(Element.prototype, "scrollIntoView");
    standups = [standup({ notes: [openOn48] })];
    await show();
    expect(into).not.toHaveBeenCalled();
  });

  it("sends with the key that sends, and begins a line with Shift", async () => {
    await show();
    type("What is late?\nAnd why?");
    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
    expect(sent()).toEqual([]);
    await act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
    expect(sent()).toEqual([expect.objectContaining({ type: "standupAsk", text: "What is late?\nAnd why?" })]);
  });

  it("asks about a section, and about the whole again", async () => {
    await show();
    await press("Ask About Moving");
    expect(screen.getByRole("button", { name: "About Moving" })).toBeInTheDocument();
    expect(box()).toHaveAttribute("placeholder", "Ask about Moving, or say what to change");
    await waitFor(() => expect(box()).toHaveFocus());
    await press("Ask About Moving");
    expect(screen.getByRole("button", { name: "About Whole standup" })).toBeInTheDocument();
  });

  it("takes a task into the question from its sentence, and out again", async () => {
    await show();
    const sentence = () => item(48).getByRole("button", { name: SENTENCE_48 });
    const context = () => document.querySelector("[data-context]");
    expect(sentence()).toHaveAttribute("aria-pressed", "false");

    await press(SENTENCE_48, item(48));
    expect(sentence()).toHaveAttribute("aria-pressed", "true");
    expect(context()).toHaveTextContent("#48 Narrow-screen fixes");
    expect(screen.queryByRole("button", { name: /^About / })).toBeNull();
    expect(box()).toHaveAttribute("placeholder", "Ask about it, or say what to change");
    await waitFor(() => expect(box()).toHaveFocus());

    await press(SENTENCE_48, item(48));
    expect(context()).toBeNull();
    expect(screen.getByRole("button", { name: "About Whole standup" })).toBeInTheDocument();

    await press("Ask About #48", item(48));
    await press("Take #48 Narrow-screen fixes out of the question");
    expect(context()).toBeNull();

    await press(SENTENCE_48, item(48));
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(context()).toBeNull();
  });

  it("sends what is typed with its scope", async () => {
    await show();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await press(SENTENCE_48, item(48));
    type("Who is on it? ");
    expect(screen.queryByRole("button", { name: "Make It Shorter" })).toBeNull();
    await send();
    expect(sent()).toEqual([
      { type: "standupAsk", range: "lastWorkday", task: 48, section: null, text: "Who is on it?" },
    ]);
    expect(box()).toHaveValue("");
  });

  it("keeps the words that were refused", async () => {
    await show();
    host.act.mockRejectedValueOnce(new Error("There is no Lead to ask."));
    type("What is late?");
    await send();
    await waitFor(() => expect(box()).toHaveValue("What is late?"));
  });

  it("makes one section shorter, also when that is typed", async () => {
    await show();
    await press("Ask About Done");
    type("make it shorter");
    await send();
    expect(sent()).toEqual([{ type: "standupForm", section: "done", short: true, people: null }]);
    await waitFor(() => expect(item(46).queryByText("8755 merged")).toBeNull());
    expect(item(48).getByText("8761, 2 comments open")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show the Detail Again" })).toBeInTheDocument();
  });

  it("names who worked on each, and leaves them out again", async () => {
    await show();
    await press("Add Who Worked on Each");
    expect(sent()).toEqual([{ type: "standupForm", section: null, short: null, people: true }]);
    await press("Leave Out Who Worked on It");
    expect(sent()[1]).toEqual({ type: "standupForm", section: null, short: null, people: false });
  });

  it("shows a question that waits, and why one was not answered", async () => {
    const pending = { message: "m1", task: 48, section: null, question: "Is it late?", atMs: 0, blocked: null };
    standups = [
      standup({
        pending: [pending, { ...pending, message: "m2", task: null, section: "held", blocked: "The Lead is away" }],
      }),
    ];
    await show();
    expect(item(48).getByText("The Lead is looking it up…")).toBeInTheDocument();
    expect(section("Held up").getByText("The Lead is away")).toBeInTheDocument();
  });

  it("lets a remembered wish go", async () => {
    standups = [standup({ form: { short: [], people: [], wishes: ["Say it in Dutch"] } })];
    await show();
    await press("Forget Say it in Dutch");
    expect(sent()).toEqual([{ type: "standupForget", wish: "Say it in Dutch" }]);
    await waitFor(() => expect(screen.queryByText("Say it in Dutch")).toBeNull());
  });
});

it("offers what fits: no question that was answered, no form for one task", () => {
  const labels = (s: Standup, scope: Parameters<typeof chipsOf>[1]) => chipsOf(s, scope).map((c) => c.label);
  const form = ["Make It Shorter", "Add Who Worked on Each"];
  expect(labels(standup(), null)).toEqual(["What is still open on #48?", ...form]);
  expect(labels(standup(), { section: "held" })).toEqual(["What is still open on #44?", ...form]);
  expect(labels(standup({ notes: [openOn48] }), { section: "moving" })).toEqual(form);
  expect(labels(standup(), { task: 48 })).toEqual(["What is still open on #48?"]);
  expect(labels(standup(), { task: 46 })).toEqual([]);
});

describe("the copied text", () => {
  it("is not an older standup when the present one could not be read", async () => {
    await show();
    host.standup.mockRejectedValueOnce(new Error("The host is away"));
    await copyStandup("text");
    expect(copyText).not.toHaveBeenCalled();
    await copyStandup("text");
    expect(copyText).toHaveBeenCalledTimes(1);
  });

  it("waits for a newer reading that overtook its own", async () => {
    await show();
    let answer = (_: Standup) => {};
    host.standup.mockImplementationOnce(() => new Promise((done) => (answer = done)));
    const copied = copyStandup("text");
    standups = [standup({ summary: "All is new." })];
    act(() => useStandup.setState({ range: "today" }));
    await waitFor(() => expect(screen.getByText("All is new.")).toBeInTheDocument());
    answer(standup({ summary: "All is old." }));
    await copied;
    expect(copyText).toHaveBeenCalledWith(expect.stringContaining("All is new."));
  });

  const small = (over: Partial<Standup> = {}) => {
    const s = standup();
    const pick = (id: string, task: number) => {
      const from = s.sections.find((x) => x.id === id)!;
      return { ...from, total: 1, items: from.items.filter((i) => i.task === task) };
    };
    return { ...s, summary: "One is done.", sections: [pick("done", 46), pick("held", 52)], ...over };
  };

  it("is plain for a chat", () => {
    expect(standupText(small(), "text", true)).toBe(`Standup, Tuesday, 22 December
Since yesterday, 09:15 · up to 09:12

One is done.

Done
- #46 Phone checkout takes three steps instead of five (Released today, Version 7)
  The checkout page was rebuilt for narrow screens: one column, and the Pay button stays in view.
  PR 8755 merged · 5 of 5 checks · 6 files, +212 −148

Held up
- CRT-733 Orders placed after closing are refused, and the guest is told why (Waits for an answer)
  It went back once: an order placed exactly at closing time still got through. That is fixed and has its own test.
  PR 8768, waits for a reviewer · 3 of 3 checks · 3 files, +27 −2
  Ask Ida Holm: Should the refusal also say when the shop opens again? It adds a field to the API, so it needs a yes.
`);
  });

  it("is Markdown for a ticket, with what was asked and in the form that was chosen", () => {
    const note = { ...openOn48, task: 46, question: "Is `Pay` done?", text: "Yes." };
    const form = { short: ["done" as const, "held" as const], people: ["done" as const], wishes: [] };
    const text = standupText(small({ notes: [note], form }), "markdown", true);
    expect(text).toMatch(
      /^## Standup, Tuesday, 22 December {2}\n\nSince yesterday, 09:15 · up to 09:12\n\nOne is done\.\n\n### Done {2}\n\n- #46 /,
    );
    expect(text).toContain("- #46 **Phone checkout takes three steps instead of five** (Released today, Version 7)");
    expect(text).toContain("\n  Builder 1, Tester 1  \n  Is \\`Pay\\` done? Yes.\n");
    expect(text).toContain("- [CRT-733](https://jira.example.org/browse/CRT-733) **Orders placed");
    expect(text).not.toContain("#52");
    expect(text).not.toContain("8755");
  });

  it("says the factory's own words in the person's language", async () => {
    const s = small();
    const sections = s.sections.map((x) => ({
      ...x,
      items: x.items.map((i) => ({ ...i, detail: "Starts as soon as there is room." })),
    }));
    await setLocale("zh");
    try {
      expect(standupText({ ...s, sections }, "text", true)).toContain("\n  有空位时立即开始。\n");
    } finally {
      await setLocale("en");
    }
  });

  it("names tasks in what the Lead wrote as well", () => {
    const text = standupText(small({ summary: "#52 waits for you, #46 is out." }), "text", true);
    expect(text).toContain("\nCRT-733 waits for you, #46 is out.\n");
  });
});
