/** A quick task on the board: how it is started, what its card says, and what it asks. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { FactoryAction, TaskCard } from "@/platform/ipc";
import { useWebRunConfigs } from "@/workbench/contributions";
import { sampleClient } from "../sample/client";
import { currentScene, setScene } from "../sample/scene";
import { quickScenes } from "../sample/scenes/quick";
import { card } from "../sample/table";
import { inOrder } from "../shared/decide";
import { useFactory } from "../store";
import { useBrowserView } from "./browserModel";
import { Card } from "./Card";
import { Dock } from "./Dock";
import { cardMenu } from "./menu";
import { columnOf, titleFrom, whoHas } from "./model";
import { NewTask } from "./NewTask";
import { placeOfFault, quickAsk, suiteLine, workedFor } from "./quickRun";
import { useWaits } from "./waits";

const TASK = 56;
const { act: answer } = sampleClient;
let done: FactoryAction[] = [];

function load(name: string) {
  const scene = quickScenes[name]!();
  setScene(scene);
  useFactory.setState({ ...useFactory.getInitialState(), factory: scene.factory }, true);
  return scene.factory!;
}
const hours = () => useFactory.getState().factory!.cards.find((c) => c.id === TASK)!;

beforeEach(() => {
  localStorage.clear();
  done = [];
  vi.spyOn(sampleClient, "act").mockImplementation((action) => {
    done.push(action);
    return answer(action);
  });
  useWaits.setState({ open: null, later: [] });
  useBrowserView.setState(useBrowserView.getInitialState(), true);
  useWebRunConfigs.setState({
    configs: [{ id: "npm:dev", name: "dev", url: "http://localhost:5173/", running: false }],
  });
});
afterEach(() => {
  cleanup();
  setScene(null);
  useWebRunConfigs.setState({ configs: [] });
  vi.restoreAllMocks();
});

describe("a new task", () => {
  const anchor = { current: null };
  const show = (project: string, quick: boolean) => {
    load("QuickBoard");
    const [onClose, onMade] = [vi.fn(), vi.fn()];
    render(<NewTask project={project} quick={quick} anchor={anchor} onClose={onClose} onMade={onMade} />);
    return { onClose, onMade };
  };
  const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "What do you want?" });
  const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
  const made = () => done.flatMap((a) => (a.type === "addTask" ? [a.task] : []));

  it("is one line where the project's tasks are quick", async () => {
    const { onClose, onMade } = show("one", true);
    expect(document.activeElement).toBe(field());
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.getByText("1 agent. You see it before it lands.")).toBeVisible();
    expect(button("Build It").disabled).toBe(true);
    fireEvent.change(field(), { target: { value: "Opening hours" } });
    await act(async () => void fireEvent.submit(field().closest("form")!));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(made()).toMatchObject([{ way: "quick", title: "Opening hours", goal: "", checks: [] }]);
    expect(onMade).toHaveBeenCalledWith(58);
    expect(useFactory.getState().factory!.cards.find((c) => c.id === 58)?.quick).toMatchObject({ tokens: 0 });
  });

  it("keeps the whole of a long text as the goal", async () => {
    show("long", true);
    const text = `${"word ".repeat(20)}end`;
    fireEvent.change(field(), { target: { value: text } });
    await act(async () => void fireEvent.keyDown(field(), { key: "Enter", metaKey: true }));
    await waitFor(() => expect(made()).toHaveLength(1));
    expect(made()[0]).toMatchObject({ title: "word ".repeat(16).trim(), goal: text });
  });

  it("grows into the whole form, with what was written", async () => {
    show("grown", true);
    fireEvent.change(field(), { target: { value: "Opening hours" } });
    fireEvent.click(button("With Checks…"));
    expect(field().value).toBe("Opening hours");
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "What should be true when it is done" }));
    await act(async () => void fireEvent.click(button("Add to Planned")));
    await waitFor(() => expect(made()).toMatchObject([{ way: "withChecks", title: "Opening hours" }]));
  });

  it("is the whole form at once elsewhere, with no way to a quick one", async () => {
    show("full", false);
    expect(screen.queryByRole("button", { name: "Build It" })).toBeNull();
    fireEvent.change(field(), { target: { value: "Opening hours" } });
    await act(async () => void fireEvent.click(button("Add to Planned")));
    await waitFor(() => expect(made()).toMatchObject([{ way: null }]));
  });

  it("cuts a title after a word, and one without spaces at its length", () => {
    expect(titleFrom("a short one")).toBe("a short one");
    expect(titleFrom("x".repeat(90))).toHaveLength(80);
  });
});

describe("its card", () => {
  function show(name: string, over: Partial<TaskCard> = {}) {
    const factory = load(name);
    const it = { ...hours(), ...over };
    render(
      <Card
        card={it}
        now={new Date(2026, 11, 22, 10, 10).getTime()}
        who={whoHas(factory, it)}
        ask={factory.decisions.find((d) => d.task === TASK)}
        onMenu={vi.fn()}
      />,
    );
    return document.querySelector<HTMLElement>(`[data-card="${TASK}"]`)!;
  }

  it("says what its Builder does, how long, and about how many tokens", () => {
    const shown = show("QuickBoard");
    expect(shown).toHaveTextContent("Adding the hours under the photo");
    expect(shown).toHaveTextContent("about 38k");
    expect(shown).toHaveTextContent("4 min");
    expect(shown).not.toHaveTextContent("Small");
    expect(within(shown).getByText("Quick").dataset.tooltip).toBe(
      "Quick\nOne Builder. No checks, no Tester. You see it before it lands. About 38k new tokens so far; it stops and asks at about 150k. Reads from the cache are not counted; Usage shows both.",
    );
    expect(within(shown).queryByRole("button", { name: "See It Running" })).toBeNull();
  });

  it("counts what its Builder worked, not how long it waits for the person", () => {
    const now = 100 * 60_000;
    const quick = { tokens: 1, cap: 2, suite: null, workedMs: 11 * 60_000 };
    const waits = { quick, state: "needsYou" as const, sinceMs: 10 * 60_000 };
    expect(workedFor(waits, now)).toBe(11 * 60_000);
    // Back with its Builder: the round that runs comes on top.
    expect(workedFor({ ...waits, state: "building", sinceMs: now - 4 * 60_000 }, now)).toBe(15 * 60_000);
    expect(workedFor({ ...waits, quick: { ...quick, workedMs: 0 } }, now)).toBeNull();
    const shown = show("QuickReady", { sinceMs: new Date(2026, 11, 22, 7, 0).getTime() });
    expect(shown).toHaveTextContent("11 min");
    cleanup();
    const unknown = { ...hours().quick!, workedMs: 0 };
    expect(show("QuickReady", { quick: unknown })).not.toHaveTextContent(/min/);
  });

  it.each([
    ["QuickReady", "Needs your go-ahead", null, true],
    ["QuickBuildFails", "Needs your decision", "The build fails after 2 tries", false],
    ["QuickSuiteFails", "Needs your decision", "1 test fails with it in main. Nothing landed.", false],
    ["QuickLimit", "Needs your go-ahead", "Stopped at about 150k tokens", true],
  ])("%s", (name, badge, line, runs) => {
    const shown = show(name);
    expect(within(shown).getByRole("button", { name: badge })).toBeVisible();
    if (line) expect(shown).toHaveTextContent(line);
    expect(!!within(shown).queryByRole("button", { name: "See It Running" })).toBe(runs);
    expect(columnOf(hours())).toBe("building");
  });

  it("stays in Building while the whole suite runs, and says only that", () => {
    const shown = show("QuickKeeping");
    expect(columnOf(hours())).toBe("building");
    expect(shown).toHaveTextContent("Running the whole suite: 211 of 312");
    expect(shown).not.toHaveTextContent("about");
    expect(within(shown).queryByRole("img", { name: /Builder/ })).toBeNull();
  });

  it("is an ordinary one in Testing once it is tested properly", () => {
    const shown = show("QuickTested");
    expect(columnOf(hours())).toBe("testing");
    expect(shown).not.toHaveTextContent("Quick");
    expect(shown).toHaveTextContent("0/3");
  });

  it("shows its changes where the project runs nowhere", () => {
    useWebRunConfigs.setState({ configs: [] });
    const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
    const shown = show("QuickReady");
    fireEvent.click(within(shown).getByRole("button", { name: "See the Changes" }));
    expect(run).toHaveBeenCalledWith("factory.task.seeRunning", { task: TASK });
  });

  it("offers in its menu what the marks do, and its answers", () => {
    const ask = load("QuickReady").decisions[0]!;
    const items = cardMenu(hours(), { planned: [], offline: false, fixed: false, ask });
    const labels = items.flatMap((i) => ("label" in i && i.kind !== "header" ? [i.label] : []));
    expect(labels).toEqual(expect.arrayContaining(["See It Running", "Keep", "Test It Properly", "Drop"]));
    expect(labels).not.toContain("Size");
  });
});

describe("its questions", () => {
  function Shown() {
    const factory = useFactory((s) => s.factory);
    return factory ? <Dock factory={factory} /> : null;
  }
  const show = (name: string) => {
    load(name);
    render(<Shown />);
    return within(screen.getByRole("region", { name: "Needs you" }));
  };
  const answers = () => [...document.querySelectorAll("[data-answer]")].map((b) => b.textContent);

  it.each([
    [
      "QuickReady",
      "Opening hours on the home page is ready. Keep it?",
      ["Keep", "Ask for Changes", "Test It Properly", "Drop"],
    ],
    ["QuickBuildFails", "It does not build. Try again?", ["Try Again", "Ask for Changes", "Drop"]],
    [
      "QuickSuiteFails",
      "1 of 312 tests fails with it in main. What now?",
      ["Ask for Changes", "Test It Properly", "Drop"],
    ],
    ["QuickLimit", "It has used about 150k tokens. Go on?", ["Go On", "Test It Properly", "Drop"]],
  ])("%s", (name, question, all) => {
    const dock = show(name);
    expect(dock.getByRole("group", { name: question })).toBeVisible();
    expect(answers()).toEqual(all);
    expect(!!dock.queryByRole("button", { name: "See It Running" })).toBe(["QuickReady", "QuickLimit"].includes(name));
  });

  it("names the place that failed, and shows the line beside the running result", () => {
    const dock = show("QuickSuiteFails");
    expect(dock.getByRole("group")).toHaveTextContent(
      "Nothing has landed. home.test.tsx:9 counts the lines of the home page.",
    );
    expect(dock.queryByRole("group", { name: "The line that failed" })).toBeNull();
    act(() => useBrowserView.setState({ watching: TASK }));
    expect(dock.getByRole("group", { name: "The line that failed" })).toHaveTextContent(/^expect\(/);
  });

  it("does not offer to run what runs in front of the person", () => {
    const dock = show("QuickReady");
    act(() => useBrowserView.setState({ watching: TASK }));
    expect(dock.queryByRole("button", { name: "See It Running" })).toBeNull();
  });

  it("takes the words of a change, and Escape decides nothing", async () => {
    const dock = show("QuickReady");
    fireEvent.click(dock.getByRole("button", { name: "Ask for Changes" }));
    const field = dock.getByPlaceholderText("Say what should change.");
    fireEvent.change(field, { target: { value: "Bigger" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(document.activeElement).toBe(dock.getByRole("button", { name: "Ask for Changes" }));
    expect(done).toEqual([]);
    fireEvent.click(dock.getByRole("button", { name: "Ask for Changes" }));
    await act(async () => void fireEvent.click(dock.getByRole("button", { name: "Send" })));
    expect(done).toMatchObject([{ type: "decide", option: "changes", note: "Bigger" }]);
    expect(hours().state).toBe("building");
  });

  it("has no answer that Escape could take for a no", () => {
    const { options } = load("QuickReady").decisions[0]!;
    expect(inOrder(options).map((o) => o.id)).toEqual(["keep", "changes", "test", "drop"]);
  });

  it("leaves the board at once when it is dropped", async () => {
    const dock = show("QuickReady");
    await act(async () => void fireEvent.click(dock.getByRole("button", { name: "Drop" })));
    await waitFor(() => expect(currentScene()!.factory!.cards.some((c) => c.id === TASK)).toBe(false));
  });
});

it("knows its own questions from those any task has", () => {
  const quick = { quick: { tokens: 1, cap: 2, suite: null, workedMs: 0 } };
  expect(quickAsk({ id: "quick-cap-56-1" }, quick)).toBe("cap");
  expect(quickAsk({ id: "result-56-A" }, quick)).toBe("result");
  expect(quickAsk({ id: "result-52-A" }, card(52))).toBeNull();
  expect(quickAsk({ id: "merge-56" }, quick)).toBeNull();
});

it("says only the numbers a runner gives, and a place as a person counts lines", () => {
  expect(suiteLine(null)).toBe("Running the whole suite");
  expect(suiteLine({ done: 211, total: null })).toBe("Running the whole suite: 211 so far");
  expect(placeOfFault({ file: "src/pages/home.test.tsx", line: 8 })).toBe("home.test.tsx:9");
  expect(placeOfFault({ file: "src/pages/home.test.tsx", line: null })).toBe("home.test.tsx");
  expect(placeOfFault({ file: null, line: 8 })).toBe("");
});
