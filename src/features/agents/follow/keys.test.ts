/** The keys of Follow: for another feature's follower when it takes them, else for the window's agent. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTask } from "@/bindings";
import { getAction, registerActions } from "@/platform/actions";
import {
  leaveWindowFollow,
  registerFollower,
  windowFollows,
  type FollowChoice,
  type Follower,
} from "@/workbench/contributions";

const pacer = vi.hoisted(() => ({ startFollowing: vi.fn(), turnStep: vi.fn() }));
vi.mock("./pacer", async (original) => ({ ...(await original<object>()), ...pacer }));
vi.mock("./controller", () => ({ activateFollowController: () => () => {}, revealStagedEdit: vi.fn() }));
vi.mock("../live", () => ({ activateLive: () => () => {} }));
const host = vi.hoisted(() => ({ setPaused: vi.fn(async () => ({ status: "ok", data: null })) }));
vi.mock("@/bindings", async (original) => {
  const actual = await original<typeof import("@/bindings")>();
  return { ...actual, commands: { ...actual.commands, agentSetPaused: host.setPaused } };
});
import { leadActions } from "../lead";
import { applyPauseState, usePause } from "../pause";
import { useAgents } from "../store";
import { activateFollow } from "./index";
import { AWAY, FOLLOWING } from "./followState";
import { resetFollow, useFollow } from "./followStore";

const chat = (status: AgentTask["status"]) =>
  useAgents.setState({
    tasks: new Map([
      ["t", { id: "t", status, provider: "claude", toolProfile: "workbench", title: "T", cwd: "/p" } as AgentTask],
    ]),
  });
const context = (arg?: unknown) => ({ ctx: {} as never, arg });
const run = (id: string, arg?: unknown) => getAction(id)!.run(context(arg));
const enabled = (id: string, arg?: unknown) => getAction(id)!.enabled!(context(arg));

const other = {
  id: "other",
  takes: vi.fn(() => true),
  toggled: vi.fn(() => true),
  toggle: vi.fn(),
  turn: vi.fn(),
  pause: { enabled: vi.fn(() => false), toggled: vi.fn(() => false), run: vi.fn() },
  works: vi.fn(() => true),
  choices: vi.fn((): FollowChoice[] => []),
  leave: vi.fn(),
  takeOver: vi.fn(),
  subscribe: vi.fn(() => () => {}),
} satisfies Follower;

let disposers: (() => void)[] = [];
beforeEach(() => {
  vi.clearAllMocks();
  usePause.setState({ states: new Map() });
  chat("running");
  useFollow.setState({ task: "t", active: true, open: true, follow: AWAY });
  disposers = [activateFollow(), registerActions(leadActions)];
});
afterEach(() => {
  disposers.reverse().forEach((d) => d());
  resetFollow();
  useAgents.setState({ tasks: new Map() });
});

describe("with nobody else to follow", () => {
  it("switch following the agent of the window on, and off", () => {
    expect(getAction("agents.toggleFollow")!.toggled!()).toBe(false);
    void run("agents.toggleFollow");
    expect(pacer.startFollowing).toHaveBeenCalledOnce();
    useFollow.setState({ on: true, follow: FOLLOWING });
    expect(getAction("agents.toggleFollow")!.toggled!()).toBe(true);
    void run("agents.toggleFollow");
    expect(useFollow.getState()).toMatchObject({ on: false, open: false, follow: AWAY });
    void run("agents.followPreviousChange");
    void run("agents.followNextChange");
    expect(pacer.turnStep.mock.calls).toEqual([[-1], [1]]);
  });

  it("have nothing to switch on while nobody works", () => {
    expect(enabled("agents.toggleFollow")).toBe(true);
    chat("ready");
    useFollow.setState({ active: false, open: false });
    expect(enabled("agents.toggleFollow")).toBe(false);
    useFollow.setState({ on: true });
    expect(enabled("agents.toggleFollow")).toBe(true);
  });

  it("take the lead from it", () => {
    expect(enabled("agents.togglePause")).toBe(true);
    void run("agents.togglePause");
    expect(host.setPaused).toHaveBeenCalledWith("t", true, null);
  });

  it("say when the window has something to follow or to pause", () => {
    expect(windowFollows()).toBe(true);
    useFollow.setState({ active: false, open: false });
    expect(windowFollows()).toBe(true);
    chat("ready");
    expect(windowFollows()).toBe(false);
    applyPauseState({ taskId: "t", paused: true, held: null });
    expect(windowFollows()).toBe(true);
  });
});

describe("with somebody else who takes them", () => {
  beforeEach(() => {
    other.toggled.mockReturnValue(true);
    other.works.mockReturnValue(true);
    disposers.push(registerFollower(other));
  });

  it("leave the window's agent alone", () => {
    void run("agents.toggleFollow");
    void run("agents.followPreviousChange");
    void run("agents.followNextChange");
    expect(getAction("agents.toggleFollow")!.toggled!()).toBe(true);
    expect(other.toggle).toHaveBeenCalledOnce();
    expect(other.turn.mock.calls).toEqual([[-1], [1]]);
    expect(pacer.startFollowing).not.toHaveBeenCalled();
    expect(pacer.turnStep).not.toHaveBeenCalled();
  });

  it("never stop the window's agent in place of the other", () => {
    expect(enabled("agents.togglePause")).toBe(false);
    void run("agents.togglePause");
    expect(other.pause.run).toHaveBeenCalledOnce();
    expect(host.setPaused).not.toHaveBeenCalled();
  });

  it("stop the session that is named", () => {
    expect(enabled("agents.togglePause", "t")).toBe(true);
    void run("agents.togglePause", "t");
    expect(host.setPaused).toHaveBeenCalledWith("t", true, null);
    expect(other.pause.run).not.toHaveBeenCalled();
  });

  it("follow the other by default, and a session that was picked", () => {
    other.toggled.mockReturnValue(false);
    void run("agents.toggleFollow");
    expect(other.toggle).toHaveBeenCalledOnce();
    useFollow.setState({ picked: "t" });
    void run("agents.toggleFollow");
    expect(other.toggle).toHaveBeenCalledOnce();
    expect(pacer.startFollowing).toHaveBeenCalledOnce();
  });

  it("follow the window's agent when nobody of the other works", () => {
    other.toggled.mockReturnValue(false);
    other.works.mockReturnValue(false);
    void run("agents.toggleFollow");
    expect(pacer.startFollowing).toHaveBeenCalledOnce();
    expect(other.toggle).not.toHaveBeenCalled();
  });

  it("follow one at a time", () => {
    void run("agents.followSession", "t");
    expect(other.leave).toHaveBeenCalledOnce();
    expect(pacer.startFollowing).toHaveBeenCalledOnce();
    useFollow.setState({ on: true });
    leaveWindowFollow();
    expect(useFollow.getState()).toMatchObject({ on: false, picked: null });
  });
});
