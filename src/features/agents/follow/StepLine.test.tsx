import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { AgentTask } from "@/bindings";

const mocks = vi.hoisted(() => ({ setPaused: vi.fn(async () => ({ status: "ok", data: null })) }));
vi.mock("@/bindings", async (original) => {
  const actual = await original<typeof import("@/bindings")>();
  return { ...actual, commands: { ...actual.commands, agentSetPaused: mocks.setPaused } };
});
vi.mock("./showStep", () => ({ showStep: vi.fn(async () => {}) }));
import { claimYours, useYours } from "@/platform/yours";
import { applyPauseState, usePause } from "../pause";
import { useAgents } from "../store";
import { FOLLOWING } from "./followState";
import { lookAway, resetFollow, useFollow } from "./followStore";
import { StageLine, StepLine } from "./StepLine";
import type { Step } from "./steps";

const step = (id: string, title: string, turn = 1): Step =>
  ({ id, title, why: `Why ${id}.`, turn, place: "code", calls: [], path: `/p/${id}`, running: false }) as Step;
const steps = [step("a", "First"), step("b", "Second"), step("c", "Third")];

beforeEach(() => {
  vi.clearAllMocks();
  useAgents.setState({
    tasks: new Map([
      [
        "t",
        {
          id: "t",
          status: "running",
          provider: "claude",
          toolProfile: "workbench",
          title: "T",
          cwd: "/p",
        } as AgentTask,
      ],
    ]),
  });
  useFollow.setState({
    on: true,
    follow: FOLLOWING,
    task: "t",
    active: true,
    open: true,
    steps,
    at: "a",
    furthest: "a",
    pace: "read",
  });
});
afterEach(() => {
  resetFollow();
  useYours.setState({ items: [] });
  usePause.setState({ states: new Map() });
});

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("the step line", () => {
  it("says which step this is, what it does and how far the agent is", () => {
    render(<StepLine />);
    for (const text of ["1 of 3", "First", "Why a.", "2 steps ahead"]) expect(screen.getByText(text)).toBeTruthy();
  });

  it("never says who of a factory works, only that someone does", () => {
    const task = useAgents.getState().tasks.get("t")!;
    const factory = { project: "p", member: "Tester-1", role: "tester", task: 7 };
    useAgents.setState({ tasks: new Map([["t", { ...task, factory } as AgentTask]]) });
    const { container } = render(<StepLine />);
    expect(screen.getByRole("region", { name: "Steps" })).toBeTruthy();
    expect(screen.getByRole("status", { name: "Working…" })).toBeTruthy();
    expect(screen.queryByTestId("lead-marks")).toBeNull();
    expect(container.innerHTML).not.toMatch(/tester|T1/i);
  });

  it("leaves the place under the work to the Live view that has the steps", () => {
    const { container } = render(<StageLine />);
    expect(screen.getByTestId("step-line")).toBeTruthy();
    act(() => useFollow.setState({ inPlace: "t" }));
    expect(container).toBeEmptyDOMElement();
  });

  it("stays in its Live view once everything is done", () => {
    useFollow.setState({ open: false, active: false, inPlace: "t", at: "c" });
    render(<StepLine inside />);
    expect(screen.getByText("3 of 3")).toBeTruthy();
    click("How Steps Turn");
    expect(screen.queryByRole("menuitem", { name: "Hide the Steps" })).toBeNull();
  });

  it("holds the step, and goes to the next one on Continue", () => {
    render(<StepLine />);
    click("Hold");
    expect(useFollow.getState().held).toBe(true);
    click("Continue");
    expect(useFollow.getState()).toMatchObject({ at: "b", held: false });
  });

  it("turns one by one, or skips to now", () => {
    render(<StepLine />);
    click("Next Step");
    expect(screen.getByText("Second")).toBeTruthy();
    click("Previous Step");
    expect(useFollow.getState()).toMatchObject({ at: "a", held: true });
    click("Skip to Now");
    expect(useFollow.getState().at).toBe("c");
    expect(screen.getByText("Working on the next step")).toBeTruthy();
  });

  it("keeps the place of a user who opened another file", () => {
    render(<StepLine />);
    act(() => lookAway("mine.ts"));
    expect(screen.getByText("You opened mine.ts")).toBeTruthy();
    click("Go Back");
    expect(screen.getByText("First")).toBeTruthy();
  });

  it("gives back a file the user typed in", () => {
    const giveBack = vi.fn();
    claimYours({ id: "file:/p/x.ts", label: "x.ts", task: "t", giveBack });
    render(<StepLine />);
    expect(screen.getByText("x.ts is yours")).toBeTruthy();
    click("Give It Back");
    expect(giveBack).toHaveBeenCalled();
  });

  it("hands the lead back", () => {
    applyPauseState({ taskId: "t", paused: true, held: null });
    render(<StepLine />);
    expect(screen.getByText("You have the lead")).toBeTruthy();
    click("Hand Back");
    expect(mocks.setPaused).toHaveBeenCalledWith("t", false, null);
  });

  it("doesn't jump when the agent finishes first, and offers the changes at the end", () => {
    useFollow.setState({ active: false });
    render(<StepLine />);
    expect(screen.getByText("Finished, 2 steps left")).toBeTruthy();
    expect(screen.getByText("First")).toBeTruthy();
    click("Skip to Now");
    expect(screen.getByRole("button", { name: "Review Changes" })).toBeTruthy();
  });

  it("shows the title made from the call alone when the agent said nothing", () => {
    const call = {
      type: "tool",
      id: "c",
      title: "Edit orders.ts",
      kind: "edit",
      status: "completed",
      locations: [],
      diffs: [],
    };
    const bare = { ...step("c", "Edit orders.ts"), why: "", path: "/p/orders.ts", calls: [call] } as unknown as Step;
    useFollow.setState({ steps: [bare], at: "c", furthest: "c", active: false });
    const { container } = render(<StepLine />);
    expect(screen.getByText("Edit orders.ts")).toBeTruthy();
    expect(container).not.toHaveTextContent(/Changed|Editing/);
    expect(container.querySelector("[class*=why]")).toBeNull();
  });

  it("stops following from the line", () => {
    render(<StepLine />);
    click("Stop Following");
    expect(useFollow.getState()).toMatchObject({ on: false, open: false });
    expect(screen.queryByTestId("step-line")).toBeNull();
  });

  it("turns by hand, and has nothing to stop, when one step is looked at with Follow off", () => {
    useFollow.setState({ on: false, held: true });
    render(<StepLine />);
    expect(screen.queryByRole("button", { name: "Stop Following" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Next Step" }).length).toBeGreaterThan(0);
  });

  it("is not there without steps to turn", () => {
    useFollow.setState({ open: false });
    const { container } = render(<StepLine />);
    expect(container).toBeEmptyDOMElement();
  });
});
