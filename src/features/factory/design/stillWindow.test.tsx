/** A small window in a chat: a kept picture when one comes in time, else the drawing itself. */
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DesignDrawingOf } from "@/platform/ipc";
import { usePlatform } from "@/platform/platformInfo";
import { drawingOf, tableDesign } from "../sample/design";
import { useLive } from "./canvasStore";
import { CanvasWindow } from "./CanvasWindow";
import { forgetDrawings } from "./drawings";
import { forgetKeptPictures, WAIT_MS } from "./keptPictures";
import { useDesign } from "./state";

const host = vi.hoisted(() => ({ read: vi.fn(), make: vi.fn(), design: vi.fn(), drawing: vi.fn() }));
vi.mock("@/platform/ipc", async (load) => {
  const ipc = await load<typeof import("@/platform/ipc")>();
  return {
    ...ipc,
    isTauri: () => true,
    commands: { ...ipc.commands, keptPicturesRead: host.read, keptPictureMake: host.make },
  };
});
vi.mock("../client", () => ({ factoryClient: () => host }));

const SPOT = "pay-place/checkout-b/usual";
const PICTURE = "data:image/jpeg;base64,AAAA";
const ok = (data: unknown) => ({ status: "ok", data });
const after = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const isLive = () => useLive.getState().live.get("message:m")?.has(SPOT) ?? false;
const kept = () => document.querySelector(`[data-drawing="${SPOT}"] img`);
async function show() {
  render(<CanvasWindow id="message:m" start={{ at: "spot", spot: SPOT }} height={258} label="Design canvas" still />);
  await after(0);
  expect(document.querySelector(`[data-drawing="${SPOT}"]`)).not.toBeNull();
}

beforeEach(() => {
  vi.useFakeTimers();
  forgetKeptPictures();
  forgetDrawings();
  usePlatform.setState({ os: "macos" });
  const book = tableDesign();
  useDesign.setState({ ...useDesign.getInitialState(), book, stamp: "now" }, true);
  host.design.mockReset().mockResolvedValue({ stamp: "now", book: null });
  host.drawing.mockReset().mockImplementation(async (of: DesignDrawingOf) => drawingOf(book, of));
  host.read.mockReset().mockImplementation(async (of: unknown[]) => ok(of.map(() => null)));
  host.make.mockReset().mockResolvedValue(ok(PICTURE));
  // jsdom lays nothing out.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(350);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(258);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("shows the picture that comes in time, and draws nothing live", async () => {
  await show();
  expect(kept()).toHaveAttribute("src", PICTURE);
  await after(3 * WAIT_MS);
  expect(isLive()).toBe(false);
});

it("draws live at once where no picture can be made", async () => {
  usePlatform.setState({ os: "linux" });
  await show();
  expect(isLive()).toBe(true);
  expect(host.make).not.toHaveBeenCalled();
});

it.each([
  ["there is none", async () => ok(null)],
  ["it fails", async () => Promise.reject(new Error("the page is hidden"))],
])("draws live as soon as it is told that %s", async (_, answer) => {
  host.make.mockImplementation(answer);
  await show();
  expect(isLive()).toBe(true);
});

it("draws live after a while without an answer, and stays so when the picture comes later", async () => {
  let finish = (_: unknown) => {};
  host.make.mockImplementationOnce(() => new Promise((done) => (finish = done)));
  await show();
  await after(WAIT_MS - 1);
  expect(isLive()).toBe(false);
  await after(1);
  expect(isLive()).toBe(true);
  await act(async () => finish(ok(PICTURE)));
  await after(WAIT_MS);
  expect(isLive()).toBe(true);
});

it("draws live when the cache can't be read", async () => {
  host.read.mockRejectedValue(new Error("no such folder"));
  await show();
  expect(isLive()).toBe(true);
});
