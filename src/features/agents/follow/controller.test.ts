import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEntry, AgentTask } from "@/bindings";
import { agentMayReveal } from "@/platform/agentReveal";
import { getFileDecoration, provideEditorService, type EditorService } from "@/workbench/contributions";

const mocks = vi.hoisted(() => ({ files: new Set<string>() }));
vi.mock("@/bindings", async (original) => {
  const actual = await original<typeof import("@/bindings")>();
  const ok = (data: unknown) => Promise.resolve({ status: "ok", data });
  const missing = (path: string) =>
    Promise.resolve({ status: "error", error: { kind: "notFound", message: `${path}: No such file or directory` } });
  return {
    ...actual,
    commands: {
      ...actual.commands,
      fsProbe: (path: string) =>
        mocks.files.has(path) ? ok({ size: 1, binary: false, tooLarge: false }) : missing(path),
      fsReadText: (path: string) => (mocks.files.has(path) ? ok("x\n") : missing(path)),
      agentBaseText: () => ok(null),
      agentRevealEdits: () => ok(null),
    },
  };
});
import { useAgents } from "../store";
import { activateFollowController } from "./controller";
import { AWAY, FOLLOWING, isFollowing } from "./followState";
import { resetFollow, switchOff, taskStyle, useFollow } from "./followStore";
import { goBack, goToStep, skipToNow, startFollowing } from "./pacer";
import type { ToolEntry } from "./model";

const A = "/w/a.ts";
const NEW = "/w/new.ts";

const user: AgentEntry = { type: "user", text: "go", attachments: [] };
const edit = (id: string, path: string, status: ToolEntry["status"], kind = "edit"): ToolEntry => ({
  type: "tool",
  id,
  title: id,
  kind,
  status,
  locations: [path],
  focus: { path, line: 2 },
  output: null,
  diffs: [],
});

const setEntries = (list: AgentEntry[]) => useAgents.setState({ entries: new Map([["t1", list]]) });
const opened = () => openFile.mock.calls.map((c) => c[0]);
/** The probes and opens are promise chains: a timer runs once they are through. */
const flush = () => new Promise((r) => setTimeout(r, 0));

const openFile = vi.fn(async (_path: string, _options?: unknown) => {});
let dispose: (() => void) | null = null;

/** The window with Follow switched on; `on` false: as it opens. */
function start(entries: AgentEntry[] = [user], on = true) {
  setEntries(entries);
  useFollow.setState({ on });
  dispose = activateFollowController();
}

beforeEach(() => {
  mocks.files.clear();
  openFile.mockClear();
  provideEditorService({
    openFile,
    openInput: vi.fn(async () => {}),
    activeInput: () => null,
    onActiveInputChange: (fn: typeof onTab) => {
      onTab = fn;
      return () => {};
    },
  } as unknown as EditorService);
  useAgents.setState({
    tasks: new Map([["t1", { id: "t1", status: "running", provider: "claude", title: "t1" } as AgentTask]]),
    docked: null,
  });
});

afterEach(() => {
  vi.useRealTimers();
  dispose?.();
  dispose = null;
  provideEditorService(undefined);
  resetFollow();
});

let onTab: ((input: { kind: string; path?: string } | null) => void) | undefined;

describe("following at the user's pace", () => {
  it("shows the first step, and the next one only once there was time to read", async () => {
    vi.useFakeTimers();
    for (const f of [A, NEW]) mocks.files.add(f);
    start();
    setEntries([user, edit("e1", A, "completed")]);
    await vi.advanceTimersByTimeAsync(10);
    expect(opened()).toContain(A);
    setEntries([user, edit("e1", A, "completed"), edit("e2", NEW, "completed")]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(opened()).not.toContain(NEW);
    expect(useFollow.getState().at).toBe("e1");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(opened().at(-1)).toBe(NEW);
    expect(useFollow.getState().at).toBe("e2");
  });

  it("shows the first step of a new message at once: what came before it is read", async () => {
    vi.useFakeTimers();
    for (const f of [A, NEW]) mocks.files.add(f);
    start();
    setEntries([user, edit("e1", A, "completed")]);
    await vi.advanceTimersByTimeAsync(10);
    setEntries([user, edit("e1", A, "completed"), user]);
    await vi.advanceTimersByTimeAsync(10);
    setEntries([user, edit("e1", A, "completed"), user, edit("e2", NEW, "completed")]);
    await vi.advanceTimersByTimeAsync(10);
    expect(useFollow.getState().at).toBe("e2");
    expect(opened().at(-1)).toBe(NEW);
  });

  it("stays on a step the user holds, and goes on from there", async () => {
    vi.useFakeTimers();
    for (const f of [A, NEW]) mocks.files.add(f);
    start();
    setEntries([user, edit("e1", A, "completed")]);
    useFollow.setState({ held: true });
    setEntries([user, edit("e1", A, "completed"), edit("e2", NEW, "completed")]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(useFollow.getState().at).toBe("e1");
    skipToNow();
    expect(useFollow.getState()).toMatchObject({ at: "e2", held: false });
  });

  it("keeps the place of a user who opens another file, and goes back to it", async () => {
    vi.useFakeTimers();
    for (const f of [A, NEW]) mocks.files.add(f);
    start();
    setEntries([user, edit("e1", A, "completed")]);
    await vi.advanceTimersByTimeAsync(5_000);
    onTab?.({ kind: "file", path: "/w/mine.ts" });
    setEntries([user, edit("e1", A, "completed"), edit("e2", NEW, "completed")]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(useFollow.getState()).toMatchObject({ at: "e1", opened: "mine.ts" });
    expect(isFollowing(useFollow.getState().follow)).toBe(false);
    expect(opened()).not.toContain(NEW);
    goBack();
    await vi.advanceTimersByTimeAsync(10);
    expect(opened().at(-1)).toBe(A);
  });

  it("counts what was done before it started following as read", async () => {
    mocks.files.add(A);
    start([user, edit("e1", A, "completed")]);
    await flush();
    expect(opened()).toEqual([]);
    expect(useFollow.getState()).toMatchObject({ at: "e1", furthest: "e1" });
  });

  it("goes to the step before when the one shown fails", () => {
    start();
    setEntries([user, edit("e1", A, "completed")]);
    setEntries([user, edit("e1", A, "completed"), edit("e2", NEW, "running")]);
    skipToNow();
    setEntries([user, edit("e1", A, "completed"), edit("e2", NEW, "failed")]);
    expect(useFollow.getState().at).toBe("e1");
  });
});

describe("with Follow off", () => {
  it("moves nothing while the agent works, over messages and turns", async () => {
    vi.useFakeTimers();
    for (const f of [A, NEW]) mocks.files.add(f);
    start([user], false);
    setEntries([user, edit("e1", A, "completed")]);
    await vi.advanceTimersByTimeAsync(60_000);
    setEntries([user, edit("e1", A, "completed"), user, edit("e2", NEW, "completed")]);
    await vi.advanceTimersByTimeAsync(60_000);
    onTab?.({ kind: "file", path: A });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(openFile).not.toHaveBeenCalled();
    expect(useFollow.getState()).toMatchObject({ on: false, open: false, follow: AWAY, at: "e2", furthest: "e2" });
    expect(agentMayReveal()).toBe(false);
  });

  it("goes to what the agent does now when it is switched on, and stays when switched off", async () => {
    vi.useFakeTimers();
    for (const f of [A, NEW]) mocks.files.add(f);
    start([user], false);
    setEntries([user, edit("e1", A, "completed")]);
    startFollowing();
    await vi.advanceTimersByTimeAsync(10);
    expect(opened().at(-1)).toBe(A);
    expect(useFollow.getState()).toMatchObject({ open: true, follow: FOLLOWING, at: "e1" });
    switchOff();
    openFile.mockClear();
    setEntries([user, edit("e1", A, "completed"), edit("e2", NEW, "completed")]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(openFile).not.toHaveBeenCalled();
    expect(useFollow.getState().open).toBe(false);
  });

  it("shows the one step the user asks for, and goes no further", async () => {
    vi.useFakeTimers();
    for (const f of [A, NEW]) mocks.files.add(f);
    start([user], false);
    setEntries([user, edit("e1", A, "completed")]);
    goToStep("e1");
    await vi.advanceTimersByTimeAsync(10);
    expect(opened().at(-1)).toBe(A);
    setEntries([user, edit("e1", A, "completed"), edit("e2", NEW, "completed")]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(opened()).not.toContain(NEW);
    expect(useFollow.getState()).toMatchObject({ on: false, at: "e1" });
  });
});

describe("Follow opens only what it can open", () => {
  it("opens a file the agent creates once its edit is done, not while the file doesn't exist", async () => {
    start();
    setEntries([user, edit("e1", NEW, "running")]);
    await flush();
    expect(opened()).toEqual([]);
    mocks.files.add(NEW);
    setEntries([user, edit("e1", NEW, "completed")]);
    await flush();
    await flush();
    expect(opened()).toEqual([NEW]);
  });

  it("doesn't open a file the agent is deleting", async () => {
    mocks.files.add(A);
    start();
    setEntries([user, edit("d1", A, "running", "delete")]);
    await flush();
    expect(opened()).toEqual([]);
  });
});

it("takes a task that names no agent, and gives it the neutral style", () => {
  start();
  const nameless = { id: "t2", status: "running", isolation: "local" } as AgentTask;
  expect(() => useAgents.setState((s) => ({ tasks: new Map(s.tasks).set("t2", nameless) }))).not.toThrow();
  expect(taskStyle("t2").icon).toBe("toolwindow-agents");
  expect(taskStyle("t1").icon).toBe("agent-claude");
});

it("marks the files an agent changed with its logo, in the Project view and on the tab", () => {
  start([user, edit("e1", A, "completed"), edit("e2", NEW, "running")]);
  expect(getFileDecoration(A)).toMatchObject({
    suffix: [{ text: "", icon: "agent-claude", label: "Changed by claude" }],
    mark: "agent-claude",
  });
  expect(getFileDecoration(NEW)).toMatchObject({ mark: "agent-claude", tooltip: "claude is editing" });
});

describe("a session chosen by its id", () => {
  const two = () => {
    const task = (id: string) => ({ id, status: "running", provider: "claude", title: id }) as AgentTask;
    useAgents.setState({
      tasks: new Map([
        ["t1", task("t1")],
        ["t2", task("t2")],
      ]),
      docked: "t1",
    });
  };

  it("is followed instead of the docked one, until none is chosen", () => {
    two();
    start();
    expect(useFollow.getState().task).toBe("t1");
    useFollow.setState({ picked: "t2" });
    expect(useFollow.getState().task).toBe("t2");
    useFollow.setState({ picked: null });
    expect(useFollow.getState().task).toBe("t1");
  });

  it("gives way to a session docked after it", () => {
    two();
    start();
    useFollow.setState({ picked: "t2" });
    useAgents.setState({ docked: "t2" });
    useAgents.setState({ docked: "t1" });
    expect(useFollow.getState()).toMatchObject({ task: "t1", picked: null });
  });
});
