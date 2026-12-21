import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { AgentEntry, AgentProvider, AgentStatus, AgentTask } from "@/bindings";
import { resetFollow, useFollow } from "../follow/followStore";
import { useAgents } from "../store";
import { SessionWidget } from "./SessionWidget";
import { newSession, useSessionsUi } from "./sessionsState";
import { useSessionSlots } from "./sessionSlots";

const mocks = vi.hoisted(() => ({
  switchToSession: vi.fn(async () => {}),
  answerQuestion: vi.fn(async () => {}),
  openTask: vi.fn(),
  openHome: vi.fn(),
}));
vi.mock("../sessionEnvironmentSwitch", () => ({ switchToSession: mocks.switchToSession }));
vi.mock("../store", async (original) => ({
  ...(await original<typeof import("../store")>()),
  answerQuestion: mocks.answerQuestion,
  openTask: mocks.openTask,
  openHome: mocks.openHome,
}));

const provider = {
  id: "claude",
  name: "Claude Code",
  command: "claude",
  installed: true,
  commands: [],
  config: [],
  thoughtLevels: {},
  env: {},
  source: { kind: "builtin" },
} as unknown as AgentProvider;

const task = (id: string, status: AgentStatus, updatedMs: number): AgentTask =>
  ({
    id,
    title: `Task ${id}`,
    provider: "claude",
    status,
    isolation: "local",
    branch: null,
    cwd: "/dev/app",
    createdMs: 1,
    updatedMs,
    config: [],
    commands: [],
    queue: [],
    usage: null,
  }) as unknown as AgentTask;

function seed(
  tasks: AgentTask[],
  extra: { docked?: string; unread?: string[]; entries?: [string, AgentEntry[]][] } = {},
) {
  useAgents.setState((s) => ({
    providers: [provider],
    draft: { ...s.draft, provider: "claude" },
    tasks: new Map(tasks.map((t) => [t.id, t])),
    unread: new Set(extra.unread ?? []),
    entries: new Map(extra.entries ?? tasks.map((t) => [t.id, []])),
    docked: extra.docked ?? null,
  }));
}

// Labels end with the slot's key (". ⌃⌥1") when the keymap binds one; the tests read the rest.
const slots = () =>
  screen.queryAllByTestId("session-slot").map((b) => (b.getAttribute("aria-label") ?? "").replace(/\. \S+$/, ""));

beforeEach(() => {
  useSessionsUi.setState({ open: false, select: null, status: new Map() });
  useSessionSlots.setState({ shown: [] });
});
afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("session buttons", () => {
  it("keeps the current session's name, and shows the sessions you were in last beside it", () => {
    seed(
      [
        task("a", "ready", 9),
        task("b", "ready", 5),
        task("c", "running", 7),
        task("d", "ready", 1),
        task("e", "ready", 3),
      ],
      {
        docked: "a",
        unread: ["b"],
      },
    );
    render(<SessionWidget />);
    expect(screen.getByRole("button", { name: "Switch Session" })).toHaveTextContent("Task a");
    expect(slots()).toEqual(["Task c. Running", "Task b. Finished, unread", "Task e. Finished"]);
  });

  it("leaves out a session whose worktree was removed, unless it asks you something", () => {
    const removed = { ...task("r", "ready", 20), isolation: "worktree" } as AgentTask;
    seed([task("a", "ready", 9), removed, task("b", "ready", 5)], { docked: "a" });
    const gone = {
      task: "r",
      worktree: true,
      worktreeRemoved: true,
      branchExists: true,
      unmerged: 0,
      commits: 0,
      target: null,
      uncommitted: 0,
    };
    useSessionsUi.setState({ status: new Map([["r", gone]]) });
    render(<SessionWidget />);
    expect(slots()).toEqual(["Task b. Finished"]);
  });

  it("makes room for a session with a question for you", () => {
    seed([task("a", "ready", 9), task("b", "ready", 8), task("c", "ready", 7), task("q", "needsInput", 1)], {
      docked: "a",
    });
    render(<SessionWidget />);
    expect(slots()).toContain("Task q. Needs you");
  });

  it("keeps the followed session open while its chat is behind the files it changes", () => {
    seed([task("a", "running", 9), task("b", "ready", 8)]);
    useFollow.setState({ task: "a", active: true });
    render(<SessionWidget />);
    expect(document.querySelector("[data-session-open]")!.textContent).toContain("Task a");
    expect(screen.getByTestId("lead-marks")).toBeTruthy();
    act(() => resetFollow());
    expect(screen.queryByTestId("lead-marks")).toBeNull();
  });

  it("opens the session you click where it is: no other one moves", () => {
    seed([task("a", "ready", 9), task("b", "ready", 8), task("c", "ready", 7), task("d", "ready", 6)], { docked: "a" });
    render(<SessionWidget />);
    // Every place in order, the open one by its name.
    const places = () =>
      [...document.querySelectorAll("[data-session-open], [data-testid=session-slot]")].map((el) =>
        el.matches("[data-session-open]")
          ? `open ${el.querySelector("button")!.textContent}`
          : /Task \w/.exec(el.getAttribute("aria-label")!)![0],
      );
    expect(places()).toEqual(["open Task a", "Task b", "Task c", "Task d"]);
    fireEvent.click(screen.getByRole("button", { name: /^Task c\. Finished/ }));
    expect(mocks.switchToSession).toHaveBeenCalledWith("c");
    act(() => useAgents.setState({ docked: "c" }));
    expect(places()).toEqual(["Task a", "Task b", "open Task c", "Task d"]);
  });

  it("answers a session's question from its card without switching", async () => {
    const question: AgentEntry = {
      type: "question",
      id: "q1",
      title: "Roles",
      questions: [
        {
          question: "Keep GET /roles?",
          options: [{ label: "Keep it" }, { label: "Remove it" }],
        },
      ],
      chosen: null,
    } as AgentEntry;
    seed([task("a", "ready", 9), task("q", "needsInput", 1)], { docked: "a", entries: [["q", [question]]] });
    render(<SessionWidget />);
    fireEvent.mouseEnter(screen.getByRole("button", { name: /^Task q\. Needs you/ }));
    const card = screen.getByRole("dialog", { name: "Task q" });
    expect(card).toHaveTextContent("Has a question for you");
    fireEvent.click(within(card).getByRole("radio", { name: /Remove it/ }));
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: /Answer/ }));
    });
    expect(mocks.answerQuestion).toHaveBeenCalledWith("q", "q1", JSON.stringify({ "Keep GET /roles?": ["Remove it"] }));
    expect(mocks.switchToSession).not.toHaveBeenCalled();
    expect(card).toHaveTextContent("Sent “Remove it” · it goes on without you");
  });

  it("opens Sessions from +, and the full page when New Session is pressed again", () => {
    seed([]);
    render(<SessionWidget />);
    expect(slots()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: /^New Session/ }));
    expect(useSessionsUi.getState().open).toBe(true);
    act(() => newSession());
    expect(useSessionsUi.getState().open).toBe(false);
    expect(mocks.openHome).toHaveBeenCalledOnce();
  });
});
