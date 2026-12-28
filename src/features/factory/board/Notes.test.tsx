import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerAction } from "@/platform/actions";
import type { ModelTrouble } from "@/platform/ipc";
import { offer, OLDER_ONLY } from "../sample/models";
import { tableForTwo } from "../sample/table";
import { useModels } from "../shared/models";
import { BoardNotes } from "./Notes";

const client = vi.hoisted(() => ({ models: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));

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

it("leaves the pause to the Lead's line", async () => {
  await show({ paused: true, pausedReason: "Release day" });
  expect(screen.queryByText(/paused|Release day/)).toBeNull();
  expect(screen.queryByRole("button", { name: /Resume/ })).toBeNull();
});
