/** The keys of Follow: for another feature's follower when it takes them, else for the window's agent. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTask } from "@/bindings";
import { getAction, registerActions } from "@/platform/actions";
import { registerFollower, windowFollows, type Follower } from "@/workbench/contributions";

const pacer = vi.hoisted(() => ({ goBack: vi.fn(), turnStep: vi.fn() }));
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
  it("go to the agent of the window, and away from it", () => {
    void run("agents.toggleFollow");
    expect(pacer.goBack).toHaveBeenCalledOnce();
    useFollow.setState({ follow: FOLLOWING });
    expect(getAction("agents.toggleFollow")!.toggled!()).toBe(true);
    void run("agents.toggleFollow");
    expect(useFollow.getState().follow).toEqual(AWAY);
    void run("agents.followPreviousChange");
    void run("agents.followNextChange");
    expect(pacer.turnStep.mock.calls).toEqual([[-1], [1]]);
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
  beforeEach(() => void disposers.push(registerFollower(other)));

  it("leave the window's agent alone", () => {
    void run("agents.toggleFollow");
    void run("agents.followPreviousChange");
    void run("agents.followNextChange");
    expect(getAction("agents.toggleFollow")!.toggled!()).toBe(true);
    expect(other.toggle).toHaveBeenCalledOnce();
    expect(other.turn.mock.calls).toEqual([[-1], [1]]);
    expect(pacer.goBack).not.toHaveBeenCalled();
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

  it("go back to the window's agent when the other lets go of them", () => {
    other.takes.mockReturnValue(false);
    void run("agents.toggleFollow");
    expect(pacer.goBack).toHaveBeenCalledOnce();
    other.takes.mockReturnValue(true);
  });
});
