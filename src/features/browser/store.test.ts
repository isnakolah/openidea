import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserEvent } from "@/bindings";
import { isBusy } from "./model";
import { ensureView, openTab, tabOf } from "./store";

const mocks = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("./native", async (original) => ({
  ...(await original<typeof import("./native")>()),
  browserNative: { open: mocks.open, close: vi.fn(async () => {}) },
}));

const URL_ = "http://localhost:4173/";
const ready: BrowserEvent = {
  type: "load",
  report: { phase: "ready", startedMs: 0, durationMs: 5, status: 200, failed: [], waiting: [], live: false },
};
const navigation = (url: string, loading: boolean): BrowserEvent => ({
  type: "navigation",
  url,
  title: "Todos",
  loading,
  canGoBack: false,
  canGoForward: false,
});

describe("opening a tab's page", () => {
  beforeEach(() => void mocks.open.mockReset());

  it("stays ready when the page was quicker than its view", async () => {
    mocks.open.mockImplementation(async (_url, _color, onEvent: (e: BrowserEvent) => void) => {
      onEvent(navigation(URL_, true));
      onEvent(ready);
      onEvent(navigation(`${URL_}home`, false));
      return 7;
    });
    const key = openTab({ url: URL_ });
    await ensureView(key);
    expect(tabOf(key)).toMatchObject({ view: 7, url: `${URL_}home`, loading: false });
    expect(isBusy(tabOf(key))).toBe(false);
  });

  it("is on its way until the page answers, and not once it can't open", async () => {
    let answer = (_view: number) => {};
    mocks.open.mockReturnValueOnce(new Promise<number>((resolve) => (answer = resolve)));
    const key = openTab({ url: URL_ });
    const opening = ensureView(key);
    expect(tabOf(key).loading).toBe(true);
    answer(8);
    await opening;
    expect(tabOf(key).loading).toBe(true);

    mocks.open.mockRejectedValueOnce(new Error("no view"));
    const failed = openTab({ url: URL_ });
    await expect(ensureView(failed)).rejects.toThrow("no view");
    expect(tabOf(failed)).toMatchObject({ loading: false, unavailable: "no view" });
  });
});
