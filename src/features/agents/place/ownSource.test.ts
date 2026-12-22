import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  agentRecipients,
  agentRows,
  pickAgent,
  registerAgentSource,
  useAgentPlace,
  writeToAgent,
  type AgentSource,
  type EditorInput,
} from "@/workbench/contributions";
import { AUTOMATION_PROMPT_KIND } from "../automationsModel";
import { CHANGES_KIND, COMPARE_KIND, STEP_KIND, USAGE_KIND } from "../model";
import { useAgents } from "../store";
import { OWN_COPY, OWN_FILES } from "./keys";
import { activateOwnSource, ownSource } from "./ownSource";
import { copy, seedAgents, session } from "./testAgents";

const openInput = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/workbench/contributions/shellServices", async (original) => {
  const services = {
    openInput,
    closeInput: vi.fn(),
    openTabs: () => [],
    activeInput: () => null,
    activePath: () => null,
  };
  return {
    ...(await original<typeof import("@/workbench/contributions/shellServices")>()),
    editorService: () => services,
    maybeEditorService: () => services,
    toolWindowService: () => ({ show: vi.fn(), isVisible: () => true }),
  };
});

const lead = (): AgentSource => ({
  id: "factory",
  order: 0,
  rows: () => [],
  subscribe: () => () => {},
  owns: (key) => key === "lead",
  takes: () => false,
  rowOf: () => null,
  views: () => [],
  first: () => null,
  tabTitle: () => "Work",
  tabIcon: () => "board",
  Conversation: () => null,
});

let dispose: () => void;
beforeEach(() => {
  openInput.mockClear();
  seedAgents([session("here"), copy("there")]);
  dispose = activateOwnSource();
});
afterEach(() => dispose());

describe("the source of your own sessions", () => {
  it("shows what a session in another checkout does, and leaves the middle to you for one in your files", () => {
    expect(ownSource.views("session:there").map((v) => v.id)).toEqual(["live", "changes"]);
    expect(ownSource.first("session:there")).toBe("live");
    expect(ownSource.views("session:here").map((v) => v.id)).toEqual(["changes"]);
    expect(ownSource.first("session:here")).toBeNull();
  });

  it("docks what is picked without opening anything for a session in your own files", () => {
    pickAgent("session:here");
    expect(useAgents.getState().docked).toBe("here");
    expect(openInput).not.toHaveBeenCalled();
    pickAgent("session:there");
    expect(useAgents.getState().docked).toBe("there");
    expect(openInput).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "agent-live" }), {
      focus: false,
    });
  });

  it("gives up the pick when its session goes away", () => {
    pickAgent("session:here");
    useAgents.setState({ docked: null });
    expect(useAgentPlace.getState().picked).toBeNull();
  });

  it("keeps the New page and what is being written in step", () => {
    pickAgent("session:here");
    writeToAgent(OWN_FILES);
    expect(useAgents.getState()).toMatchObject({ docked: null, homeOpen: true });
    useAgents.setState({ homeOpen: false });
    expect(useAgentPlace.getState().writing).toBeNull();
  });

  it("knows which row a page is about, and leaves an automation's prompt a tab of its own", () => {
    const input = (kind: string, data: unknown): EditorInput => ({ kind, key: "k", data });
    expect(ownSource.rowOf(input(CHANGES_KIND, { task: "there" }))).toBe("session:there");
    expect(ownSource.rowOf(input("agent-live", { session: "there" }))).toBe("session:there");
    expect(ownSource.rowOf(input(COMPARE_KIND, { batchId: "b" }))).toBe("compare:b");
    expect(ownSource.takes(input(USAGE_KIND, { task: "here" }))).toBe(true);
    expect(ownSource.takes(input(AUTOMATION_PROMPT_KIND, null))).toBe(false);
    const live = ownSource.views("session:there")[0]!;
    expect(live.covers!(input(STEP_KIND, { task: "there", step: "s" }))).toBe(true);
    expect(live.covers!(input(STEP_KIND, { task: "here", step: "s" }))).toBe(false);
  });

  it("leaves a factory's sessions to the factory, once it is there", () => {
    const seat = { project: "p", member: "m", role: "builder", task: 42 } as unknown as ReturnType<
      typeof session
    >["factory"];
    useAgents.setState((s) => ({ tasks: new Map(s.tasks).set("seat", session("seat", { factory: seat })) }));
    const keys = () => agentRows().map((r) => r.key);
    expect(keys()).toContain("session:seat");
    const off = registerAgentSource(lead());
    expect(keys()).not.toContain("session:seat");
    expect(ownSource.rowOf({ kind: CHANGES_KIND, key: "k", data: { task: "seat" } })).toBeNull();
    off();
  });

  it("hands out the same rows until one of them changes", () => {
    const heard = vi.fn();
    const off = ownSource.subscribe(heard);
    const before = ownSource.rows();
    useAgents.setState((s) => ({ entries: new Map(s.entries) }));
    expect(ownSource.rows()).toBe(before);
    expect(heard).not.toHaveBeenCalled();
    useAgents.setState((s) => ({ tasks: new Map(s.tasks).set("here", session("here", { status: "running" })) }));
    expect(heard).toHaveBeenCalledOnce();
    expect(ownSource.rows()).not.toBe(before);
    off();
  });

  it("offers an agent in your files and one in a copy, without a copy when there is no git", () => {
    expect(agentRecipients().map((r) => r.id)).toEqual([OWN_FILES, OWN_COPY]);
  });
});
