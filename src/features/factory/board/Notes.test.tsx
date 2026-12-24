import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAction } from "@/platform/actions";
import type { ModelTrouble } from "@/platform/ipc";
import { offer, OLDER_ONLY } from "../sample/models";
import { tableForTwo } from "../sample/table";
import { useModels } from "../shared/models";
import { BoardNotes } from "./Notes";

const client = vi.hoisted(() => ({ models: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));

const still = vi.hoisted(() => ({
  agents: [] as { id: string; title: string }[],
  runs: [] as { name: string }[],
  stop: vi.fn(async () => undefined),
}));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  runningAgentTasks: async () => still.agents,
  runningProcesses: async () => still.runs,
  stopRunningProcesses: still.stop,
}));

const base = tableForTwo();
const team = base.team.map((r) => ({ ...r, model: "claude-opus-5-5", fallback: [] as string[] }));
const factory = { ...base, team, resumed: null };
const run = vi.fn();
let off = () => {};

beforeEach(() => {
  run.mockReset();
  client.models.mockReset().mockResolvedValue([offer(OLDER_ONLY)]);
  useModels.setState(useModels.getInitialState(), true);
  off = registerAction({ id: "factory.manage.open", title: "Open", run });
});
afterEach(() => off());

const show = (over: Partial<typeof factory> = {}) =>
  act(async () => void render(<BoardNotes factory={{ ...factory, ...over }} />));

it("says nothing of models the account has", async () => {
  await show();
  expect(screen.queryByText(/not available for your account/)).toBeNull();
});

it("names the role and the model once, and leads to the team", async () => {
  await show({ team: team.map((r) => (r.role === "builder" ? { ...r, model: "claude-opus-5-6" } : r)) });
  expect(screen.getAllByText(/not available for your account/)).toHaveLength(1);
  expect(screen.getByText("Builder: Opus 5.6 is not available for your account.")).toBeVisible();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Choose a Model" })));
  expect(run.mock.lastCall![0]).toMatchObject({ arg: { section: "team" } });
});

it("says of a Lead without a model only that", async () => {
  const trouble: ModelTrouble = { role: "lead", model: "claude-opus-5-6", instead: null, sinceMs: 1 };
  const members = base.members.map((m) => (m.role === "lead" ? { ...m, state: "notAnswering" as const } : m));
  await show({ members, modelTrouble: [trouble] });
  expect(screen.getByText("Lead: Opus 5.6 is not available for your account.")).toBeVisible();
  expect(screen.queryByText("The Lead is not answering.")).toBeNull();
});

describe("the line of a paused factory", () => {
  const paused = { ...factory, paused: true, pausedReason: null };
  const team = paused.members.map((m) =>
    m.role === "lead" ? m : { ...m, state: "paused" as const, session: `s-${m.name}` },
  );
  const on = team.filter((m) => m.role !== "lead" && m.task !== null);

  afterEach(() => {
    still.agents = [];
    still.runs = [];
  });

  it("says how many stopped, and nothing of runs when there are none", async () => {
    await show({ ...paused, members: team });
    expect(on.length).toBeGreaterThan(2);
    expect(screen.getByText(new RegExp(`Stopped: ${on.length} agents\\.$`))).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull();
  });

  it("does not call one stopped that is still ending its step", async () => {
    still.agents = [{ id: `s-${on[0]!.name}`, title: "x" }];
    await show({ ...paused, members: team });
    expect(
      screen.getByText(new RegExp(`Stopped: ${on.length - 1} agents\\. 1 agent is ending its step\\.$`)),
    ).toBeVisible();
  });

  it("names what of the window still runs, and stops it", async () => {
    still.runs = [{ name: "orders-api" }, { name: "web" }];
    await show({ ...paused, members: team });
    expect(screen.getByText(/Still running: 2 runs\.$/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Stop orders-api, web" }));
    expect(still.stop).toHaveBeenCalledWith(false);
  });

  it("says so when nobody was at work", async () => {
    await show({ ...paused, members: team.map((m) => ({ ...m, task: null })) });
    expect(screen.getByText(/No agent was at work\.$/)).toBeVisible();
  });
});
