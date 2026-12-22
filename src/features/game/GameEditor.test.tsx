// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EditorInput } from "@/workbench/contributions";
import type { GameInput } from "./model";

const native = vi.hoisted(() => ({
  input: vi.fn(async (_game: number, _input: GameInput) => {}),
  focus: vi.fn(async () => {}),
  setFrame: vi.fn(async () => {}),
  ask: vi.fn(async () => ({ value: null, picture: null })),
  list: vi.fn(async () => []),
}));
vi.mock("./native", () => ({ gameNative: native }));

import { GameEditor } from "./GameEditor";
import { useGame } from "./store";

const sent = (type: GameInput["type"]) => native.input.mock.calls.map((c) => c[1]).filter((i) => i.type === type);

beforeEach(() => {
  vi.clearAllMocks();
  HTMLElement.prototype.setPointerCapture ??= () => {};
  useGame.setState({
    game: 3,
    phase: "running",
    pictures: false,
    paused: false,
    message: null,
    output: [],
    takeFocus: false,
  });
  render(<GameEditor input={{} as EditorInput} />);
});
afterEach(cleanup);

it("puts the keyboard in the game when it is shown on request", () => {
  const surface = screen.getByRole("application");
  expect(document.activeElement).not.toBe(surface);
  act(() => useGame.setState({ takeFocus: true }));
  expect(document.activeElement).toBe(surface);
  expect(useGame.getState().takeFocus).toBe(false);
});

it("lets go of held keys when the keyboard leaves the game", () => {
  const surface = screen.getByRole("application");
  act(() => surface.focus());
  fireEvent.keyDown(surface, { code: "KeyD", key: "d" });
  act(() => surface.blur());
  expect(sent("key")).toMatchObject([
    { code: "KeyD", pressed: true },
    { code: "KeyD", pressed: false },
  ]);
});

it("leaves shortcuts with ⌘ to the IDE", () => {
  fireEvent.keyDown(screen.getByRole("application"), { code: "KeyS", key: "s", metaKey: true });
  expect(sent("key")).toEqual([]);
});

it("tells a double click from two clicks", () => {
  const surface = screen.getByRole("application");
  fireEvent.mouseDown(surface, { button: 0, detail: 1 });
  fireEvent.mouseDown(surface, { button: 0, detail: 2 });
  expect(sent("mouseButton")).toMatchObject([{ double: false }, { double: true }]);
});
