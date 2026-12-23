import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DecisionKind } from "@/platform/ipc";
import { provideNotificationService } from "@/workbench/contributions";
import { notificationServiceImpl } from "@/workbench/notificationStore";
import { sampleClient } from "../sample/client";
import { at } from "../sample/people";
import { currentScene, setScene } from "../sample/scene";
import { decision, paymentRule, tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { setNow } from "./format";
import { NeedsBadge } from "./NeedsBadge";

const factory = tableForTwo();
const notify = vi.fn();

beforeEach(() => {
  setScene({ factory });
  useFactory.setState({ ...useFactory.getInitialState(), factory }, true);
  setNow(at("10:10"));
  notify.mockReset();
  provideNotificationService({ notify });
});
afterEach(() => {
  fireEvent.keyDown(document, { key: "Escape" });
  provideNotificationService(notificationServiceImpl);
  setNow(null);
  setScene(null);
  vi.restoreAllMocks();
});

/** As a card shows it, under its menu and its name: while its question waits. */
function Bell({ onPress }: { onPress?: () => void }) {
  const waiting = useFactory((s) => s.factory?.decisions.find((d) => d.id === paymentRule.id));
  return (
    <div onClick={onPress} data-card={50}>
      <div>
        <button type="button">More actions</button>
      </div>
      <button type="button">Card deposits</button>
      <div>{waiting && <NeedsBadge decision={waiting} />}</div>
    </div>
  );
}

const bell = () => screen.getByRole("button", { name: "Needs your permission" });
const popover = () => screen.getByRole("dialog");
const answer = (name: string) => within(popover()).getByRole("button", { name });
function open(onPress?: () => void) {
  render(<Bell onPress={onPress} />);
  fireEvent.click(bell());
}

it.each<[DecisionKind, string]>([
  ["protected", "Needs your permission"],
  ["limit", "Needs your permission"],
  ["result", "Needs your go-ahead"],
  ["pullRequest", "Needs your go-ahead"],
  ["publish", "Needs your go-ahead"],
  ["plan", "Needs your decision"],
  ["choice", "Needs your decision"],
  ["stuck", "Needs your decision"],
  ["ticket", "Needs your decision"],
])("names what a question of kind %s needs", (kind, label) => {
  const d = decision("d", "Which one?", at("10:00"), { kind });
  const { rerender } = render(<NeedsBadge decision={d} />);
  expect(screen.getByRole("button", { name: label })).toHaveTextContent(label);
  rerender(<NeedsBadge decision={d} variant="icon" />);
  const icon = screen.getByRole("button", { name: label });
  expect(icon).toHaveTextContent("");
  expect(icon.dataset.tooltip).toBe("Which one?");
});

describe("the question", () => {
  it("opens with its task, why, what the Lead suggests and the answers, recommended first", () => {
    open();
    expect(bell()).toHaveAttribute("aria-expanded", "true");
    const dialog = popover();
    expect(dialog).toHaveAccessibleName(paymentRule.question);
    expect(dialog).toHaveTextContent("Authorise the card when the table is held");
    expect(dialog).toHaveTextContent("waits 12 min");
    expect(dialog).toHaveTextContent("This changes a payment rule, so it is yours to decide.");
    expect(dialog).toHaveTextContent("The Lead suggests: Allow it for #50 only.");
    const names = within(dialog)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names.slice(-3)).toEqual(["Allow for #50 Only", "Ask for Changes", "Decline"]);
    // A key still held from opening it must not answer.
    expect(document.activeElement).toBe(within(dialog).getByRole("heading"));
  });

  it("closes with Escape or a second press, and gives focus back", () => {
    open();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(bell());
    expect(bell()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(bell());
    fireEvent.click(bell());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("answers by the revision that was read, without pressing the card below", async () => {
    const act = vi.spyOn(sampleClient, "act");
    const pressed = vi.fn();
    open(pressed);
    fireEvent.click(answer("Allow for #50 Only"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(act).toHaveBeenCalledWith({ type: "decide", decision: "d50", revision: 1, option: "allow", note: null });
    expect(currentScene()!.factory!.decisions).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
    expect(pressed).not.toHaveBeenCalled();
    // The bell is gone with its question: the card's name has the keyboard, and Enter opens it.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Card deposits" })));
  });

  it("asks for the words first, and keeps them when it is closed", async () => {
    const act = vi.spyOn(sampleClient, "act");
    open();
    fireEvent.click(answer("Ask for Changes"));
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(screen.getByRole("alert")).toHaveTextContent("Say what should change.");
    expect(act).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Only for tables of six" } });
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    fireEvent.click(bell());
    fireEvent.click(answer("Ask for Changes"));
    expect(screen.getByRole("textbox")).toHaveValue("Only for tables of six");
    fireEvent.click(answer("Ask for Changes"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(act.mock.calls[0]![0]).toMatchObject({ option: "changes", note: "Only for tables of six" });
  });

  it("offers the ticket the factory suggests and takes only a key", async () => {
    const which = decision(paymentRule.id, "Which ticket is it for?", at("10:00"), {
      kind: "ticket",
      task: 50,
      recommendation: "Link CRT-731",
      options: [
        { id: "link", label: "Link the Ticket", detail: null, recommended: true },
        { id: "stop", label: "Set It Aside", detail: null, recommended: false },
      ],
    });
    const next = { ...factory, decisions: [which] };
    setScene({ factory: next });
    useFactory.setState({ factory: next });
    const act = vi.spyOn(sampleClient, "act");
    render(<Bell />);
    fireEvent.click(screen.getByRole("button", { name: "Needs your decision" }));
    fireEvent.click(answer("Link the Ticket"));
    expect(screen.getByRole("textbox")).toHaveValue("CRT-731");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "the late orders" } });
    fireEvent.click(answer("Link the Ticket"));
    expect(screen.getByRole("alert")).toHaveTextContent("Write the key of a ticket, such as CRT-719.");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "crt-719" } });
    fireEvent.click(answer("Link the Ticket"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(act.mock.calls[0]![0]).toMatchObject({ option: "link", note: "CRT-719" });
  });

  it("shows the question as it stands now when it changed before the answer", async () => {
    vi.spyOn(sampleClient, "act").mockImplementationOnce(async () => {
      setScene({
        factory: { ...factory, decisions: [{ ...paymentRule, revision: 2, question: "Allow it for tables of six?" }] },
      });
      throw new Error("An older revision");
    });
    open();
    fireEvent.click(answer("Decline"));
    expect(await screen.findByText(/The question changed before your answer arrived/)).toBeInTheDocument();
    expect(popover()).toHaveAccessibleName("Allow it for tables of six?");
    expect(notify).not.toHaveBeenCalled();
  });

  it("says that an answer came too late", async () => {
    vi.spyOn(sampleClient, "act").mockImplementationOnce(async () => {
      setScene({ factory: { ...factory, decisions: [] } });
      throw new Error("It was answered");
    });
    open();
    fireEvent.click(answer("Decline"));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ level: "info" })));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stays open when the answer was not recorded", async () => {
    vi.spyOn(sampleClient, "act").mockRejectedValueOnce(new Error("No room on the disk"));
    open();
    fireEvent.click(answer("Decline"));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ level: "error" })));
    await waitFor(() => expect(answer("Decline")).toBeEnabled());
  });

  it("closes when it was answered somewhere else", async () => {
    open();
    useFactory.setState({ factory: { ...factory, decisions: [] } });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("can be read but not answered while the factory's computer is away", () => {
    const away = { ...factory, host: { ...factory.host, connected: false } };
    useFactory.setState({ factory: away });
    open();
    expect(popover()).toHaveTextContent("Lost the connection to atlas.");
    expect(answer("Decline")).toBeDisabled();
  });
});
