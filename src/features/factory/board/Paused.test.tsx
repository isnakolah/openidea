import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAction } from "@/platform/actions";
import type { FactorySnapshot } from "@/platform/ipc";
import { ToolWindowShownProvider } from "@/workbench/contributions";
import { pausedTeam } from "../sample/people";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { LeadHeader, LeadTitle } from "./Lead";
import { PausedSign } from "./Paused";

const still = vi.hoisted(() => ({
  agents: [] as { id: string; title: string }[],
  runs: [] as { name: string }[],
  stop: vi.fn(async () => undefined),
}));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  runningAgentTasks: async () => still.agents,
  runningProcesses: async () => still.runs,
  stopRunningProcesses: still.stop,
}));

const base = tableForTwo();
const members = pausedTeam(base.members).map((m) => (m.role === "lead" ? m : { ...m, session: `s-${m.name}` }));
const paused: FactorySnapshot = { ...base, members, paused: true, pausedReason: null };
const on = members.filter((m) => m.role !== "lead" && m.task !== null && m.state === "paused");
const WHY = "Release day at Acme, so nobody merges before Ida Holm says so";

/** The Lead's line, and the page beside it. */
function Screen({ line }: { line: boolean }) {
  const factory = useFactory((s) => s.factory)!;
  return (
    <>
      <ToolWindowShownProvider value={line}>
        <header hidden={!line}>
          <LeadTitle />
          <LeadHeader />
        </header>
      </ToolWindowShownProvider>
      <PausedSign factory={factory} />
      <button type="button" data-work-view="board" aria-current="page">
        Board
      </button>
    </>
  );
}

const resume = vi.fn();
let off = () => {};
beforeEach(() => {
  resume.mockReset();
  still.stop.mockClear();
  off = registerAction({ id: "factory.resume", title: "Resume the Factory", run: resume });
});
afterEach(() => {
  cleanup();
  off();
  still.agents = [];
  still.runs = [];
});

async function show(over: Partial<FactorySnapshot> = {}, line = true) {
  useFactory.setState({ ...useFactory.getInitialState(), factory: { ...paused, ...over } }, true);
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(<Screen line={line} />);
  });
  return view;
}
const state = () => document.querySelector<HTMLElement>("[data-paused-state]")!;
const sign = () => document.querySelector<HTMLElement>("[data-paused-sign]");
const button = () => screen.getByRole("button", { name: "Resume the Factory" });

describe("the Lead's line", () => {
  it("says paused, and the rest in the tooltip of the word and of Resume", async () => {
    await show();
    expect(on.length).toBeGreaterThan(2);
    const whole = `The factory is paused. Every step so far is saved.\nStopped: ${on.length} agents.`;
    expect(state().textContent).toBe("paused");
    expect(state()).toHaveAttribute("data-tooltip", whole);
    expect(button()).toHaveAttribute("data-tooltip", `Resume the Factory\n${whole}`);
    expect(button()).toHaveAccessibleDescription(whole);
    expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull();
    expect(sign()).toBeNull();
    await act(async () => void fireEvent.click(button()));
    expect(resume).toHaveBeenCalledOnce();
  });

  it("shows why it was paused after the word, whole in the tooltip", async () => {
    await show({ pausedReason: WHY });
    expect([...state().children].map((part) => part.textContent)).toEqual(["paused", WHY]);
    expect(state().dataset.tooltip).toBe(`The factory is paused.\n${WHY}\nStopped: ${on.length} agents.`);
  });

  it("says pausing while somebody still ends a step", async () => {
    still.agents = [{ id: `s-${on[0]!.name}`, title: "x" }];
    await show();
    expect(state().textContent).toBe("pausing");
    expect(state().dataset.tooltip).toBe(
      "Everyone stops at the next safe point. Every step so far is saved.\n" +
        `Stopped: ${on.length - 1} agents. 1 agent is ending its step.`,
    );
    expect(button()).toBeVisible();
  });

  it("says so when nobody was at work", async () => {
    await show({ members: members.map((m) => ({ ...m, task: null })) });
    expect(state().dataset.tooltip).toMatch(/\nNo agent was at work\.$/);
  });

  it("names what of the window still runs, stops it, and leaves the keyboard on Resume", async () => {
    still.runs = [{ name: "orders-api" }, { name: "web" }];
    await show();
    expect(state().dataset.tooltip).toMatch(/Still running: 2 runs\.$/);
    fireEvent.click(screen.getByRole("button", { name: "Stop orders-api, web" }));
    expect(still.stop).toHaveBeenCalledWith(false);
    expect(button()).toHaveFocus();
  });

  it("keeps the keyboard on the button that resumed it", async () => {
    await show();
    const pressed = button();
    act(() => pressed.focus());
    act(() => useFactory.setState({ factory: base }));
    expect(state()).toBeNull();
    expect(screen.getByRole("button", { name: "Pause the Factory" })).toBe(pressed);
    expect(pressed).toHaveFocus();
    expect(pressed).toHaveAttribute("data-tooltip", "Pause the Factory");
  });

  it("says both when the Lead does not answer either", async () => {
    await show({ members: members.map((m) => (m.role === "lead" ? { ...m, state: "notAnswering" as const } : m)) });
    expect(screen.getByText("not answering")).toBeVisible();
    expect(state()).toHaveTextContent("paused");
  });
});

describe("while the Lead's window is hidden", () => {
  it("shows the state and Resume over the page, until the line is back", async () => {
    const view = await show({ pausedReason: WHY }, false);
    expect(sign()).toHaveTextContent(`Paused${WHY}`);
    expect(sign()!.querySelector("i[data-tone=warn]")).not.toBeNull();
    fireEvent.click(button());
    expect(resume).toHaveBeenCalledOnce();
    await act(async () => view.rerender(<Screen line />));
    expect(sign()).toBeNull();
    expect(button()).toBeVisible();
  });

  it("hands the keyboard to the page when it goes with its button", async () => {
    await show({}, false);
    act(() => button().focus());
    act(() => useFactory.setState({ factory: base }));
    expect(sign()).toBeNull();
    expect(screen.getByRole("button", { name: "Board" })).toHaveFocus();
  });

  it("is not there while the factory works, or can't be changed from here", async () => {
    await show({ paused: false }, false);
    expect(sign()).toBeNull();
    cleanup();
    await show({ external: "inspect" }, false);
    expect(sign()).toBeNull();
    cleanup();
    await show({ host: { ...base.host, connected: false } }, false);
    expect(sign()).toBeNull();
  });
});
