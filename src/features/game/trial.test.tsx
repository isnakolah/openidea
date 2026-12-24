// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { GameInfo, TaskDetail } from "@/platform/ipc";
import type { EditorInput } from "@/workbench/contributions";

const native = vi.hoisted(() => ({
  prepare: vi.fn(async () => true),
  open: vi.fn(async () => ({ game: 9, kept: null, pictures: true })),
  close: vi.fn(async () => {}),
  ask: vi.fn(async () => ({ value: null, picture: null })),
  list: vi.fn(async (): Promise<GameInfo[]> => []),
}));
vi.mock("./native", () => ({ gameNative: native }));

import { GameEditor } from "./GameEditor";
import { nameOfTask, titleOfTask } from "./place";
import { usePlace, type GameSource } from "./source";
import { playVersion, runAgentTool, runGame, stopGame, useGame } from "./store";

const trial = { task: 3, letter: "B", commit: "abcdef0123" };
const candidate = { task: 3, letter: "B" };

const detail = {
  card: { id: 3, state: "testing", candidate: "B", people: [], returns: 0 },
  candidates: [{ letter: "B", commit: trial.commit, round: 1, state: "testing" }],
  people: [{ name: "Tester-1", label: "Tester 1", role: "tester", session: "t", state: "working", task: 3 }],
  checks: [],
  messages: [],
  rounds: [],
  landing: null,
} as unknown as TaskDetail;

const at = (games: () => Promise<GameInfo[]>) =>
  usePlace.setState({
    task: 3,
    detail,
    chosen: "play",
    source: {
      games,
      snapshot: async () => null,
      task: async () => detail,
      ask: native.ask,
    } as unknown as GameSource,
  });

beforeEach(() => vi.clearAllMocks());
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  await stopGame();
  usePlace.setState({ task: null, detail: null, chosen: null });
});

it("plays a candidate in place of the project's game, and goes back to it", async () => {
  await runGame("user");
  expect(native.prepare).toHaveBeenLastCalledWith(null);
  await playVersion(trial);
  // Nothing of the one goes on in the other.
  expect(native.close).toHaveBeenCalledWith(9);
  expect(native.prepare).toHaveBeenLastCalledWith(candidate);
  expect(native.open).toHaveBeenLastCalledWith(expect.any(Number), expect.any(Number), null, candidate);
  // Run Game starts the same version again.
  await runGame("user");
  expect(native.open).toHaveBeenLastCalledWith(expect.any(Number), expect.any(Number), 9, candidate);
  await stopGame();
  await runGame("user");
  expect(native.prepare).toHaveBeenLastCalledWith(null);
});

it("does not join a run of another version", async () => {
  let built = (_: boolean) => {};
  native.prepare.mockImplementationOnce(() => new Promise((resolve) => (built = resolve)));
  const own = runGame("user").catch((e: Error) => e.message);
  await vi.waitFor(() => expect(native.prepare).toHaveBeenCalled());
  const played = playVersion(trial);
  built(true);
  await played;
  expect(await own).toContain("stopped");
  expect(native.open).toHaveBeenCalledTimes(1);
  expect(useGame.getState()).toMatchObject({ phase: "running", trial });
});

it("keeps agents off the version the person plays", async () => {
  await playVersion(trial);
  await expect(runAgentTool("game_stop", {})).rejects.toThrow("candidate B of #3");
  await expect(runAgentTool("game_run", {})).rejects.toThrow("candidate B of #3");
  expect(useGame.getState().game).toBe(9);
});

it("says what is being tried, and which one the person plays", async () => {
  vi.useFakeTimers();
  let games = [{ id: 5, owner: "t", by: "", inTab: false, test: "Catch a firefly" } as unknown as GameInfo];
  at(async () => games);
  render(<GameEditor input={{} as EditorInput} />);
  await act(() => vi.advanceTimersByTimeAsync(50));
  expect(screen.getByRole("status").textContent).toContain("Playing it now: Catch a firefly");
  // Its end stays a moment, then the tab offers the candidate.
  games = [];
  await act(() => vi.advanceTimersByTimeAsync(1100));
  expect(screen.getByRole("status").textContent).toContain("Tried: Catch a firefly");
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(screen.getByText("The game isn't running")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Play It Yourself" }).length).toBe(1);

  await act(async () => {
    await playVersion(trial);
  });
  expect(screen.getByText("Yours to try, from #3")).toBeTruthy();
});

it("calls a task by the key of its Jira issue, wherever its card is known", async () => {
  const keyed = { ...detail.card, ticket: "CRT-733", title: "Refuse orders" };
  const name = (over: Partial<Parameters<typeof nameOfTask>[1]>) =>
    nameOfTask(3, { detail: null, factory: null, ...over });
  expect(name({ detail: { ...detail, card: keyed } })).toBe("CRT-733");
  expect(name({ factory: { cards: [keyed], setAside: [] } as never })).toBe("CRT-733");
  expect(name({ factory: { cards: [], setAside: [keyed] } as never })).toBe("CRT-733");
  expect(name({})).toBe("#3");
  expect(titleOfTask({ ...detail, card: keyed })).toBe("CRT-733 Refuse orders");
  const twice = { ...keyed, title: "CRT-733: Refuse orders" };
  expect(titleOfTask({ ...detail, card: twice })).toBe("CRT-733: Refuse orders");

  const known = { ...detail, card: keyed };
  at(async () => []);
  usePlace.setState((s) => ({ detail: known, source: { ...s.source, task: async () => known } }));
  render(<GameEditor input={{} as EditorInput} />);
  await act(async () => {
    await playVersion(trial);
  });
  expect(screen.getByText("Yours to try, from CRT-733")).toBeTruthy();
});

it("says that nothing is finished yet, before the project has a game of its own", async () => {
  const snapshot = (versions: unknown[]) => ({ versions, cards: [{ id: 3, state: "building" }], members: [] });
  const project = (versions: unknown[]) =>
    usePlace.setState({
      task: null,
      detail: null,
      factory: snapshot(versions) as never,
      source: { games: async () => [], snapshot: async () => snapshot(versions) } as unknown as GameSource,
    });
  project([]);
  render(<GameEditor input={{} as EditorInput} />);
  await act(async () => {});
  expect(screen.getByText("Nothing is finished to play yet")).toBeTruthy();
  expect(screen.getByRole("button", { name: "See What Is Being Built" })).toBeTruthy();
  await act(async () => project([{ number: 1, current: true }]));
  expect(screen.getByText("The game isn't running")).toBeTruthy();
  usePlace.setState({ factory: null });
});
