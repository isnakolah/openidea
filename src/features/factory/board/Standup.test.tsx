import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Decision, FactoryAction, FactoryReceipt, FactorySnapshot, Standup, StandupRange } from "@/platform/ipc";
import * as actions from "@/platform/actions";
import { standupScenes } from "../sample/scenes/standup";
import { applyStandup, dayBefore, openOn48, standup, standupOf } from "../sample/standup";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { StandupView } from "./Standup";
import { chipsOf, standupText, useStandup } from "./standupView";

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
const SENTENCE_48 = "Pages fit small phones: nothing scrolls sideways, buttons are big enough to tap";

describe("the page", () => {
  it("says when, by whom and what, then every task in its section", async () => {
    await show();
    expect(screen.getByText(/^Tuesday,? 22 December$/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Since yesterday, 09:15" })).toBeInTheDocument();
    expect(screen.getByText("Written by the Lead, 09:12")).toBeInTheDocument();
    expect(screen.getByText(/^Two things were released/)).toBeInTheDocument();
    const counts = screen
      .getAllByRole("region")
      .map((r) => [r.getAttribute("aria-label"), r.querySelectorAll("li").length]);
    expect(counts).toEqual([
      ["Done", 2],
      ["Moving", 4],
      ["Held up", 3],
      ["Next", 2],
    ]);
  });

  it("says where a task is and shows its facts", async () => {
    await show();
    expect(item(46).getByText("Released today, Version 7")).toBeInTheDocument();
    expect(item(46).getByText("8755 merged")).toBeInTheDocument();
    expect(item(46).getByText("6 files, +212 −148")).toBeInTheDocument();
    expect(item(41).getByText("Released yesterday, Version 6")).toBeInTheDocument();
    expect(item(48).getByText("8761, 2 comments open")).toBeInTheDocument();
    expect(item(45).getByText("worktree CRT-741, no pull request yet")).toBeInTheDocument();
    expect(item(50).getByText("stopped in worktree task-50")).toBeInTheDocument();
    expect(item(44).getByText("Sent back once")).toBeInTheDocument();
    expect(item(44).getByText("1 of 4 checks failed")).toBeInTheDocument();
    expect(item(47).getByText("After #52")).toBeInTheDocument();
    expect(item(45).getByText("Ask Noor Bakr")).toBeInTheDocument();
  });

  it("opens the task from its number and the ticket from its key", async () => {
    const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
    await show();
    await press("#52", item(52));
    expect(run).toHaveBeenLastCalledWith("factory.task.open", { task: 52 });
    await press("CRT-733", item(52));
    expect(run).toHaveBeenLastCalledWith("jira.ticket.open", expect.objectContaining({ key: "CRT-733" }));
  });

  it("has the question in place of where the task is, until it is answered", async () => {
    await show();
    expect(item(52).getByRole("button", { name: "Add opensAt to the refusal?" })).toBeInTheDocument();
    const decisions = factory.decisions.filter((d) => d.id !== "d52");
    act(() => useFactory.setState({ factory: { ...factory, decisions } }));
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
    expect(await screen.findByText(/^Monday,? 21 December$/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Ask About/ })).toBeNull();
    await press("Show Today");
    expect(await screen.findByText(/^Tuesday,? 22 December$/)).toBeInTheDocument();
  });

  it("changes nothing while the factory's computer is out of reach", async () => {
    factory = { ...factory, host: { ...factory.host, connected: false } };
    useFactory.setState({ factory });
    await show();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Write It Again" })).toBeDisabled();
  });
});

describe("asking", () => {
  it("puts the answer to a chip's question under its task, where it can be removed", async () => {
    await show();
    await press("What is still open on #48?");
    expect(sent()).toEqual([
      { type: "standupAsk", range: "lastWorkday", task: 48, section: null, text: "What is still open on #48?" },
    ]);
    expect(await item(48).findByText(/^Two comments from Noor Bakr/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "What is still open on #48?" })).toBeNull();
    await press("Remove", item(48));
    await waitFor(() => expect(item(48).queryByText(/^Two comments from Noor Bakr/)).toBeNull());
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
    expect(screen.getByRole("button", { name: "About #48" })).toBeInTheDocument();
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
    expect(screen.queryByRole("button", { name: "Make it shorter" })).toBeNull();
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
    expect(screen.getByRole("button", { name: "Show the detail again" })).toBeInTheDocument();
  });

  it("names who worked on each, and leaves them out again", async () => {
    await show();
    await press("Add who worked on each");
    expect(sent()).toEqual([{ type: "standupForm", section: null, short: null, people: true }]);
    await press("Leave out who worked on it");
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
  const form = ["Make it shorter", "Add who worked on each"];
  expect(labels(standup(), null)).toEqual(["What is still open on #48?", ...form]);
  expect(labels(standup(), { section: "held" })).toEqual(["What is still open on #44?", ...form]);
  expect(labels(standup({ notes: [openOn48] }), { section: "moving" })).toEqual(form);
  expect(labels(standup(), { task: 48 })).toEqual(["What is still open on #48?"]);
  expect(labels(standup(), { task: 46 })).toEqual([]);
});

describe("the copied text", () => {
  const small = (over: Partial<Standup> = {}) => {
    const s = standup();
    const pick = (id: string, task: number) => {
      const from = s.sections.find((x) => x.id === id)!;
      return { ...from, total: 1, items: from.items.filter((i) => i.task === task) };
    };
    return { ...s, summary: "One is done.", sections: [pick("done", 46), pick("moving", 52)], ...over };
  };

  it("is plain for a chat", () => {
    expect(standupText(small(), "text", true).replace("Tuesday 22", "Tuesday, 22")).toBe(`Standup, Tuesday, 22 December

One is done.

Done
- #46 Phone checkout takes three steps instead of five (Released today, Version 7)
  The checkout page was rebuilt for narrow screens: one column, and the Pay button stays in view.
  PR 8755 merged · 5 of 5 checks · 6 files, +212 −148

Moving
- #52 CRT-733 Orders placed after closing are refused, and the guest is told why (In review)
  It went back once: an order placed exactly at closing time still got through. That is fixed and has its own test.
  PR 8768, waits for a reviewer · 3 of 3 checks · 3 files, +27 −2
  Ask Ida Holm: Should the refusal also say when the shop opens again? It adds a field to the API, so it needs a yes.
`);
  });

  it("is Markdown for a ticket, with what was asked and in the form that was chosen", () => {
    const note = { ...openOn48, task: 46, question: "Is `Pay` done?", text: "Yes." };
    const form = { short: ["done" as const, "moving" as const], people: ["done" as const], wishes: [] };
    const text = standupText(small({ notes: [note], form }), "markdown", true);
    expect(text).toMatch(/^## Standup, Tuesday,? 22 December\n\nOne is done\.\n\n### Done {2}\n\n- #46 /);
    expect(text).toContain("- #46 **Phone checkout takes three steps instead of five** (Released today, Version 7)");
    expect(text).toContain("\n  Builder 1, Tester 1  \n  Is \\`Pay\\` done? Yes.\n");
    expect(text).toContain("- #52 [CRT-733](https://example.atlassian.net/browse/CRT-733) **Orders placed");
    expect(text).not.toContain("8755");
  });
});
