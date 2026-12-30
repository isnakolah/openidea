/** What is seen at a frame's place while its drawing comes and goes, as it does when the canvas zooms. */
import { readFileSync } from "node:fs";
import { StrictMode } from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DesignDrawingOf } from "@/platform/ipc";
import { drawingOf, tableDesign } from "../sample/design";
import { Drawings } from "./CanvasFrames";
import { forgetDrawings } from "./drawings";
import { placeBook } from "./place";
import { useDesign } from "./state";

const PICTURE = "data:image/jpeg;base64,AAAA";
const host = vi.hoisted(() => ({ drawing: vi.fn(), picture: undefined as string | undefined }));
vi.mock("../client", () => ({ factoryClient: () => host }));
vi.mock("./keptPictures", async (load) => ({
  ...(await load<typeof import("./keptPictures")>()),
  useKeptPicture: () => host.picture,
}));

const SPOT = "pay-place/checkout-b/usual";
const book = tableDesign();
const frames = [placeBook(book).frameByKey.get(SPOT)!];
const drawings = (live: boolean) => (
  <Drawings book={book} frames={frames} live={new Set(live ? [SPOT] : [])} tried={null} faded={null} inPlace={null} />
);
const page = () => document.querySelector("iframe");
const below = () => document.querySelector("[data-sheet], img");

let waiting = new Map<number, FrameRequestCallback>();
const nextFrame = () =>
  act(async () => {
    const now = [...waiting.values()];
    waiting.clear();
    for (const run of now) run(0);
  });

beforeEach(() => {
  let last = 0;
  waiting = new Map();
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => (waiting.set(++last, run), last));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => void waiting.delete(id));
  forgetDrawings();
  useDesign.setState({ book });
  host.drawing.mockReset().mockImplementation(async (of: DesignDrawingOf) => drawingOf(book, of));
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["a sheet", undefined],
  ["its kept picture", PICTURE],
])("has %s below the live drawing before, while and after that is there", async (_, picture) => {
  host.picture = picture;
  const { rerender } = render(drawings(false));
  const ground = below();
  expect(ground).not.toBeNull();
  rerender(drawings(true));
  await waitFor(() => expect(page()).not.toBeNull());
  // jsdom may tell of a load of its own first.
  await act(() => new Promise((done) => setTimeout(done, 20)));
  expect(page()).not.toHaveAttribute("data-painted");
  expect(below()).toBe(ground);

  fireEvent.load(page()!);
  await nextFrame();
  // Loaded, and not painted yet.
  expect(page()).not.toHaveAttribute("data-painted");
  await nextFrame();
  expect(page()).toHaveAttribute("data-painted");
  expect(below()).toBe(ground);

  rerender(drawings(false));
  expect(page()).toBeNull();
  expect(below()).toBe(ground);
});

it("is taken for painted only while it is in view, two frames after it came there", async () => {
  let tell = (_: boolean) => {};
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(told: (entries: { isIntersecting: boolean }[]) => void) {
        tell = (isIntersecting) => told([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  // Effects run twice, as while the product is developed: that takes nothing back.
  render(<StrictMode>{drawings(true)}</StrictMode>);
  await waitFor(() => expect(page()).not.toBeNull());
  fireEvent.load(page()!);
  tell(false);
  await nextFrame();
  await nextFrame();
  expect(page()).not.toHaveAttribute("data-painted");
  tell(true);
  await nextFrame();
  expect(page()).not.toHaveAttribute("data-painted");
  await nextFrame();
  expect(page()).toHaveAttribute("data-painted");

  act(() => tell(false));
  expect(page()).not.toHaveAttribute("data-painted");
  tell(true);
  await nextFrame();
  await nextFrame();
  expect(page()).toHaveAttribute("data-painted");
});

it("has the colour of the sheet as its ground, and shows no frame that is not painted", () => {
  const css = (name: string) => readFileSync(`src/features/factory/design/${name}.module.css`, "utf8");
  const canvas = css("Canvas");
  expect(canvas).not.toMatch(/background(-color)?:\s*white/);
  expect(canvas).toMatch(/\.paper,\s*\.kept \{[^}]*background: var\(--bg-island\)/);
  expect(canvas).toMatch(/\.canvas \{[^}]*background-color: var\(--bg-elev\)/);
  expect(css("Picture")).toMatch(/iframe:not\(\[data-painted\]\) \{\s*opacity: 0;/);
});
