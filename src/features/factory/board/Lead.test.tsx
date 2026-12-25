import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FactoryAction, FactorySnapshot, Meter, Setup } from "@/platform/ipc";
import { registerAction } from "@/platform/actions";
import { useProject } from "@/platform/project";
import {
  provideNotificationService,
  provideTalk,
  provideToolWindowService,
  type TalkProps,
} from "@/workbench/contributions";
import { emptyBox, useBox } from "../place/context";
import { sampleClient } from "../sample/client";
import { at, lead } from "../sample/people";
import { setScene } from "../sample/scene";
import { card, leadChange, tableForTwo } from "../sample/table";
import { delivery, say } from "../sample/task-parts";
import { setNow } from "../shared/format";
import { useSetup } from "../setup/store";
import { useFactory } from "../store";
import { LeadHeader, LeadPanel, LeadTitle } from "./Lead";
import { FactoryAttention } from "./Status";
import { viewOf } from "./view";

const health = vi.hoisted(() => ({ now: null as unknown, page: vi.fn() }));
vi.mock("../manage/health/state", () => ({
  useHealth: () => ({ health: health.now, error: null, reload: () => {} }),
  useHealthPage: { setState: health.page },
}));
vi.mock("../setup/plan/PlanLead", () => ({ PlanLead: ({ setup }: { setup: Setup }) => <p>Plan of {setup.id}</p> }));

/** The chat with only what the factory gives it. */
function Talk({ lines, above, dock, news, after, placeholder, send }: TalkProps) {
  const [text, setText] = useState("");
  return (
    <>
      {lines.map((l) => (
        <div key={l.id}>{l.kind === "answered" ? `${l.question} ${l.answer}` : l.node}</div>
      ))}
      {news?.node}
      {after}
      {dock}
      {above}
      <input aria-label="Message" placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" onClick={() => void send({ text, files: [], images: [] })}>
        Send
      </button>
    </>
  );
}

let stop = () => {};
const write = vi.fn();
function show(over: Partial<FactorySnapshot> = {}) {
  setNow(at("15:07"));
  const factory = tableForTwo({ decisions: [], ...over });
  setScene({ factory, retros: [] });
  useFactory.setState({ ...useFactory.getInitialState(), factory }, true);
  stop = provideTalk({ Talk, write });
  render(
    <>
      <LeadTitle />
      <LeadPanel />
    </>,
  );
}

afterEach(() => {
  cleanup();
  stop();
  setScene(null);
  setNow(null);
  emptyBox();
  health.now = null;
  useSetup.setState(useSetup.getInitialState(), true);
  vi.restoreAllMocks();
});

it("offers to try again when the factory could not be read", () => {
  useFactory.setState({ factory: undefined, unread: "The host is closing" });
  render(<LeadPanel />);
  expect(screen.getByRole("alert").textContent).toContain("The host is closing");
  expect(screen.queryByText(/no software factory/)).toBeNull();
  useFactory.setState({ unread: null });
});

it("says in the status bar that the factory could not be read, and nothing where there is none", () => {
  useFactory.setState({ factory: undefined, unread: "Another OpenIDEA runs it" });
  render(<FactoryAttention />);
  expect(screen.getByRole("button").textContent).toBe("Factorycould not be read");
  act(() => useFactory.setState({ factory: null, unread: null }));
  expect(screen.queryByRole("button")).toBeNull();
});

describe("the conversation with the Lead", () => {
  const away = [{ ...lead, state: "notAnswering" as const, activity: null, sinceMs: at("15:05") }];

  it("says who it is with and where the plan stands", () => {
    show();
    expect(screen.getByText("the whole board")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Plan.*stage 5 of 9/ })).toBeInTheDocument();
  });

  it("opens the plan to what was agreed, in place", () => {
    const base = tableForTwo();
    const plan = { ...base.plan, summary: "Guests pay on a phone." };
    const delegation = { ...base.delegation, alwaysAsk: ["Payment rules", "Publishing"] };
    const spend = (over: Partial<Meter>) => ({ ...base.usage, spendUsd: { ...base.usage.spendUsd, ...over } });
    show({ plan, delegation, usage: spend({ used: 21, limit: null }) });
    const row = screen.getByRole("button", { name: /^Plan/ });
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Guests pay on a phone.")).toBeNull();
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "true");
    const facts = document.getElementById(row.getAttribute("aria-controls")!)!;
    expect([...facts.querySelectorAll("dl > div")].map((d) => [...d.children].map((c) => c.textContent))).toEqual([
      ["Goal", "Guests pay on a phone."],
      ["Only you", "Payment rules, Publishing"],
      ["Spent", "$21 so far. No limit is set."],
    ]);
    act(() =>
      useFactory.setState((s) => ({
        factory: {
          ...s.factory!,
          plan: { ...plan, summary: "" },
          usage: spend({ used: 21, limit: 60, estimate: true }),
        },
      })),
    );
    expect(facts).toHaveTextContent("At least $21 so far. The limit is $60.");
    expect(facts).not.toHaveTextContent("Goal");
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(facts).not.toBeInTheDocument();
  });

  it("does not name the task again under a message that has its key", () => {
    const base = tableForTwo();
    const [first, ...others] = base.cards;
    const cards = [{ ...first!, ticket: "CRT-733" }, ...others];
    const about = (id: string, text: string) => say(id, "You", "15:00", text, { task: first!.id });
    show({ cards, leadTalk: [about("a", "CRT-733 is ready."), about("b", "It is ready, see CRT-7331.")] });
    // The first has it in its words, the second under them.
    expect(screen.getAllByRole("button", { name: "CRT-733" })).toHaveLength(2);
  });

  it("carries what the person asks about, once", async () => {
    const sent: FactoryAction[] = [];
    const real = sampleClient.act;
    vi.spyOn(sampleClient, "act").mockImplementation((action) => (sent.push(action), real(action)));
    show();
    act(() =>
      useBox.setState({
        quote: { label: "Ida Holm in CRT-733", text: "When do they open?", task: 42 },
        asked: "comment",
      }),
    );
    const quote = screen.getByRole("group", { name: "You ask about this" });
    expect(quote).toHaveTextContent("Ida Holm in CRT-733: When do they open?");
    expect(within(quote).getByRole("button", { name: "Remove" })).toBeInTheDocument();
    const box = screen.getByPlaceholderText("Ask the Lead about this comment");
    fireEvent.change(box, { target: { value: "What do we answer?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      type: "askLead",
      text: "What do we answer?",
      about: { task: null, quote: { text: "When do they open?", task: 42 } },
    });
    await waitFor(() => expect(screen.queryByRole("group", { name: "You ask about this" })).toBeNull());
    expect(await screen.findByText("What do we answer?")).toBeInTheDocument();
  });

  it("says what was handed to another task under the Lead's answer", () => {
    show({
      leadTalk: [
        say("a", "You", "15:06", "tell them that cash stays", {
          task: null,
          passed: [{ task: 50, to: "builder", message: "k" }],
        }),
        say("b", "Lead", "15:07", "I did.", { task: null, replyTo: "a" }),
      ],
    });
    const note = screen.getByRole("button", { name: "Your note is on #50, for the Builder" });
    expect(note.closest("article")).toHaveTextContent("I did.");
  });

  it("leads to Health from what the Lead says about new suggestions", () => {
    show({
      healthWaiting: 3,
      leadTalk: [
        say("g", "Lead", "15:05", "One suggestion waits in Health.", { task: null, kind: "told", change: "health" }),
        say("h", "Lead", "15:06", "2 suggestions wait in Health.", { task: null, kind: "told", change: "health" }),
        say("o", "Lead", "15:07", "The deposit is in.", { task: null, kind: "told" }),
      ],
    });
    const button = screen.getByRole("button", { name: "3 suggestions wait in Health" });
    fireEvent.click(button);
    expect(viewOf("table-for-two").view).toBe("health");
    act(() => useFactory.setState((s) => ({ factory: { ...s.factory!, healthWaiting: 0 } })));
    expect(screen.queryByRole("button", { name: /in Health/ })).toBeNull();
    expect(screen.getByText("The deposit is in.")).toBeInTheDocument();
  });

  it("says what waits in Health also when no message of the Lead is there to say it", () => {
    show({
      healthWaiting: 1,
      leadTalk: [say("o", "Lead", "15:07", "The deposit is in.", { task: null, kind: "told" })],
    });
    const line = screen.getByRole("button", { name: "1 suggestion waits in Health" });
    const said = screen.getByText("The deposit is in.");
    expect(said.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    act(() => useFactory.setState((s) => ({ factory: { ...s.factory!, healthWaiting: 0 } })));
    expect(screen.queryByText(/in Health/)).toBeNull();
  });

  const underHealth = { label: "Health", task: null, ticket: null, file: null, place: "health" as const };
  const exchange = (of: string | null) => [
    say("a", "You", "15:06", "Why is this one here?", {
      task: null,
      about: { ...underHealth, of, quote: { label: "Read AGENTS.md first", text: "Read AGENTS.md first", task: null } },
    }),
    say("b", "Lead", "15:07", "I wrote it shorter.", { task: null, replyTo: "a" }),
  ];

  it("says once what a message from Health is about, and shows the quote of any other", () => {
    const quote = { label: "A comment in CRT-733", text: "When do they open?", task: null };
    const elsewhere = { label: "Board", task: null, ticket: null, file: null, quote };
    const [asked, answer] = exchange(null);
    show({ leadTalk: [asked!, answer!, say("c", "You", "15:07", "And here?", { task: null, about: elsewhere })] });
    const fromHealth = screen.getByText(/Why is this one here\?/).closest("article")!;
    expect(fromHealth).toHaveTextContent("from Health");
    expect(fromHealth.textContent!.split("Read AGENTS.md first")).toHaveLength(2);
    expect(screen.getByText("And here?").closest("article")).toHaveTextContent("A comment in CRT-733");
  });

  it("leads from an answer back to Health while what came of it waits there", () => {
    health.now = { suggestions: [], putOff: [], proposals: [{ id: "p1", message: "a" }] };
    show({ leadTalk: exchange(null) });
    const back = screen.getByRole("button", { name: "Show in Health" });
    expect(back.closest("article")).toHaveTextContent("I wrote it shorter.");
    fireEvent.click(back);
    expect(health.page).toHaveBeenCalledWith({ open: "p1" });
    expect(viewOf("table-for-two").view).toBe("health");
  });

  it.each([
    ["the suggestion it was about still waits", [{ id: "s1" }], 1],
    ["it was settled", [], 0],
  ])("knows whether %s", (_, suggestions, buttons) => {
    health.now = { suggestions, putOff: [], proposals: [] };
    show({ leadTalk: exchange("s1") });
    expect(screen.queryAllByRole("button", { name: "Show in Health" })).toHaveLength(buttons);
  });

  it("says that the Lead is reading until it answers", () => {
    const deliveries = [delivery("Lead", "Lead", "pickedUp", "15:07")];
    show({ leadTalk: [say("a", "You", "15:06", "how is it going?", { task: null, deliveries })] });
    expect(screen.getByText("The Lead is reading…")).toHaveAttribute("role", "status");
    act(() =>
      useFactory.setState((s) => ({
        factory: {
          ...s.factory!,
          leadTalk: [
            say("a", "You", "15:06", "how is it going?", { task: null }),
            say("b", "Lead", "15:07", "Well.", { task: null, replyTo: "a" }),
          ],
        },
      })),
    );
    expect(screen.queryByText("The Lead is reading…")).toBeNull();
    expect(screen.getByText("Well.")).toBeInTheDocument();
  });

  it("tells a decision in one line that says it once, with a reply and the way back", async () => {
    const branch = "feature/CRT-733-refuse-empty-orders";
    const link = leadChange(
      "c1",
      at("15:06"),
      `Linked CRT-733 to the branch \`${branch}\` (its name has the key)`,
      `Ida Holm · ${branch}`,
      { task: 50 },
    );
    const own = leadChange("c2", at("15:06"), "Set #50 aside", "Not in this release.", { task: 50 });
    show({
      cards: [card(50, { ticket: "CRT-733" })],
      plan: { ...tableForTwo().plan, changes: [link, own] },
      leadTalk: [
        say("a", "Lead", "15:06", link.what, { task: null, kind: "told", change: "c1" }),
        say("b", "Lead", "15:06", "I moved it out of the way.", { task: null, kind: "told", change: "c2" }),
      ],
    });
    const told = document.querySelector<HTMLElement>('[data-message="a"]')!;
    expect(told.textContent!.split(branch.slice(0, 20))).toHaveLength(2);
    expect(told).toHaveTextContent("Linked to branch");
    expect(told).toHaveTextContent("name has the key");
    expect(told).not.toHaveTextContent("Say so here");
    expect(within(told).queryByRole("region")).toBeNull();
    // What the Lead put in its own words stays, over the line.
    const other = document.querySelector<HTMLElement>('[data-message="b"]')!;
    expect(other).toHaveTextContent(/I moved it out of the way\..*Set aside.*Not in this release/);
    provideToolWindowService({ show: vi.fn() } as never);
    fireEvent.click(within(told).getByRole("button", { name: /^Reply or ask about it: Linked to branch/ }));
    expect(useBox.getState().quote).toMatchObject({ label: "Decided by the Lead", task: 50 });
    fireEvent.click(within(told).getByRole("button", { name: /^Undo: Linked to branch/ }));
    await waitFor(() => expect(told).toHaveTextContent("Undone"));
    expect(within(told).queryByRole("button", { name: /^Undo/ })).toBeNull();
  });

  it("keeps a message that failed, says why under it, and asks again", async () => {
    const reason = 'The agent stopped: Model "Fable 5.2" is restricted by your organization.';
    const deliveries = [delivery("Lead", "Lead", "notDelivered", "15:06", { reason })];
    const modelTrouble = [{ role: "lead" as const, model: "claude-fable-5-2", instead: null, sinceMs: 0 }];
    show({ modelTrouble, leadTalk: [say("a", "You", "15:06", "how is it going?", { task: null, deliveries })] });
    const row = screen.getByText("how is it going?").closest("article")!;
    expect(row).toHaveTextContent("Not answered");
    expect(row).toHaveTextContent("Fable 5.2 is not available for your account");
    const factory = { ...useFactory.getState().factory!, modelTrouble: [] };
    setScene({ factory, retros: [] });
    act(() => useFactory.setState({ factory }));
    expect(row).toHaveTextContent("The Lead's session stopped");
    fireEvent.click(within(row).getByRole("button", { name: "Try Again" }));
    await waitFor(() => expect(row).toHaveTextContent("The Lead is reading…"));
    fireEvent.click(within(row).getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(row).toHaveTextContent("You stopped it"));
  });

  it("says by the box that the factory is paused, and resumes it", () => {
    const resume = vi.fn();
    const off = registerAction({ id: "factory.resume", title: "Resume the Factory", run: resume });
    show({ paused: true });
    const mark = document.querySelector<HTMLElement>("[data-paused-mark]")!;
    expect(mark).toHaveTextContent("Paused");
    fireEvent.click(within(mark).getByRole("button", { name: "Resume the Factory" }));
    expect(resume).toHaveBeenCalledOnce();
    off();
  });

  it("calls a task by the key of its ticket", () => {
    show({
      cards: [card(50, { ticket: "CRT-741" })],
      leadTalk: [
        say("a", "You", "15:06", "tell them", { task: null, passed: [{ task: 50, to: "builder", message: "k" }] }),
      ],
    });
    expect(screen.getByRole("button", { name: "Your note is on CRT-741, for the Builder" })).toBeInTheDocument();
  });

  it("calls a task by the key of its ticket in what the person asks about", () => {
    show({ cards: [card(50, { ticket: "CRT-741" })] });
    const asked = { label: "The Tester on #50", text: "#50 fails at noon", task: 50 };
    act(() => useBox.setState({ quote: asked, asked: null }));
    const quote = screen.getByRole("group", { name: "You ask about this" });
    expect(quote).toHaveTextContent("The Tester on CRT-741: CRT-741 fails at noon");
    expect(useBox.getState().quote?.text).toBe("#50 fails at noon");
  });

  it("says that it does not answer, what waits for it, and starts it again", async () => {
    show({
      members: away,
      leadTalk: [
        say("a", "You", "15:06", "what is holding it up?", {
          task: null,
          deliveries: [delivery("Lead", "Lead", "queued", "15:06")],
        }),
      ],
    });
    expect(screen.getByText("not answering")).toBeInTheDocument();
    expect(screen.getByText(/It has not answered since 15:05/)).toBeInTheDocument();
    expect(screen.getByText(/^Not delivered yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Restart the Lead on Opus 5.6" }));
    await waitFor(() => expect(screen.getByText("the whole board")).toBeInTheDocument());
    await waitFor(() => expect(write).toHaveBeenCalledWith(expect.stringContaining(":lead"), ""));
  });

  it.each([
    ["comment", "Ask the Lead about this comment"],
    ["step", "Ask the Lead about this step"],
    ["design", "Ask the Lead about this design"],
    [null, "Ask the Lead about this"],
  ] as const)("names a %s in the box as what it is", (asked, words) => {
    show();
    act(() => useBox.setState({ quote: { label: "a", text: "b", task: null }, asked }));
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveAttribute("placeholder", words);
  });
});

describe("before the start", () => {
  const open = (over: Partial<Setup> = {}) => {
    useFactory.setState({ ...useFactory.getInitialState(), factory: null }, true);
    useSetup.setState({ setup: { id: "setup-1", reading: false, ...over } as Setup });
    render(
      <>
        <LeadTitle />
        <LeadHeader />
        <LeadPanel />
      </>,
    );
  };

  it("is the conversation about the plan, and there is nothing to pause", () => {
    const notify = vi.fn();
    provideNotificationService({ notify } as never);
    open();
    expect(screen.getByText("only reads until you start")).toBeInTheDocument();
    expect(screen.getByText("Plan of setup-1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pause the Factory" }));
    expect(notify).toHaveBeenCalledWith({
      level: "info",
      title: "Nobody works yet, so there is nothing to pause.",
    });
  });

  it("stops the reading while it reads", async () => {
    const stopped = vi.spyOn(sampleClient, "setupCancel").mockResolvedValue(null as never);
    open({ reading: true });
    fireEvent.click(screen.getByRole("button", { name: "Stop Reading the Project" }));
    await waitFor(() => expect(stopped).toHaveBeenCalledTimes(1));
  });

  it("offers to make the project a factory when no setup is open, or it is done", async () => {
    const run = vi.fn();
    const off = registerAction({ id: "factory.setup.enable", title: "Make This Project a Factory", run });
    useProject.setState({ project: { root: "/dev/orders", name: "orders" } as never });
    open({ acceptedMs: at("09:00") });
    expect(screen.getByText("This project has no software factory.")).toBeInTheDocument();
    expect(screen.queryByText("Plan of setup-1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Make orders a Factory" }));
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    act(() => useProject.setState({ project: null }));
    expect(screen.getByRole("button", { name: "Make This Project a Factory" })).toBeInTheDocument();
    off();
    expect(screen.queryByRole("button", { name: "Pause the Factory" })).toBeNull();
  });
});

it("has the stage of the plan in its tooltip too, for a window too narrow to show it", () => {
  show();
  const row = screen.getByRole("button", { name: /^Plan/ });
  const tip = row.querySelector("[data-tooltip]")!.getAttribute("data-tooltip")!;
  expect(tip.split("\n").at(-1)).toBe(row.querySelector("[data-plan-stage]")!.textContent);
});
