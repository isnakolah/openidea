import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserEvent } from "@/bindings";
import { isBusy } from "./model";
import { framePresenter } from "./native";
import {
  claudeTabs,
  closeBrowser,
  closeTab,
  ensureView,
  loadWorkspaceTabs,
  openTab,
  orderedTabs,
  selectedKey,
  selectTab,
  tabOf,
  updateTab,
  useBrowser,
  type OpenTab,
} from "./store";

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  close: vi.fn(async (_view: number) => {}),
  sleep: vi.fn(async (_view: number) => {}),
  setDriving: vi.fn(async () => {}),
}));
vi.mock("./native", async (original) => ({
  ...(await original<typeof import("./native")>()),
  browserNative: mocks,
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

describe("the pages of a checkout", () => {
  let views = 100;
  const events = new Map<number, (e: BrowserEvent) => void>();
  const opened = async (url: string) => {
    const key = openTab({ url });
    await ensureView(key);
    return key;
  };
  beforeEach(() => {
    loadWorkspaceTabs(null);
    useBrowser.setState({ tabs: {}, order: [], selected: null, embedded: null });
    localStorage.clear();
    mocks.close.mockClear();
    mocks.setDriving.mockClear();
    mocks.open.mockReset().mockImplementation(async (_url, _color, onEvent: (e: BrowserEvent) => void) => {
      events.set(++views, onEvent);
      return views;
    });
  });

  it("live on while the window shows another checkout of the project", async () => {
    loadWorkspaceTabs("/orders", "/orders");
    const first = await opened(URL_);
    const second = await opened("http://localhost:4174/");
    selectTab(first);
    const { view } = tabOf(first);
    updateTab(first, { agent: { taskId: "s1", title: "", doing: null, step: null }, tookOver: true });
    claudeTabs.set("s1", first);

    loadWorkspaceTabs("/orders-733", "/orders");
    expect(orderedTabs()).toEqual([]);
    expect(mocks.close).not.toHaveBeenCalled();
    expect(mocks.setDriving).toHaveBeenCalledWith(view, false);
    // The page goes on by itself meanwhile.
    events.get(view!)!(navigation(`${URL_}later`, false));

    loadWorkspaceTabs("/orders", "/orders");
    expect(orderedTabs().map((t) => t.key)).toEqual([first, second]);
    expect(selectedKey()).toBe(first);
    expect(tabOf(first)).toMatchObject({ view, url: `${URL_}later`, agent: null, tookOver: false, pending: null });
    expect(claudeTabs.size).toBe(0);
  });

  it("finish opening after the window has moved on to another checkout", async () => {
    let answer = (_view: number) => {};
    mocks.open.mockReturnValueOnce(new Promise<number>((resolve) => (answer = resolve)));
    loadWorkspaceTabs("/orders", "/orders");
    const key = openTab({ url: URL_ });
    const opening = ensureView(key);
    loadWorkspaceTabs("/orders-733", "/orders");
    answer(77);
    await opening;
    expect(mocks.close).not.toHaveBeenCalled();
    loadWorkspaceTabs("/orders", "/orders");
    expect(tabOf(key)).toMatchObject({ view: 77, pending: null, unavailable: null });
  });

  it("close with the project, those of its other checkouts too", async () => {
    loadWorkspaceTabs("/orders", "/orders");
    const a = tabOf(await opened(URL_)).view;
    loadWorkspaceTabs("/orders-733", "/orders");
    const b = tabOf(await opened(URL_)).view;
    loadWorkspaceTabs("/menu", "/menu");
    expect(mocks.close.mock.calls.map(([view]) => view).sort()).toEqual([a, b]);
    // Coming back finds the addresses.
    loadWorkspaceTabs("/orders", "/orders");
    expect(orderedTabs()).toMatchObject([{ url: URL_, view: null, pending: URL_ }]);
  });

  it("are kept only as many as there is memory for; the others sleep", async () => {
    loadWorkspaceTabs("/orders", "/orders");
    // oxlint-disable-next-line no-await-in-loop -- one after another, as a person opens them
    for (let i = 0; i < 8; i++) await opened(`http://localhost:${5000 + i}/`);
    loadWorkspaceTabs("/orders-733", "/orders");
    expect(mocks.sleep).toHaveBeenCalledTimes(2);
    expect(mocks.close).not.toHaveBeenCalled();
    loadWorkspaceTabs("/orders", "/orders");
    expect(orderedTabs().map((t) => t.view !== null)).toEqual([false, false, ...Array(6).fill(true)]);
    expect(orderedTabs()[0]).toMatchObject({ url: "http://localhost:5000/", asleep: { view: expect.any(Number) } });
  });
});

describe("past the pages there is memory for", () => {
  let views = 100;
  let tell: Record<number, (e: BrowserEvent) => void> = {};
  beforeEach(() => {
    loadWorkspaceTabs(null);
    useBrowser.setState({ tabs: {}, order: [], selected: null, embedded: null });
    vi.clearAllMocks();
    tell = {};
    mocks.open.mockReset().mockImplementation(async (_url, _color, onEvent: (e: BrowserEvent) => void) => {
      tell[++views] = onEvent;
      return views;
    });
  });
  const shown = async (i: number, options: OpenTab = {}) => {
    const key = openTab({ url: `http://localhost:${5000 + i}/`, ...options });
    await ensureView(key);
    return key;
  };
  const many = async (count: number) => {
    const keys: string[] = [];
    // oxlint-disable-next-line no-await-in-loop -- one after another, as a person opens them
    for (let i = 0; i < count; i++) keys.push(await shown(i));
    return keys;
  };
  const asleep = (keys: string[]) => keys.filter((key) => tabOf(key).asleep);

  it("the one out of sight the longest sleeps: its tab, address, title and typed address stay", async () => {
    const keys = await many(12);
    const first = keys[0]!;
    const { view } = tabOf(first);
    updateTab(first, { title: "Orders", draft: { text: "localhost:5000/new", at: "http://localhost:5000/" } });
    expect(asleep(keys)).toEqual([]);
    keys.push(await shown(12));
    expect(useBrowser.getState().order).toEqual(keys);
    expect(asleep(keys)).toEqual([first]);
    expect(mocks.sleep).toHaveBeenCalledExactlyOnceWith(view);
    expect(mocks.close).not.toHaveBeenCalled();
    expect(tabOf(first)).toMatchObject({
      view: null,
      url: "http://localhost:5000/",
      pending: "http://localhost:5000/",
      title: "Orders",
      draft: { text: "localhost:5000/new" },
    });
    // The page that ended says so; the tab no longer listens to it.
    tell[view!]!({ type: "crashed" });
    expect(tabOf(first)).toMatchObject({ crashed: false, asleep: { view } });
  });

  it("goes on where it was when its tab is shown again, and says so until the person leaves it", async () => {
    const keys = [...(await many(12)), await shown(12)];
    const first = keys[0]!;
    const { view } = tabOf(first).asleep!;
    selectTab(first);
    await ensureView(first);
    expect(mocks.open).toHaveBeenLastCalledWith("http://localhost:5000/", null, expect.any(Function), view);
    expect(tabOf(first)).toMatchObject({ asleep: null, woke: true });
    // Coming back put the next one to sleep.
    expect(asleep(keys)).toEqual([keys[1]]);
    tell[tabOf(first).view!]!(ready);
    expect(tabOf(first).woke).toBe(true);
    selectTab(keys[5]!);
    expect(tabOf(first).woke).toBe(false);
  });

  it("neither the page on screen, the one in the Work tab nor one Claude works in sleeps", async () => {
    const keys = await many(12);
    selectTab(keys[0]!);
    useBrowser.setState({ embedded: keys[1]! });
    updateTab(keys[2]!, { agent: { taskId: "s1", title: "", doing: null, step: null } });
    keys.push(await shown(12, { select: false }));
    expect(asleep(keys)).toEqual([keys[3]]);
  });

  it("a page Claude is done with sleeps before one of the person's", async () => {
    const keys = await many(11);
    keys.push(await shown(11, { claudes: true, select: false }));
    keys.push(await shown(12));
    expect(asleep(keys)).toEqual([keys[11]]);
  });

  it("a page the system ends out of sight sleeps, and one on screen says that it stopped", async () => {
    const [hidden, front] = await many(2);
    const { view } = tabOf(hidden!);
    const frame = { x: 0, y: 0, width: 800, height: 600, zoom: 1 };
    vi.spyOn(framePresenter, "wanted").mockImplementation((of) =>
      of === tabOf(front!).view ? { frame, visible: true } : undefined,
    );
    tell[view!]!({ type: "crashed" });
    expect(tabOf(hidden!)).toMatchObject({ asleep: { view }, crashed: false, url: "http://localhost:5000/" });
    tell[tabOf(front!).view!]!({ type: "crashed" });
    expect(tabOf(front!)).toMatchObject({ asleep: null, crashed: true });
    // Ending again right after it was loaded again is the page's own fault: it is not tried for ever.
    await ensureView(hidden!);
    tell[tabOf(hidden!).view!]!({ type: "crashed" });
    expect(tabOf(hidden!)).toMatchObject({ asleep: null, crashed: true });
  });

  it("the closed Browser tab leaves every page asleep, and a closed tab leaves nothing", async () => {
    const [first, second] = await many(2);
    closeBrowser();
    expect(asleep([first!, second!])).toHaveLength(2);
    expect(mocks.close).not.toHaveBeenCalled();
    const { view } = tabOf(first!).asleep!;
    closeTab(first!);
    expect(mocks.close).toHaveBeenCalledExactlyOnceWith(view);
  });
});
