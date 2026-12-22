import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { registerActions } from "@/platform/actions";
import { registerToolWindow, useAgentPlace } from "@/workbench/contributions";
import { hideToolWindow, isToolWindowVisible, showToolWindow } from "@/workbench/toolwindows/store";
import { useAgents } from "../store";
import { activateOwnSource } from "../place/ownSource";
import { recentRowActions } from "../place/recentRows";
import { NOW, seedAgents, session } from "../place/testAgents";
import { useSessionsUi } from "./sessionsState";
import { SessionWidget } from "./SessionWidget";

vi.mock("@/workbench/contributions/shellServices", async (original) => {
  const services = {
    openInput: async () => {},
    closeInput: async () => {},
    openTabs: () => [],
    activeInput: () => null,
  };
  return {
    ...(await original<typeof import("@/workbench/contributions/shellServices")>()),
    editorService: () => services,
    maybeEditorService: () => services,
  };
});

const control = () => screen.queryByRole("group", { name: "Agents" });
const picked = () => useAgentPlace.getState().picked;

let disposers: (() => void)[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  seedAgents([
    session("one", { createdMs: NOW }),
    session("busy", { status: "running", createdMs: NOW - 1000 }),
    session("ask", { status: "needsInput", createdMs: NOW - 2000 }),
  ]);
  disposers = [
    activateOwnSource(),
    registerToolWindow({
      id: "agents",
      title: "Agents",
      icon: "toolwindow-agents",
      anchor: "right",
      component: () => null,
    }),
  ];
  hideToolWindow("agents");
});
afterEach(() => {
  act(() => disposers.reverse().forEach((dispose) => dispose()));
  vi.useRealTimers();
});

describe("the title bar's control", () => {
  it("is there only while the Agents window is hidden", () => {
    render(<SessionWidget />);
    expect(control()).toBeInTheDocument();
    act(() => showToolWindow("agents"));
    expect(control()).toBeNull();
    act(() => hideToolWindow("agents"));
    expect(control()).toBeInTheDocument();
  });

  it("names the picked row, and picks from its list with the window still hidden", async () => {
    useAgentPlace.setState({ picked: "session:one" });
    render(<SessionWidget />);
    fireEvent.click(screen.getByRole("button", { name: "Choose a conversation. one" }));
    const list = await screen.findByRole("dialog", { name: "Conversations" });
    fireEvent.mouseDown(within(list).getByText("busy"), { button: 0 });
    await waitFor(() => expect(picked()).toBe("session:busy"));
    expect(useAgents.getState().docked).toBe("busy");
    expect(isToolWindowVisible("agents")).toBe(false);
    expect(screen.getByRole("button", { name: "Choose a conversation. busy" })).toBeInTheDocument();
  });

  it("has one button for what needs you and one for what works, only while there is some", () => {
    render(<SessionWidget />);
    fireEvent.click(screen.getByRole("button", { name: "1 need you" }));
    expect(picked()).toBe("session:ask");
    fireEvent.click(screen.getByRole("button", { name: "1 working" }));
    expect(picked()).toBe("session:busy");
    act(() => useAgents.setState({ tasks: new Map([["one", session("one")]]) }));
    expect(screen.queryByRole("button", { name: /need you|working/ })).toBeNull();
  });

  it("starts a new message with +", () => {
    const run = vi.fn();
    disposers.push(registerActions([{ id: "agents.newTask", title: "New Agent Task", run }]));
    render(<SessionWidget />);
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(run).toHaveBeenCalledOnce();
  });

  it("leads to the search over all sessions", async () => {
    render(<SessionWidget />);
    fireEvent.click(screen.getByRole("button", { name: /^Choose a conversation/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Search all sessions…/ }));
    expect(useSessionsUi.getState().open).toBe(true);
  });

  it("keeps the shortcuts for the first rows of the list", () => {
    expect(recentRowActions.map((a) => a.id)).toEqual([1, 2, 3, 4].map((n) => `agents.switchToRecentSession${n}`));
    void recentRowActions[0]!.run({ ctx: {}, arg: undefined });
    expect(picked()).toBe("session:ask");
    expect(recentRowActions[3]!.enabled!({} as never)).toBe(false);
  });
});
