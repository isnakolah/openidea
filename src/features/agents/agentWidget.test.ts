import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { AgentChange, AgentEntry, AgentStatus, AgentTask } from "@/bindings";
import { tx } from "@/platform/i18n";
import {
  costToday,
  currentStep,
  labelDelay,
  planProgress,
  widgetKey,
  widgetLabel,
  widgetState,
  workItemKey,
  type WidgetInput,
} from "./agentWidget";
import { useThrottled } from "./widgetThrottle";

function task(id: string, status: AgentStatus, updatedMs: number, extra: Partial<AgentTask> = {}): AgentTask {
  return {
    id,
    title: id,
    provider: "claude",
    model: null,
    status,
    isolation: "worktree",
    cwd: "/w",
    branch: `agent/${id}`,
    base: "main",
    baseCommit: "abc",
    error: null,
    createdMs: updatedMs,
    updatedMs,
    config: [],
    commands: [],
    usage: null,
    queue: [],
    ...extra,
  } as AgentTask;
}

const input = (tasks: AgentTask[], extra: Partial<WidgetInput> = {}): WidgetInput => ({
  tasks,
  unread: new Set(),
  entries: new Map(),
  changes: new Map(),
  ...extra,
});

const permission = (command: string | null): AgentEntry => ({
  type: "permission",
  id: 1,
  title: "Run",
  command,
  options: [{ id: "allow", name: "Allow", kind: "allow_once" }],
  chosen: null,
});

const tool = (title: string, status: "running" | "completed"): AgentEntry =>
  ({ type: "tool", id: title, title, kind: "execute", status, locations: [], output: null, diffs: [] }) as AgentEntry;

const change = (added: number, removed: number) => ({ added, removed }) as AgentChange;

describe("workItemKey", () => {
  it("names the issue, the ticket or the shortened title", () => {
    expect(workItemKey({ branch: "agent/8447-exhaustiveness", title: "x" })).toBe("#8447");
    expect(workItemKey({ branch: "agent/eng-212-read-stack", title: "x" })).toBe("ENG-212");
    expect(workItemKey({ branch: "feature/foo", title: "Fix the recompile check (#8423)" })).toBe("#8423");
    expect(workItemKey({ branch: null, title: "Read PULUMI-12 outputs" })).toBe("PULUMI-12");
    expect(workItemKey({ branch: "agent/move-docker", title: "Move docker/ to infra" })).toBe("Move docker/ to infra");
    expect(workItemKey({ branch: null, title: "Project layout restructuring of everything" })).toBe(
      "Project layout restruct…",
    );
  });
});

describe("widgetState", () => {
  it("is quiet without work", () => {
    expect(widgetState(input([]))).toEqual({ kind: "quiet" });
    expect(widgetState(input([task("old", "ready", 1)]))).toEqual({ kind: "quiet" });
  });

  it("puts a waiting request first, naming its verb and how many more wait", () => {
    const tasks = [
      task("8447-a", "running", 5),
      task("8423-b", "ready", 6),
      task("eng-212-c", "needsInput", 2),
      task("9000-d", "needsInput", 4),
    ];
    const state = widgetState(
      input(tasks, { unread: new Set(["8423-b"]), entries: new Map([["eng-212-c", [permission("cargo test")]]]) }),
    );
    expect(state).toMatchObject({ kind: "needs", item: "ENG-212", request: "command", more: 1 });
    expect(widgetLabel(state, tx, () => "Claude Code")).toEqual({
      verb: "Allow command",
      item: "ENG-212",
      badge: "+1",
      sentence: "Allow command for ENG-212, 1 more waiting on you",
    });
  });

  it("counts a question asked while the agent works as waiting", () => {
    const question: AgentEntry = { type: "question", id: "q", title: "Which stack?", questions: [], chosen: null };
    const state = widgetState(input([task("eng-212", "running", 1)], { entries: new Map([["eng-212", [question]]]) }));
    expect(state).toMatchObject({ kind: "needs", request: "question" });
    expect(widgetLabel(state, tx, () => "").sentence).toBe("Answer ENG-212");
  });

  it("counts a session whose prepared commit waits for the user as waiting for them", () => {
    const tasks = [task("eng-212", "running", 1), task("9000-d", "ready", 2)];
    const state = widgetState(input(tasks, { awaitingCommit: new Set(["9000-d"]) }));
    expect(state).toMatchObject({ kind: "needs", item: "#9000", request: "commit" });
    expect(widgetLabel(state, tx, () => "")).toMatchObject({
      verb: "Waiting for you",
      sentence: "#9000 is waiting for you to commit",
    });
  });

  it("counts a session whose prepared push waits for the user as waiting for them", () => {
    const tasks = [task("eng-212", "running", 1), task("9000-d", "ready", 2)];
    const state = widgetState(input(tasks, { awaitingPush: new Set(["9000-d"]) }));
    expect(state).toMatchObject({ kind: "needs", item: "#9000", request: "push" });
    expect(widgetLabel(state, tx, () => "")).toMatchObject({
      verb: "Waiting for you",
      sentence: "#9000 is waiting for you to push",
    });
  });

  it("shows an unseen failure before ready work, and a usage limit by agent", () => {
    const tasks = [task("1-a", "ready", 9), task("2-b", "limited", 3), task("3-c", "failed", 1)];
    const unread = new Set(["1-a", "2-b", "3-c"]);
    const state = widgetState(input(tasks, { unread }));
    expect(state).toMatchObject({ kind: "failed", limited: true });
    expect(widgetLabel(state, tx, () => "Claude Code").sentence).toBe("Claude Code reached its usage limit");
    // A failure already seen no longer leads.
    expect(widgetState(input(tasks, { unread: new Set(["1-a"]) })).kind).toBe("ready");
  });

  it("offers unread ready work for review with its diff size", () => {
    const state = widgetState(
      input([task("8423-fix", "ready", 2)], {
        unread: new Set(["8423-fix"]),
        changes: new Map([["8423-fix", [change(40, 7), change(2, 0)]]]),
      }),
    );
    expect(state).toMatchObject({ kind: "ready", item: "#8423", added: 42, removed: 7 });
    expect(widgetLabel(state, tx, () => "").badge).toBe("+42 −7");
  });

  it("says what the newest running task does, with the running count", () => {
    const state = widgetState(
      input([task("a", "running", 1), task("b", "starting", 3)], {
        entries: new Map([["b", [tool("cargo nextest", "running")]]]),
      }),
    );
    expect(state).toMatchObject({ kind: "working", running: 2, step: { title: "cargo nextest" } });
    expect(widgetLabel(state, tx, () => "")).toMatchObject({ verb: "cargo nextest", badge: "2" });
  });

  it("ignores archived tasks", () => {
    expect(widgetState(input([task("a", "archived", 1)]))).toEqual({ kind: "quiet" });
  });
});

describe("conversation details", () => {
  it("reads the step of the current turn and the plan's progress", () => {
    const entries: AgentEntry[] = [
      { type: "user", text: "go", attachments: [] },
      tool("old", "completed"),
      {
        type: "plan",
        items: [
          { content: "a", status: "completed" },
          { content: "b", status: "pending" },
        ],
      },
      { type: "thought", text: "hm" },
    ];
    expect(currentStep(entries)).toEqual({ status: "Thinking…" });
    expect(currentStep([...entries, tool("Editing build.rs", "running")])).toEqual({ title: "Editing build.rs" });
    expect(planProgress(entries)).toEqual({ done: 1, total: 2 });
    expect(planProgress([])).toBeNull();
  });

  it("adds up today's spend in the main currency", () => {
    const now = new Date(2026, 11, 7, 15).getTime();
    const cost = (amount: number, currency = "USD") => ({ usage: { used: 0, size: 1, cost: { amount, currency } } });
    const tasks = [
      task("a", "ready", now - 1000, cost(1.5)),
      task("b", "ready", now - 2000, cost(1.62)),
      task("c", "ready", now - 86_400_000, cost(10)),
      task("d", "ready", now, cost(1, "credits")),
    ];
    const spent = costToday(tasks, now);
    expect(spent?.currency).toBe("USD");
    expect(spent?.amount).toBeCloseTo(3.12);
    expect(costToday([], now)).toBeNull();
  });
});

describe("label throttling", () => {
  afterEach(() => vi.useRealTimers());

  it("waits out the rest of the interval after a change", () => {
    expect(labelDelay(null, 1000)).toBe(0);
    expect(labelDelay(1000, 1500)).toBe(1500);
    expect(labelDelay(1000, 4000)).toBe(0);
  });

  it("changes the shown label at most once every two seconds, keeping the latest", () => {
    vi.useFakeTimers();
    const quiet = widgetState(input([]));
    const working = (step: string) =>
      widgetState(input([task("a", "running", 1)], { entries: new Map([["a", [tool(step, "running")]]]) }));
    const { result, rerender } = renderHook(({ state }) => useThrottled(state, widgetKey), {
      initialProps: { state: quiet },
    });
    rerender({ state: working("one") });
    act(() => void vi.advanceTimersByTime(0));
    expect(result.current).toMatchObject({ step: { title: "one" } });
    rerender({ state: working("two") });
    rerender({ state: working("three") });
    act(() => void vi.advanceTimersByTime(1000));
    expect(result.current).toMatchObject({ step: { title: "one" } });
    act(() => void vi.advanceTimersByTime(1000));
    expect(result.current).toMatchObject({ step: { title: "three" } });
  });
});
