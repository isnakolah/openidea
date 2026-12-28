import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentEntry, AgentTask } from "@/bindings";
import { useProject } from "@/platform/project";
import {
  provideEditorService,
  provideToolWindowService,
  useStage,
  type EditorService,
  type ToolWindowService,
} from "@/workbench/contributions";

const mocks = vi.hoisted(() => ({ reveal: vi.fn(), files: new Map<string, string>() }));
vi.mock("@/bindings", async (original) => {
  const actual = await original<typeof import("@/bindings")>();
  const ok = (data: unknown) => Promise.resolve({ status: "ok", data });
  const read = (path: string) =>
    mocks.files.has(path)
      ? ok(mocks.files.get(path))
      : Promise.resolve({ status: "error", error: { kind: "notFound", message: path } });
  return {
    ...actual,
    commands: {
      ...actual.commands,
      fsProbe: read,
      fsReadText: read,
      agentBaseText: () => ok(null),
      agentRevealEdits: (task: string | null) => (mocks.reveal(task), ok(null)),
    },
  };
});
import { useAgents } from "../store";
import { activateFollowController } from "./controller";
import { AWAY, FOLLOWING } from "./followState";
import { holdPlace, resetFollow, useFollow, type HeldPlace } from "./followStore";
import type { ToolEntry } from "./model";
import { startFollowing, turnStep } from "./pacer";
import { stepText } from "./snapshots";
import { stepsOf } from "./steps";

const user: AgentEntry = { type: "user", text: "go", attachments: [] };
const call = (id: string, over: Partial<ToolEntry>): ToolEntry => ({
  type: "tool",
  id,
  title: id,
  kind: "edit",
  status: "completed",
  locations: [],
  output: null,
  diffs: [],
  ...over,
});
const edit = (id: string, path: string) =>
  call(id, { locations: [path], diffs: [{ path, added: 1, removed: 1, oldText: "a", newText: `${id} text` }] });
const run = (id: string, surface: string, over: Partial<ToolEntry> = {}) =>
  call(id, { kind: "execute", surface, command: id, ...over });

const task = (id: string, cwd: string, over: Partial<AgentTask> = {}) =>
  ({ id, cwd, status: "running", provider: "claude", title: id, ...over }) as AgentTask;

const editors = { openFile: vi.fn(async () => {}), openInput: vi.fn(async () => {}) };
const windows = { show: vi.fn(), hide: vi.fn(), isVisible: vi.fn(() => false) };
let active: { kind: string; path?: string } | null = null;
let onTab: ((input: unknown) => void) | undefined;
let dispose: () => void;
const settle = () => new Promise((r) => setTimeout(r, 0));
const works = (id: string, entries: AgentEntry[]) =>
  useAgents.setState((s) => ({ entries: new Map(s.entries).set(id, entries) }));
const nothingMoved = () => {
  for (const fn of [editors.openFile, editors.openInput, windows.show, windows.hide]) expect(fn).not.toHaveBeenCalled();
  expect(useStage.getState()).toMatchObject({ frame: null });
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.files.clear();
  active = null;
  provideEditorService({
    ...editors,
    activeInput: () => active,
    onActiveInputChange: (fn: typeof onTab) => {
      onTab = fn;
      return () => {};
    },
  } as unknown as EditorService);
  provideToolWindowService(windows as unknown as ToolWindowService);
  useProject.setState({ project: { root: "/own" } as never });
  useAgents.setState({
    tasks: new Map([
      ["mine", task("mine", "/own")],
      ["far", task("far", "/trees/43")],
      ["other", task("other", "/trees/44")],
    ]),
    entries: new Map([
      ["mine", [user]],
      ["far", [user]],
      ["other", [user]],
    ]),
    docked: "mine",
  });
  useFollow.setState({ pace: "live" });
  dispose = activateFollowController();
});
afterEach(() => {
  dispose();
  resetFollow();
  useFollow.setState({ pace: "read" });
  provideEditorService(undefined);
  provideToolWindowService(undefined as unknown as ToolWindowService);
  useProject.setState({ project: null });
});

it("turns every kind of step where the Live view is, and moves nothing else", async () => {
  holdPlace("far");
  expect(useFollow.getState()).toMatchObject({ inPlace: "far", task: "far", active: true });
  const steps = [
    edit("e1", "/trees/43/a.ts"),
    run("b1", "build"),
    run("r1", "run"),
    run("d1", "database"),
    call("w1", { kind: "other", surface: "browser" }),
  ];
  for (const [i, step] of steps.entries()) {
    works("far", [user, ...steps.slice(0, i), step]);
    // oxlint-disable-next-line no-await-in-loop -- one step at a time, as the agent works
    await settle();
    expect(useFollow.getState().at).toBe(step.id);
  }
  turnStep(-1);
  await settle();
  expect(useFollow.getState()).toMatchObject({ at: "d1", held: true });
  nothingMoved();
  expect(mocks.reveal).toHaveBeenLastCalledWith(null);
});

it("keeps the file as each edit left it", async () => {
  holdPlace("far");
  const path = "/trees/43/a.ts";
  mocks.files.set(path, "e1 text\n");
  works("far", [user, edit("e1", path)]);
  await settle();
  mocks.files.set(path, "something else\n");
  const [step] = stepsOf([user, edit("e1", path)]);
  expect(await stepText("far", step!)).toEqual({ live: false, before: "a\n", after: "e1 text\n" });
});

it("sees a command end that changed inside the conversation", () => {
  const running = run("r1", "run", { status: "running" });
  const entries = [user, running];
  works("far", entries);
  holdPlace("far");
  expect(useFollow.getState().steps[0]!.running).toBe(true);
  entries[1] = { ...running, status: "completed" };
  useAgents.setState((s) => ({ entryRevisions: s.entryRevisions.set("far", 1) }));
  expect(useFollow.getState().steps[0]!.running).toBe(false);
});

it("is with the last Live view shown, and gives the steps back when it goes", async () => {
  const far = holdPlace("far");
  const other = holdPlace("other");
  expect(useFollow.getState().task).toBe("other");
  far.raise();
  expect(useFollow.getState().task).toBe("far");
  far.leave();
  await settle();
  expect(useFollow.getState()).toMatchObject({ inPlace: "other", task: "other" });
  other.leave();
  await settle();
  expect(useFollow.getState()).toMatchObject({ inPlace: null, task: "mine" });
  nothingMoved();
});

it("goes from one Live view straight to the next", async () => {
  const seen: (string | null)[] = [];
  const off = useFollow.subscribe((s, p) => void (s.task !== p.task && seen.push(s.task)));
  const far = holdPlace("far");
  far.leave();
  holdPlace("other");
  await settle();
  off();
  expect(new Set(seen)).toEqual(new Set(["far", "other"]));
});

it("doesn't count a look at another tab as going away", () => {
  holdPlace("far");
  works("far", [user, edit("e1", "/trees/43/a.ts")]);
  onTab?.({ kind: "file", path: "/own/mine.ts" });
  expect(useFollow.getState().follow).toEqual(FOLLOWING);
});

it("opens nothing over the file someone went to from a Live view", async () => {
  useFollow.setState({ on: true });
  mocks.files.set("/own/a.ts", "x");
  const own: HeldPlace = holdPlace("mine");
  works("mine", [user, edit("e1", "/own/a.ts")]);
  active = { kind: "file", path: "/own/notes.ts" };
  own.leave();
  await settle();
  works("mine", [user, edit("e1", "/own/a.ts"), edit("e2", "/own/b.ts")]);
  await settle();
  expect(useFollow.getState()).toMatchObject({ task: "mine", follow: AWAY, opened: "notes.ts" });
  nothingMoved();
});

it("turns the steps of a Live view with Follow off, and leaves none under the work after it", async () => {
  mocks.files.set("/own/a.ts", "x");
  const own = holdPlace("mine");
  works("mine", [user, edit("e1", "/own/a.ts")]);
  expect(useFollow.getState()).toMatchObject({ on: false, open: true, at: "e1", follow: FOLLOWING });
  own.leave();
  await settle();
  works("mine", [user, edit("e1", "/own/a.ts"), edit("e2", "/own/b.ts")]);
  await settle();
  expect(useFollow.getState()).toMatchObject({ on: false, open: false, follow: AWAY });
  nothingMoved();
});

it("finds the step someone held again when they come back", async () => {
  works("far", [user, edit("e1", "/trees/43/a.ts"), edit("e2", "/trees/43/b.ts")]);
  const first = holdPlace("far");
  turnStep(-1);
  first.leave();
  await settle();
  holdPlace("far");
  expect(useFollow.getState()).toMatchObject({ at: "e1", held: true });
});

it("shows a session of this checkout in the editors while its Live view is not on screen", async () => {
  startFollowing();
  mocks.files.set("/own/a.ts", "x");
  works("mine", [user, edit("e1", "/own/a.ts")]);
  await settle();
  await settle();
  expect(editors.openFile).toHaveBeenCalledWith("/own/a.ts", expect.anything());
});
