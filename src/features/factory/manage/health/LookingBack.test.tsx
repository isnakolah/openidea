import { act as reactAct, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Retro } from "@/platform/ipc";
import { orders } from "../../sample/board";
import { lookBack } from "../../sample/rules";
import { useFactory } from "../../store";
import { LookingBack } from "./LookingBack";

const client = vi.hoisted(() => ({ retros: vi.fn(), retroMake: vi.fn() }));
vi.mock("../../client", () => ({ factoryClient: () => client }));

const press = (name: string) => reactAct(async () => void fireEvent.click(screen.getByRole("button", { name })));

beforeEach(() => {
  for (const f of Object.values(client)) f.mockReset();
  client.retros.mockResolvedValue([lookBack()]);
  const factory = orders();
  const cards = factory.cards.map((c, i) => (i === 0 ? { ...c, state: "done" as const } : c));
  useFactory.setState({ factory: { ...factory, cards }, details: new Map() });
});

it("keeps the focus on Look Back Now while it looks, and when the factory refuses", async () => {
  let refuse!: (why: Error) => void;
  client.retroMake.mockImplementation(() => new Promise<Retro>((_, no) => (refuse = no)));
  await reactAct(async () => void render(<LookingBack />));
  const look = screen.getByRole("button", { name: "Look Back Now" });
  reactAct(() => look.focus());
  await press("Look Back Now");
  expect(look).toHaveAttribute("aria-disabled", "true");
  await press("Look Back Now");
  expect(client.retroMake).toHaveBeenCalledTimes(1);
  await reactAct(async () => refuse(new Error("The factory is being restored")));
  expect(screen.getByText(/The factory is being restored/)).toBeInTheDocument();
  expect(look).toHaveFocus();
  expect(look).not.toHaveAttribute("aria-disabled");
});

it("has the models as one tab stop, each row with its tasks and cost", async () => {
  await reactAct(async () => void render(<LookingBack />));
  const rows = screen.getAllByRole("row").slice(1);
  expect(rows.map((r) => r.tabIndex)).toEqual(rows.map((_, i) => (i === 0 ? 0 : -1)));
  for (const row of rows) expect(row).toHaveAttribute("aria-description");
});

it("calls the models as the rest of the IDE does, with the id in the tooltip", async () => {
  await reactAct(async () => void render(<LookingBack />));
  const [medium] = screen.getAllByRole("row").slice(1);
  expect(medium).toHaveTextContent("Opus 5.6");
  expect(medium).not.toHaveTextContent("claude-");
  expect(medium).toHaveAttribute("data-tooltip", expect.stringContaining("claude-opus-5-6"));
});
