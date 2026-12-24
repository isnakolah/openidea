import { act, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { ModelPick } from "@/platform/ipc";
import { offer, OLDER_ONLY } from "../sample/models";
import { fromIdea } from "../sample/setup";
import { useModels } from "../shared/models";
import { Review } from "./Review";

const client = vi.hoisted(() => ({ models: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));

beforeEach(() => {
  client.models.mockReset().mockResolvedValue([offer(OLDER_ONLY)]);
  useModels.setState(useModels.getInitialState(), true);
});

const pick: ModelPick = { role: "lead", wanted: "claude-opus-5-6", model: "claude-opus-5-5", why: "family" };
const show = (lead: string) => {
  const base = fromIdea();
  const team = base.team.map((r) => ({ ...r, model: r.role === "lead" ? lead : "claude-sonnet-5-5" }));
  return act(async () => void render(<Review setup={{ ...base, team, modelPicks: [pick] }} />));
};
const row = () => screen.getByRole("row", { name: /^Lead/ });

it("says which model a role got in place of the usual one, and why", async () => {
  await show("claude-opus-5-5");
  expect(within(row()).getByText("Opus 5.5")).toHaveAccessibleDescription(
    "Opus 5.6 is not available for your account. This is the newest of its family you have.",
  );
  expect(screen.queryByText(/^Lead: /)).toBeNull();
});

it("gives no reason for a model the person chose, and warns of one that is not there", async () => {
  await show("claude-opus-5-6");
  expect(within(row()).getByText("Opus 5.6")).toHaveAccessibleDescription("Not available for your account");
  expect(screen.getByText("Lead: Opus 5.6 is not available for your account.")).toBeVisible();
});
