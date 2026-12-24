// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EditorInput } from "@/workbench/contributions";

const answers: Record<string, unknown> = {
  // Four seconds are recorded; the first state was kept after two of them.
  flight: {
    now: 300,
    ticksPerSecond: 60,
    frames: [{ tick: 60 }, { tick: 180 }, { tick: 285 }],
    moments: [180, 240],
    inputs: [],
  },
  pick: { path: "Player" },
};
const native = vi.hoisted(() => ({
  still: vi.fn(async (_game: number, tick: number | null) => `digest-${tick}`),
  ask: vi.fn(),
  setFrame: async () => {},
  focus: async () => {},
  screenshot: async () => "AAAA",
  list: async () => [],
}));
vi.mock("./native", () => ({ gameNative: native }));

import { useComments } from "./comments";
import { GameEditor } from "./GameEditor";
import { usePlace, type GameSource } from "./source";
import { useGame } from "./store";

const asked = (method: string) => native.ask.mock.calls.filter((c) => c[1] === method);
const pinHere = async () => {
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Pin a Comment in the Middle" })));
  return useComments.getState().drafts.at(-1);
};
const press = (key: string) => act(async () => fireEvent.keyDown(screen.getByRole("slider"), { key }));

beforeEach(async () => {
  vi.clearAllMocks();
  native.ask.mockImplementation(async (_game: number, method: string) => ({
    value: answers[method] ?? null,
    picture: method === "flightFrame" ? "AAAA" : null,
  }));
  const detail = {
    card: { id: 3, state: "building", people: [], returns: 0 },
    candidates: [],
    people: [],
    checks: [],
    messages: [],
    rounds: [],
    landing: null,
  } as never;
  usePlace.setState({
    task: 3,
    detail,
    chosen: "play",
    source: {
      games: async () => [],
      snapshot: async () => null,
      task: async () => detail,
      ask: native.ask,
    } as unknown as GameSource,
  });
  useGame.setState({ game: 3, phase: "running", pictures: false, paused: true, message: null, output: [], kept: null });
  useComments.setState({ pinning: true, drafts: [] });
  await act(async () => void render(<GameEditor input={{} as EditorInput} />));
});
afterEach(() => {
  cleanup();
  useGame.setState({ game: null, phase: "idle", paused: false });
  useComments.setState({ pinning: false, drafts: [], selected: null, editing: false });
  usePlace.setState({ task: null, detail: null, chosen: null });
});

it("asks the present what is under a comment, and keeps its picture", async () => {
  expect(await pinHere()).toMatchObject({ target: "Player", still: "digest-null", momentMs: 5000 });
});

it("keeps the picture of an earlier moment, and never asks the present about it", async () => {
  await press("Home");
  // No state was kept that early, so there is no way back to it.
  expect(screen.getByRole("button", { name: "Go Back to Here" })).toBeDisabled();
  expect(await pinHere()).toMatchObject({ target: null, still: "digest-60", momentMs: 1000 });
  expect(asked("pick")).toEqual([]);
});

it("says which moment it goes back to when that is an earlier one", async () => {
  const back = () => screen.getByRole("button", { name: "Go Back to Here" });
  // 0:05, where the last state is from 0:04.
  answers.flight = { ...(answers.flight as object), now: 330 };
  act(() => useGame.setState({ paused: false }));
  await act(async () => useGame.setState({ paused: true }));
  await press("End");
  await press("ArrowLeft");
  expect(screen.getByText("Kept at 0:04")).toBeVisible();
  expect(back()).toBeEnabled();
  // oxlint-disable-next-line no-await-in-loop -- each press goes on from the last one
  for (let i = 0; i < 4; i++) await press("ArrowLeft");
  expect(screen.queryByText(/^Kept at/)).toBeNull();
});
