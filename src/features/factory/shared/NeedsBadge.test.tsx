import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { DecisionKind } from "@/platform/ipc";
import {
  provideEditorService,
  provideNotificationService,
  useWebRunConfigs,
  type EditorService,
} from "@/workbench/contributions";
import { notificationServiceImpl } from "@/workbench/notificationStore";
import { sampleClient } from "../sample/client";
import { at } from "../sample/people";
import { currentScene, setScene } from "../sample/scene";
import { quickScenes } from "../sample/scenes/quick";
import { decision, paymentRule, tableForTwo } from "../sample/table";
import { proof } from "../sample/task-parts";
import { useBrowserView } from "../board/browserModel";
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

it("says that a file that could go either way blocks nothing, and has its three answers", () => {
  const options = [
    { id: "leaveOut", label: "Leave It Out", detail: null, recommended: true },
    { id: "include", label: "Include It", detail: null, recommended: false },
    { id: "move", label: "Move to Its Own Task", detail: null, recommended: false },
  ];
  const question = "Does OrderMapper.cs belong to #50?";
  const d = decision("commit-50", question, at("10:00"), { task: 50, kind: "choice", blocks: [], options });
  const cards = factory.cards.map((c) => (c.id === 50 ? { ...c, ticket: "ORD-733" } : c));
  useFactory.setState({ factory: { ...factory, cards, decisions: [d] } });
  render(<NeedsBadge decision={d} />);
  const badge = screen.getByRole("button", { name: "Needs your decision" });
  expect(badge.dataset.tooltip).toBe("Does OrderMapper.cs belong to ORD-733?");
  fireEvent.click(badge);
  expect(within(popover()).getByText("Not blocking").dataset.tooltip).toBe(
    "It is left out until you answer. The work goes on",
  );
  const names = within(popover())
    .getAllByRole("button")
    .map((b) => b.textContent);
  expect(names.slice(-3)).toEqual(["Leave It Out", "Include It", "Move to Its Own Task"]);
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

  it("has what an answer changes, its proof and the proposed change, and makes room for what they open", () => {
    const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
    const shot = proof("p1", "screenshot", "The card at booking");
    const gone = { ...proof("p2", "measurement", "Time to answer", "p95 212 ms"), available: false };
    const asked = { ...paymentRule, impact: ["Today: checked last", "#44 could say so too"], proof: [shot, gone] };
    useFactory.setState({ factory: { ...factory, decisions: [asked] } });
    open();
    expect(
      within(popover())
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(asked.impact);
    fireEvent.click(answer("Show What It Changes"));
    expect(run).toHaveBeenLastCalledWith("factory.changes.proposal", { task: 50, decision: "d50" });
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(bell());
    const lost = within(popover()).getByRole("button", { name: /^Time to answer/ });
    expect(lost).toBeDisabled();
    fireEvent.click(answer("The card at booking"));
    expect(run).toHaveBeenLastCalledWith("factory.task.proof", { proof: shot });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("has no empty place where nothing of that is known", () => {
    const bare = { ...paymentRule, impact: [], diff: null };
    useFactory.setState({ factory: { ...factory, decisions: [bare] } });
    open();
    expect(within(popover()).queryByRole("list")).toBeNull();
    expect(within(popover()).queryByRole("button", { name: "Show What It Changes" })).toBeNull();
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
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ level: "info", title: "Allow for #50 Only. The Lead has it." }),
    );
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

describe("the question of a quick task", () => {
  function ask(name: string) {
    const scene = quickScenes[name]!();
    setScene(scene);
    useFactory.setState({ factory: scene.factory });
    useWebRunConfigs.setState({
      configs: [{ id: "npm:dev", name: "dev", url: "http://localhost:5173/", running: false }],
    });
    render(<NeedsBadge decision={scene.factory!.decisions[0]!} />);
    fireEvent.click(screen.getByRole("button", { name: /^Needs your/ }));
    return within(popover());
  }
  afterEach(() => {
    useWebRunConfigs.setState({ configs: [] });
    useBrowserView.setState(useBrowserView.getInitialState(), true);
  });

  it("links the place that failed, and has nothing to run there", async () => {
    const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
    const openFile = vi.fn(async () => {});
    provideEditorService({ openFile } as unknown as EditorService);
    const shown = ask("QuickSuiteFails");
    expect(popover()).toHaveTextContent("Nothing has landed. home.test.tsx:9 counts the lines of the home page.");
    expect(shown.queryByRole("button", { name: "See It Running" })).toBeNull();
    fireEvent.click(shown.getByRole("button", { name: "home.test.tsx:9" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(openFile).toHaveBeenCalledWith("/dev/orders.worktrees/56/src/pages/home.test.tsx", {
        selection: { line: 8, col: 0 },
        focus: true,
      }),
    );
    expect(run).not.toHaveBeenCalled();
    expect(currentScene()!.factory!.decisions).toHaveLength(1);
  });

  it("shows the result, unless it runs in front of the person", async () => {
    const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
    const shown = ask("QuickReady");
    act(() => useBrowserView.setState({ watching: 56 }));
    expect(shown.queryByRole("button", { name: "See It Running" })).toBeNull();
    act(() => useBrowserView.setState({ watching: null }));
    fireEvent.click(shown.getByRole("button", { name: "See It Running" }));
    expect(run).toHaveBeenCalledWith("factory.task.seeRunning", { task: 56, question: "result-56-A" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it.each([
    ["QuickReady", "Keep", "It is on its way into main."],
    ["QuickReady", "Test It Properly", "The Lead writes its checks first."],
    ["QuickBuildFails", "Try Again", "The Builder goes on with it."],
    ["QuickLimit", "Go On", "The Builder goes on with it."],
  ])("%s: says what %s does", async (name, label, does) => {
    fireEvent.click(ask(name).getByRole("button", { name: label }));
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(notify.mock.lastCall![0].title).toBe(`#56: ${label}. ${does}`);
  });
});
