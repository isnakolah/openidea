import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Delivery, FactorySnapshot, Message } from "@/platform/ipc";
import { provideSessionNow, type SessionNow } from "@/workbench/contributions";
import { at, lead } from "../sample/people";
import { tableForTwo } from "../sample/table";
import { leadAtWork, leadBehind } from "../sample/talk";
import { delivery, say } from "../sample/task-parts";
import { useFactory } from "../store";
import { setNow } from "./format";
import { LeadAnswer } from "./LeadAnswer";

const client = vi.hoisted(() => ({ snapshot: vi.fn(), act: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));
const openSection = vi.hoisted(() => vi.fn());
vi.mock("../manage/state", async (original) => ({
  ...(await original<typeof import("../manage/state")>()),
  openSection,
}));

const NOW = at("15:07");
let stop = () => {};
let tell = () => {};
let session: SessionNow;

const asked = (state: Delivery["state"], over: Partial<Delivery> = {}): Message =>
  say("a", "You", "15:07", "how is it going?", {
    task: null,
    deliveries: [delivery("Lead", "Lead", state, "15:07", { id: "to-lead", ...over })],
  });

function show(message: Message | null, now?: SessionNow, over: Partial<FactorySnapshot> = {}) {
  const factory = tableForTwo({ members: [{ ...lead, session: "s" }], ...over });
  useFactory.setState({ ...useFactory.getInitialState(), factory }, true);
  client.snapshot.mockResolvedValue(factory);
  client.act.mockResolvedValue({ task: null, message: "a" });
  if (now) {
    session = now;
    stop = provideSessionNow({
      read: () => session,
      subscribe: (listener) => {
        tell = listener;
        return () => {};
      },
      need: () => {},
    });
  }
  return render(<LeadAnswer message={message} soon={message === null} />);
}

const pass = (ms: number) =>
  act(async () => {
    setNow(NOW + ms);
    await vi.advanceTimersByTimeAsync(1000);
  });
const buttons = () => screen.queryAllByRole("button").map((b) => b.getAttribute("aria-label"));

beforeEach(() => {
  vi.useFakeTimers();
  setNow(NOW);
  client.act.mockReset();
});
afterEach(() => {
  cleanup();
  stop();
  stop = () => {};
  setNow(null);
  vi.useRealTimers();
});

describe("in the place of the Lead's answer", () => {
  it("is sent, then read, then what it does, then its words", async () => {
    show(null);
    expect(screen.getByRole("status")).toHaveTextContent("Sent");
    cleanup();
    show(asked("pickedUp"), leadAtWork({ heardMs: NOW }));
    expect(screen.getByRole("status")).toHaveTextContent("The Lead is reading…");
    session = leadAtWork({ step: { kind: "other", tool: "board_read", file: null } });
    act(() => tell());
    expect(screen.getByRole("status")).toHaveTextContent("Reading the plan");
    session = leadAtWork({ said: "It is nearly" });
    act(() => tell());
    expect(screen.getByText("It is nearly")).toBeInTheDocument();
  });

  it("says what it waits behind", () => {
    show(asked("pickedUp"), leadBehind());
    expect(screen.getByRole("status")).toHaveTextContent("Waits for the Lead to finish the overview");
  });

  it("shows for how long after five seconds, and that nothing came for a minute", async () => {
    show(asked("pickedUp"));
    await pass(4_000);
    expect(document.querySelector("time")).toBeNull();
    await pass(6_000);
    expect(document.querySelector("time")).toHaveTextContent("6 s");
    expect(buttons()).toEqual(["Stop"]);
    await pass(61_000);
    expect(screen.getByRole("status")).toHaveTextContent("No word from the Lead for a minute");
    expect(document.querySelector("time")).toHaveTextContent("1:01");
    expect(buttons()).toEqual(["Try Again", "Stop"]);
  });

  it("stops the turn", async () => {
    show(asked("pickedUp"));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Stop" })));
    expect(client.act).toHaveBeenCalledWith({ type: "stopAnswer", message: "a" });
  });

  it("shows a failure there, with the raw reason, the way to the models and another try", async () => {
    const reason = 'Model "Fable 5.2" is restricted by your organization.';
    const modelTrouble = [{ role: "lead" as const, model: "claude-fable-5-2", instead: null, sinceMs: 0 }];
    show(asked("notDelivered", { reason }), undefined, { modelTrouble });
    expect(screen.getByRole("status")).toHaveTextContent("Not answered");
    expect(screen.getByText("Fable 5.2 is not available for your account")).toBeInTheDocument();
    expect(screen.queryByText(reason)).toBeNull();
    expect(screen.getByRole("button", { name: "Why" })).toHaveAttribute("data-tooltip", reason);
    fireEvent.click(screen.getByRole("button", { name: "Choose Another Model" }));
    expect(openSection).toHaveBeenCalledWith("team");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try Again" })));
    expect(client.act).toHaveBeenCalledWith({ type: "askAgain", message: "a" });
  });

  it("can only be tried again after another failure or a stop", () => {
    show(asked("notDelivered", { reason: "The usage limit of Claude is reached" }));
    expect(buttons()).toEqual(["Why", "Try Again"]);
    cleanup();
    show(asked("blocked", { reason: "You stopped it." }));
    expect(screen.getByText("You stopped it")).toBeInTheDocument();
    expect(buttons()).toEqual(["Try Again"]);
  });

  it("looks for a factory out of reach again", async () => {
    const { host } = tableForTwo();
    show(asked("queued"), undefined, { host: { ...host, connected: false } });
    expect(screen.getByText("The factory can't be reached")).toBeInTheDocument();
    client.snapshot.mockClear();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try Again" })));
    expect(client.snapshot).toHaveBeenCalled();
    expect(client.act).not.toHaveBeenCalled();
  });
});
