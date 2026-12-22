import { act as reactAct, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeliveryState } from "@/platform/ipc";
import { at, builder1, lead } from "../sample/people";
import { setScene } from "../sample/scene";
import { sampleClient } from "../sample/client";
import { decision, tableForTwo } from "../sample/table";
import { delivery, grant, say } from "../sample/task-parts";
import { useFactory } from "../store";
import { declining, dockKey, inOrder } from "./decide";
import { setNow } from "./format";
import { AccessRecord, DecisionDock, DeliveryLine, MessageBox, MessageView } from "./Message";

const fresh = useFactory.getInitialState();
beforeEach(() => {
  useFactory.setState({ ...fresh, factory: tableForTwo() }, true);
  setNow(at("10:10"));
});
afterEach(() => {
  setNow(null);
  setScene(null);
  vi.restoreAllMocks();
});

const options = [
  { id: "decline", label: "Decline", detail: null, recommended: false },
  { id: "changes", label: "Ask for changes", detail: null, recommended: false },
  { id: "allow", label: "Allow", detail: null, recommended: true },
];

describe("delivery", () => {
  it.each<[DeliveryState, string]>([
    ["queued", "Queued"],
    ["pickedUp", "Picked up"],
    ["answered", "Answered"],
    ["blocked", "Blocked"],
    ["passedOn", "Passed on"],
    ["forInformation", "For information"],
    ["notDelivered", "Not delivered"],
  ])("says %s in words, with its reason", (state, word) => {
    render(<DeliveryLine delivery={delivery("Builder-1", "Builder-1", state, "09:59", { reason: "behind #46" })} />);
    expect(screen.getByRole("status")).toHaveTextContent(`Builder 1${word}09:59 · behind #46`);
  });

  it("keeps one line while its state changes", () => {
    const d = delivery("Tester", null, "queued", "09:58");
    const { rerender } = render(<DeliveryLine delivery={d} />);
    const line = screen.getByRole("status");
    rerender(<DeliveryLine delivery={{ ...d, member: "Tester-1", state: "pickedUp" }} />);
    expect(screen.getByRole("status")).toBe(line);
    expect(line).toHaveTextContent("Tester 1");
  });
});

describe("a message", () => {
  it("keeps the earlier wording of an edited one", () => {
    const m = say("e", "You", "10:00", "Try 150 %", { editedMs: at("10:02"), earlier: ["Try 125 %"] });
    render(<MessageView message={m} members={[]} />);
    expect(screen.getByText(/edited 10:02/)).toBeInTheDocument();
    expect(screen.queryByText("Try 125 %")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show earlier wording" }));
    expect(screen.getByText("Try 125 %")).toBeInTheDocument();
  });

  it("has a menu whose link leads back to it", () => {
    const m = say("m-1", "Builder-1", "10:35", "The Terms link is broken.", { task: 42 });
    render(<MessageView message={m} members={[builder1]} />);
    fireEvent.click(screen.getByRole("button", { name: "More for This Message" }));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Reply",
      "Make This a Linked Task",
      "Add as Criterion",
      "Copy Text",
      "Copy Link to This Message",
    ]);
  });

  it("shows access as one record coloured by its state", () => {
    const g = grant("g", 42, "Builder-1", "a.ts", "It measures it.", "10:00");
    const { container, rerender } = render(<AccessRecord grant={g} />);
    expect(container.querySelector("[data-access=waiting]")).toHaveTextContent("Asked");
    rerender(
      <AccessRecord
        grant={{ ...g, state: "ended", answeredMs: at("10:01"), answeredBy: "Lead", endedMs: at("10:16") }}
      />,
    );
    expect(container.querySelectorAll("[data-access]")).toHaveLength(1);
    expect(container.querySelector("[data-access=ended]")).toHaveTextContent("After 15 min.");
  });
});

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox");
const type = (text: string) => fireEvent.change(box(), { target: { value: text, selectionStart: text.length } });

describe("the message box", () => {
  const show = (place: string, onSend = vi.fn<(text: string) => unknown>(async () => ({}))) => {
    const view = render(
      <MessageBox place={place} to="Everyone" placeholder="Write" onSend={onSend} members={[lead, builder1]} />,
    );
    return { ...view, onSend };
  };

  it("keeps a draft for each place", () => {
    const first = show("task:42");
    type("for 42");
    first.unmount();
    const second = show("task:44");
    expect(box().value).toBe("");
    second.unmount();
    show("task:42");
    expect(box().value).toBe("for 42");
  });

  it("sends with Return and starts a line with Shift+Return", async () => {
    const { onSend } = show("task:42");
    type("hello ");
    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("hello", { replyTo: null, proof: [] });
    await waitFor(() => expect(box().value).toBe(""));
  });

  it("keeps what was written when it was not sent", async () => {
    const { onSend } = show(
      "task:42",
      vi.fn(async () => null),
    );
    type("hello");
    await reactAct(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(box().value).toBe("hello");
  });

  it("says quietly that a message without a mention asks nobody", () => {
    show("task:42");
    type("nice work");
    expect(screen.getByText(/It asks nobody/)).toBeInTheDocument();
    type("nice work @Lead ");
    expect(screen.queryByText(/It asks nobody/)).toBeNull();
  });

  it("completes a person with Return instead of sending", () => {
    const { onSend } = show("task:42");
    type("ask @Builder-1");
    fireEvent.select(box(), { target: { selectionStart: 14, selectionEnd: 14 } });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
    expect(box().value).toBe("ask @Builder-1 ");
  });
});

describe("the dock's keys", () => {
  it("puts the recommendation first and declining last", () => {
    expect(inOrder(options).map((o) => o.id)).toEqual(["allow", "changes", "decline"]);
    expect(declining(options)?.id).toBe("decline");
  });

  it("reads Return, digits and Escape", () => {
    const shown = inOrder(options);
    const chosen = (key: string) => dockKey(key, shown)?.option.id;
    expect(["Enter", "2", "3", "Escape", "4", "a"].map(chosen)).toEqual([
      "allow",
      "changes",
      "decline",
      "decline",
      undefined,
      undefined,
    ]);
    expect(dockKey("Escape", [options[2]!])).toBeNull();
  });
});

describe("the dock", () => {
  const ask = decision("d1", "Allow it?", at("10:00"), { options, revision: 3, why: "It moves a rule." });
  const other = decision("d2", "Which one?", at("10:05"), { options });
  const show = () => {
    useFactory.setState({ factory: tableForTwo({ decisions: [ask, other] }) });
    setScene({ factory: tableForTwo({ decisions: [ask, other] }) });
    // Keys count once the question has been on screen for a moment.
    const start = performance.now();
    render(<DecisionDock decisions={[ask, other]} />);
    vi.spyOn(performance, "now").mockReturnValue(start + 5_000);
    return screen.getByRole("region", { name: "Needs you" });
  };

  it("shows one at a time and answers by the revision that was read", async () => {
    const send = vi.spyOn(sampleClient, "act");
    const dock = show();
    expect(dock).toHaveTextContent("1 of 2");
    expect(dock).toHaveTextContent("Allow it?");
    expect(dock).toHaveTextContent("It moves a rule.");
    await reactAct(async () => void fireEvent.keyDown(dock, { key: "Enter" }));
    expect(send).toHaveBeenCalledWith({ type: "decide", decision: "d1", revision: 3, option: "allow", note: null });
  });

  it("asks for words before asking for changes", async () => {
    const send = vi.spyOn(sampleClient, "act");
    const dock = show();
    await reactAct(async () => void fireEvent.keyDown(dock, { key: "2" }));
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toBeInTheDocument();
  });

  it("says kindly that a changed question was not answered", async () => {
    const dock = show();
    vi.spyOn(sampleClient, "act").mockImplementation(async () => {
      setScene({ factory: tableForTwo({ decisions: [{ ...ask, revision: 4 }, other] }) });
      throw new Error("stale");
    });
    await reactAct(async () => void fireEvent.keyDown(dock, { key: "Enter" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("nothing was decided");
  });
});

describe("the ticket question", () => {
  const ask = decision("d7", "Which ticket is it for?", at("10:00"), {
    kind: "ticket",
    task: 47,
    revision: 2,
    recommendation: "Link CRT-731",
    options: [
      { id: "link", label: "Link the ticket", detail: null, recommended: true },
      { id: "stop", label: "Set it aside", detail: null, recommended: false },
    ],
  });
  const show = () => {
    useFactory.setState({ factory: tableForTwo({ decisions: [ask] }) });
    setScene({ factory: tableForTwo({ decisions: [ask] }) });
    const start = performance.now();
    render(<DecisionDock decisions={[ask]} />);
    vi.spyOn(performance, "now").mockReturnValue(start + 5_000);
    return screen.getByRole("region", { name: "Needs you" });
  };

  it("offers the suggested key and sends it as the note", async () => {
    const send = vi.spyOn(sampleClient, "act");
    const dock = show();
    await reactAct(async () => void fireEvent.keyDown(dock, { key: "Enter" }));
    const field = screen.getByRole("textbox", { name: "Link the ticket" });
    expect(field).toHaveValue("CRT-731");
    fireEvent.change(field, { target: { value: " crt-719 " } });
    await reactAct(async () => void fireEvent.submit(field.closest("form")!));
    expect(send).toHaveBeenCalledWith({ type: "decide", decision: "d7", revision: 2, option: "link", note: "CRT-719" });
  });

  it("refuses what can't be a key before asking Jira", async () => {
    const send = vi.spyOn(sampleClient, "act");
    const dock = show();
    await reactAct(async () => void fireEvent.keyDown(dock, { key: "Enter" }));
    const field = screen.getByRole("textbox", { name: "Link the ticket" });
    fireEvent.change(field, { target: { value: "table plan" } });
    expect(screen.getByRole("alert")).toHaveTextContent("such as CRT-719");
    expect(screen.getByRole("button", { name: "Link the ticket" })).toBeDisabled();
    await reactAct(async () => void fireEvent.submit(field.closest("form")!));
    expect(send).not.toHaveBeenCalled();
  });
});
