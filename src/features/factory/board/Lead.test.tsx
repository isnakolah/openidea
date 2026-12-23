import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FactoryAction, FactorySnapshot, Meter } from "@/platform/ipc";
import { provideTalk, type TalkProps } from "@/workbench/contributions";
import { emptyBox, useBox } from "../place/context";
import { sampleClient } from "../sample/client";
import { at, lead } from "../sample/people";
import { setScene } from "../sample/scene";
import { tableForTwo } from "../sample/table";
import { delivery, say } from "../sample/task-parts";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { LeadPanel, LeadTitle } from "./Lead";
import { FactoryAttention } from "./Status";
import { viewOf } from "./view";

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
    expect([...facts.querySelectorAll("div")].map((d) => [...d.children].map((c) => c.textContent))).toEqual([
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
    const button = screen.getByRole("button", { name: "Open Health" });
    expect(button.closest("p")).toHaveTextContent("3 suggestions wait in Health. Open Health");
    fireEvent.click(button);
    expect(viewOf("table-for-two").view).toBe("health");
    act(() => useFactory.setState((s) => ({ factory: { ...s.factory!, healthWaiting: 0 } })));
    expect(screen.queryByRole("button", { name: "Open Health" })).toBeNull();
    expect(screen.getByText("The deposit is in.")).toBeInTheDocument();
  });

  it("says what waits in Health also when no message of the Lead is there to say it", () => {
    show({
      healthWaiting: 1,
      leadTalk: [say("o", "Lead", "15:07", "The deposit is in.", { task: null, kind: "told" })],
    });
    const line = screen.getByText(/One suggestion waits in Health/);
    const said = screen.getByText("The deposit is in.");
    expect(said.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    act(() => useFactory.setState((s) => ({ factory: { ...s.factory!, healthWaiting: 0 } })));
    expect(screen.queryByText(/in Health/)).toBeNull();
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
