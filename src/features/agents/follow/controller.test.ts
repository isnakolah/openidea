import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEntry, AgentTask } from "@/bindings";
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
import { isFollowing, FOLLOWING } from "./followState";
import { pauseFollow, resetFollow, useFollow } from "./followStore";
import type { ToolEntry } from "./model";

const A = "/w/a.ts";
const NEW = "/w/new.ts";
const GONE = "/w/gone.ts";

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

function start(entries: AgentEntry[] = [user]) {
  setEntries(entries);
  dispose = activateFollowController();
}

beforeEach(() => {
  mocks.files.clear();
  openFile.mockClear();
  provideEditorService({
    openFile,
    openInput: vi.fn(async () => {}),
    activeInput: () => null,
  } as unknown as EditorService);
  useAgents.setState({
    tasks: new Map([["t1", { id: "t1", status: "running", provider: "claude", title: "t1" } as AgentTask]]),
    docked: null,
  });
});

afterEach(() => {
  dispose?.();
  dispose = null;
  provideEditorService(undefined);
  resetFollow();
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
    expect(opened()).toEqual([NEW]);
  });

  it("skips a file it can't open and keeps following the next one", async () => {
    mocks.files.add(A);
    start();
    setEntries([user, edit("e1", GONE, "completed")]);
    await flush();
    expect(opened()).toEqual([]);
    setEntries([user, edit("e1", GONE, "completed"), edit("e2", A, "running")]);
    await flush();
    expect(opened()).toEqual([A]);
    expect(isFollowing(useFollow.getState().follow)).toBe(true);
  });

  it("doesn't go back to a created file once a later edit was shown", async () => {
    mocks.files.add(A);
    start();
    setEntries([user, edit("e1", NEW, "running")]);
    await flush();
    setEntries([user, edit("e1", NEW, "running"), edit("e2", A, "running")]);
    await flush();
    mocks.files.add(NEW);
    setEntries([user, edit("e1", NEW, "completed"), edit("e2", A, "running")]);
    await flush();
    expect(opened()).toEqual([A]);
  });

  it("doesn't open a file the agent is deleting", async () => {
    mocks.files.add(A);
    start();
    setEntries([user, edit("d1", A, "running", "delete")]);
    await flush();
    expect(opened()).toEqual([]);
  });

  it("Follow Again goes to the newest change that still opens", async () => {
    mocks.files.add(A);
    start([user, edit("e1", A, "completed"), edit("e2", GONE, "completed")]);
    pauseFollow();
    useFollow.setState({ follow: FOLLOWING });
    await flush();
    expect(opened()).toEqual([A]);
  });
});

it("marks the files an agent changed with its logo, in the Project view and on the tab", () => {
  start([user, edit("e1", A, "completed"), edit("e2", NEW, "running")]);
  expect(getFileDecoration(A)).toMatchObject({
    suffix: [{ text: "", icon: "agent-claude", label: "Changed by claude" }],
    mark: "agent-claude",
  });
  expect(getFileDecoration(NEW)).toMatchObject({ mark: "agent-claude", tooltip: "claude is editing" });
});
