// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EditorInput } from "@/workbench/contributions";
import type { Kept } from "./model";

vi.mock("./native", () => ({
  gameNative: {
    setFrame: async () => {},
    focus: async () => {},
    list: async () => [],
    ask: async () => ({ value: null, picture: null }),
  },
}));

import { GameEditor } from "./GameEditor";
import { keptText } from "./model";
import { useGame } from "./store";

const note = (kept: Kept) => {
  act(() => useGame.setState({ kept }));
  return screen.getByText(/The game goes on where it was/).textContent;
};

beforeEach(() => {
  useGame.setState({ game: 3, phase: "running", pictures: false, paused: false, message: null, output: [] });
  render(<GameEditor input={{} as EditorInput} />);
});
afterEach(() => {
  cleanup();
  useGame.setState({ kept: null, game: null, phase: "idle" });
});

it("names what an edit took from play, and an edit that play hides", () => {
  const plain = { restored: 2, missing: [], lost: [] };
  expect(note(plain)).toBe(
    "The game goes on where it was. Timers in code, tweens, sounds and random numbers start again.",
  );
  const said = note({ ...plain, replaced: ["speed in Player"], unseen: ["Coin"] });
  expect(said).toContain("Changed in this version and by playing, so this version counts: speed in Player.");
  expect(said).toContain("Changed in this version, but gone in this play: Coin. Stop the game and run it again");
});

it("names the nodes nobody read before the other things that are not kept", () => {
  const said = note({
    restored: 2,
    missing: ["A", "B", "C", "D", "E"],
    lost: ["Nodes after the first 4000", "x in y"],
  });
  expect(said).toContain("Not kept: everything after the first 4000 nodes, A, B, C and more");
});

it("says that a game shown as pictures has no sound", () => {
  act(() => useGame.setState({ pictures: true }));
  expect(screen.getByText(/^Shown as pictures, a few each second, without sound/)).toBeInTheDocument();
});

it("tells an agent the same", () => {
  const said = keptText({ restored: 2, missing: ["Rock"], lost: [], replaced: ["speed in Player"], unseen: ["Coin"] });
  for (const part of ["in 2 nodes", "edit counts: speed in Player.", "not there: Coin.", "not made again: Rock."])
    expect(said).toContain(part);
  expect(keptText(null)).toBe("The game is running in the Game tab.");
});
