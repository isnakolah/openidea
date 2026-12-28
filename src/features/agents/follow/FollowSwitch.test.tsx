/** The one switch: off, on, who is followed, and why it can't be pressed. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AgentTask } from "@/bindings";
import { registerActions } from "@/platform/actions";
import { registerFollower, type FollowChoice, type Follower } from "@/workbench/contributions";

vi.mock("./showStep", () => ({ showStep: vi.fn(async () => {}) }));
import { useAgents } from "../store";
import { FollowSwitch, useWho } from "./FollowSwitch";
import { resetFollow, useFollow } from "./followStore";
import { canFollow, isFollowOn, toggleFollow } from "./who";

let followed: string | null;
let chosen: string;
let works: boolean;
let changed = () => {};
const say = () => act(() => changed());
const choice = (id: string, label: string, action: string, role?: FollowChoice["role"]): FollowChoice => ({
  id,
  label,
  action,
  role,
  icon: role ? undefined : "people",
  current: chosen === id,
  follow: () => {
    chosen = followed = id;
    changed();
  },
});
const team: Follower = {
  id: "team",
  takes: () => true,
  toggled: () => followed !== null,
  toggle: () => {
    followed = followed === null ? chosen : null;
    changed();
  },
  turn: () => {},
  pause: { enabled: () => false, toggled: () => false, run: () => {} },
  works: () => works,
  choices: () => [
    choice("lead", "Lead", "Follow the Lead", "lead"),
    choice("task:52", "Builder 5, ORD-733", "Follow ORD-733", "builder"),
    choice("everyone", "Everyone", "Follow Everyone"),
  ],
  leave: () => {
    followed = null;
    changed();
  },
  takeOver: vi.fn(),
  subscribe: (fn) => {
    changed = fn;
    return () => (changed = () => {});
  },
};

const session = (status: AgentTask["status"]) =>
  useAgents.setState({
    tasks: new Map([["s", { id: "s", status, provider: "claude", title: "Fix the login", cwd: "/p" } as AgentTask]]),
  });

let disposers: (() => void)[] = [];
beforeEach(() => {
  followed = null;
  chosen = "lead";
  works = true;
  disposers = [
    registerFollower(team),
    registerActions([
      { id: "agents.toggleFollow", title: "Follow", enabled: canFollow, toggled: isFollowOn, run: toggleFollow },
    ]),
  ];
});
afterEach(() => {
  cleanup();
  disposers.forEach((off) => off());
  useWho.setState({ open: false });
  useAgents.setState({ tasks: new Map() });
  resetFollow();
});

const toggle = () => screen.getByRole("button", { name: "Follow" });
const who = () => screen.getByRole("button", { name: "Who to Follow" });
const rows = () => screen.getAllByRole("menuitemcheckbox");

it("is off, names the Lead, and is unmistakable when it is on", () => {
  render(<FollowSwitch />);
  expect(toggle()).toHaveAttribute("aria-pressed", "false");
  expect(toggle()).toHaveAttribute("data-tooltip", "Follow the Lead");
  expect(screen.queryByRole("img", { name: "Lead" })).toBeNull();
  fireEvent.click(toggle());
  expect(toggle()).toHaveAttribute("aria-pressed", "true");
  expect(toggle()).toHaveAttribute("data-tooltip", "Stop Following");
  expect(screen.getByRole("img", { name: "Lead" })).toBeTruthy();
  fireEvent.click(toggle());
  expect(toggle()).toHaveAttribute("aria-pressed", "false");
});

it("lists the Lead, who works and everyone, and keeps the choice over off and on", () => {
  render(<FollowSwitch />);
  fireEvent.click(who());
  expect(rows().map((r) => r.textContent)).toEqual(["Lead", "Builder 5, ORD-733", "Everyone"]);
  expect(rows().map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
  fireEvent.click(rows()[1]!);
  expect(followed).toBe("task:52");
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.click(toggle());
  expect(followed).toBeNull();
  expect(toggle()).toHaveAttribute("data-tooltip", "Follow ORD-733");
  fireEvent.click(toggle());
  expect(followed).toBe("task:52");
});

it("follows a session in place of the team, one at a time", () => {
  session("running");
  render(<FollowSwitch />);
  fireEvent.click(toggle());
  expect(followed).toBe("lead");
  fireEvent.click(who());
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Fix the login" }));
  expect(followed).toBeNull();
  expect(useFollow.getState()).toMatchObject({ on: true, picked: "s" });
});

it("can't be pressed while nobody works, and says why", () => {
  works = false;
  const { container } = render(<FollowSwitch />);
  expect(toggle()).toBeDisabled();
  expect(who()).toBeDisabled();
  expect(container.querySelector('[data-tooltip="No agent is working"]')).toBeTruthy();
  works = true;
  say();
  expect(toggle()).toBeEnabled();
  expect(container.querySelector('[data-tooltip="No agent is working"]')).toBeNull();
});
