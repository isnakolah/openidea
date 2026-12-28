import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CaptureCall, DesignCaptured, DesignCaptureJob, DesignRawFile, DesignScreen } from "@/platform/ipc";
import { useDesignCapture, type WebAppRun } from "@/workbench/contributions";
import { NOW } from "../../../../capture/seed";
import type { LoadState } from "../model";
import { capture, forgetStarted, KEEP_MS, type Hands } from "./job";
import { screen, shot, state } from "./samples.testing";

const BASE = "http://localhost:4173/";
const TREE = "/w/shop.worktrees/ORD-123";
const DONE: DesignCaptured = {
  new: ["orders/list/usual"],
  changed: [],
  gone: [],
  same: 0,
  failed: [],
  refused: [],
  notes: [],
};

const jobOf = (patch: Partial<DesignCaptureJob> = {}): DesignCaptureJob => ({
  job: 4,
  at: "/w/shop",
  main: true,
  find: false,
  mayStart: true,
  themed: false,
  opening: { run: null, scheme: "light", clock: null, fresh: false },
  screens: [screen("orders/list")],
  ...patch,
});

const loaded = (status = 200): LoadState => ({
  kind: "loaded",
  report: { phase: "ready", startedMs: 0, durationMs: 1, status, failed: [], waiting: [], live: false },
});

/** The product, the host and the pages, by hand. `runs`: whether it runs, and where. */
function world(
  job: DesignCaptureJob,
  { runs = false, answers = true, where = (path: string) => path, status = (_: string): number => 200 } = {},
) {
  let run: WebAppRun | null = null;
  const stop = vi.fn(async () => void (run = null));
  const begin = (session: string) => (run = { session, running: true, tail: [], stop });
  if (runs) begin("theirs");
  const pages = new Map<number, string>();
  const sent: DesignRawFile[] = [];
  let next = 0;
  const asked: CaptureCall[] = [];
  const hands = {
    claim: vi.fn(async (): Promise<DesignCaptureJob | null> => job),
    put: vi.fn(async (_: number, files: DesignRawFile[]) => void sent.push(...files)),
    end: vi.fn<Hands["end"]>(async () => DONE),
    product: vi.fn<Hands["product"]>(() => ({ id: "npm:dev", name: "dev" })),
    urlAt: vi.fn<Hands["urlAt"]>(() => (run?.running && answers ? BASE : null)),
    runAt: vi.fn<Hands["runAt"]>(() => run),
    start: vi.fn<Hands["start"]>(async () => void begin("ours")),
    open: vi.fn<Hands["open"]>(async () => ++next),
    navigate: vi.fn<Hands["navigate"]>(async (view, url) => {
      const { pathname, origin } = new URL(url);
      pages.set(view, origin + where(pathname));
      return loaded(status(pathname));
    }),
    ask: vi.fn<Hands["ask"]>(async (view, call) => {
      asked.push(call);
      switch (call.type) {
        case "settle":
          return JSON.stringify({ loading: null, at: pages.get(view) });
        case "cut":
          return JSON.stringify(shot());
        case "sheets":
          return JSON.stringify({ sheets: [], tokens: {} });
        case "fonts":
          return JSON.stringify({ css: "", fonts: [], missing: [] });
        case "links":
          return JSON.stringify([]);
        default:
          return "null";
      }
    }),
    close: vi.fn<Hands["close"]>(async () => {}),
    scheme: vi.fn<Hands["scheme"]>(() => "dark"),
  };
  const drop = () =>
    JSON.parse(sent.find((file) => file.name === "drop.json")!.text!) as {
      frames: { id: string }[];
      failed: unknown[];
    };
  return { hands, stop, asked, drop, sent, set: (now: WebAppRun | null) => (run = now), get: () => run };
}

const run = async (it: { hands: Hands }) => {
  const going = capture(4, it.hands);
  await vi.advanceTimersByTimeAsync(1000);
  await going;
};

beforeEach(() => {
  vi.useFakeTimers();
  forgetStarted();
  useDesignCapture.setState(useDesignCapture.getInitialState());
});
afterEach(() => vi.useRealTimers());

describe("a capture of the design book", () => {
  it("does nothing when another window has the job", async () => {
    const it = world(jobOf(), { runs: true });
    it.hands.claim.mockResolvedValue(null);
    await run(it);
    expect(it.hands.open).not.toHaveBeenCalled();
    expect(it.hands.end).not.toHaveBeenCalled();
  });

  it("draws each state in a page of its own, and tells the host and the page what came of it", async () => {
    const it = world(
      jobOf({
        screens: [screen("orders/list", { states: [state("usual"), state("narrow", { width: 390, height: 600 })] })],
      }),
      { runs: true },
    );
    await run(it);
    const views = it.hands.open.mock.calls.map(([view]) => view);
    expect(views).toMatchObject([
      { width: 1280, height: 800, scheme: "light", fresh: false, clock: NOW },
      { width: 390, height: 600 },
    ]);
    expect(views[0]!.seed).not.toBe(views[1]!.seed);
    expect(it.asked.filter((call) => call.type === "cut")).toEqual([
      { type: "cut", part: null, width: 1280, height: null },
      { type: "cut", part: null, width: 390, height: 600 },
    ]);
    expect(it.hands.close).toHaveBeenCalledTimes(2);
    expect(it.drop().frames.map((frame) => frame.id)).toEqual(["orders/list"]);
    expect(it.hands.end).toHaveBeenCalledExactlyOnceWith(4, [], null, "light");
    expect(useDesignCapture.getState()).toEqual({ job: null, done: 0, of: 0, screen: null, last: DONE });
  });

  it("goes on after a screen that fails, and names why", async () => {
    const screens = [
      screen("orders/broken", { place: 0 }),
      screen("orders/list"),
      screen("people/me", { address: "/people" }),
    ];
    const it = world(jobOf({ screens }), {
      runs: true,
      status: (path) => (path === "/orders/broken" ? 500 : 200),
      where: (path) => (path === "/people" ? "/login" : path),
    });
    await run(it);
    expect(it.drop().frames.map((frame) => frame.id)).toEqual(["orders/list"]);
    expect(it.drop().failed).toEqual([
      { screen: "orders/broken", why: "It answered 500." },
      { screen: "people/me", why: "Opened /login instead of /people. Sign in once in the built-in browser." },
    ]);
    expect(it.hands.close).toHaveBeenCalledTimes(3);
  });

  it("does the steps in order, and says which state a step failed in", async () => {
    const steps = [
      { do: "click", role: "button", name: "Refund ORD-123", nth: null },
      { do: "wait", role: "dialog", name: "Refund an order", nth: null },
    ] as const;
    const refund = screen("orders/list", { states: [state("usual"), state("refund", { steps: [...steps] })] });
    const it = world(jobOf({ screens: [refund] }), { runs: true });
    await run(it);
    expect(it.asked.filter((call) => call.type === "step").map((call) => call.step)).toEqual(steps);

    const other = world(jobOf({ screens: [refund] }), { runs: true });
    const usual = other.hands.ask.getMockImplementation()!;
    other.hands.ask.mockImplementation(async (view, call) => {
      if (call.type === "step") throw new Error("No button “Refund ORD-123”.");
      return usual(view, call);
    });
    await run(other);
    expect(other.drop()).toMatchObject({
      frames: [],
      failed: [{ screen: "orders/list", why: "State refund: No button “Refund ORD-123”." }],
    });
  });

  it("uses the scheme of the IDE where the list names none, and says which", async () => {
    const it = world(jobOf({ themed: true }), { runs: true });
    await run(it);
    expect(it.hands.open.mock.calls[0]![0].scheme).toBe("dark");
    expect(it.hands.end).toHaveBeenCalledWith(4, [], null, "dark");
  });

  it("takes a list without a scheme for one that names none", async () => {
    const it = world(jobOf({ opening: { run: null, scheme: null, clock: null, fresh: false } }), { runs: true });
    await run(it);
    expect(it.hands.open.mock.calls[0]![0].scheme).toBe("dark");
    expect(it.hands.end).toHaveBeenCalledWith(4, [], null, "dark");
  });

  it("gives the page the real time when the list says so", async () => {
    const it = world(jobOf({ opening: { run: null, scheme: "light", clock: "real", fresh: true } }), { runs: true });
    await run(it);
    expect(it.hands.open.mock.calls[0]![0]).toMatchObject({ clock: null, fresh: true });
  });

  it("answers with the screens it found, and draws those", async () => {
    const it = world(jobOf({ find: true, screens: [] }), { runs: true });
    await run(it);
    const found = it.hands.end.mock.calls[0]![1] as DesignScreen[];
    expect(found.map((one) => one.address)).toEqual(["/"]);
    expect(it.drop().frames.map((frame) => frame.id)).toEqual(["home/home"]);
  });
});

describe("the product of a capture", () => {
  it("is used where it runs already, and never stopped", async () => {
    const it = world(jobOf(), { runs: true });
    await run(it);
    await vi.advanceTimersByTimeAsync(KEEP_MS * 2);
    expect(it.hands.start).not.toHaveBeenCalled();
    expect(it.stop).not.toHaveBeenCalled();
  });

  it("is started in the job's checkout, and stopped two minutes after the last job there", async () => {
    const it = world(jobOf({ main: false, at: TREE }));
    await run(it);
    expect(it.hands.start).toHaveBeenCalledExactlyOnceWith("npm:dev", TREE);
    await vi.advanceTimersByTimeAsync(KEEP_MS - 5000);
    await run(it);
    await vi.advanceTimersByTimeAsync(KEEP_MS - 5000);
    expect(it.stop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(it.stop).toHaveBeenCalledOnce();
    expect(it.hands.start).toHaveBeenCalledOnce();
  });

  it("is left to somebody who started it again", async () => {
    const it = world(jobOf());
    await run(it);
    it.set({ ...it.get()!, session: "theirs" });
    await vi.advanceTimersByTimeAsync(KEEP_MS);
    expect(it.stop).not.toHaveBeenCalled();
  });

  it("is started when the job may, with nothing said against it", async () => {
    const it = world(jobOf({ mayStart: true }));
    await run(it);
    expect(it.hands.start).toHaveBeenCalledOnce();
    expect(it.hands.end).toHaveBeenCalledExactlyOnceWith(4, [], null, "light");
  });

  it("is never started when the job may not: the person has to", async () => {
    const it = world(jobOf({ mayStart: false }));
    await run(it);
    expect(it.hands.start).not.toHaveBeenCalled();
    expect(it.hands.open).not.toHaveBeenCalled();
    expect(it.hands.end).toHaveBeenCalledExactlyOnceWith(4, [], expect.stringContaining("Start it first."), "light");
  });

  it("is used when it runs and the job may not start it", async () => {
    const it = world(jobOf({ mayStart: false }), { runs: true });
    await run(it);
    expect(it.hands.end).toHaveBeenCalledExactlyOnceWith(4, [], null, "light");
  });

  it("that ends at once gives its last lines as the reason", async () => {
    const it = world(jobOf());
    it.hands.start.mockImplementation(async () => {
      it.set({ session: "ours", running: false, tail: ["Error: port 4173 is taken", "exit 1"], stop: it.stop });
    });
    await run(it);
    expect(it.hands.end).toHaveBeenCalledExactlyOnceWith(
      4,
      [],
      "dev ended before it served a page.\nError: port 4173 is taken\nexit 1",
      "light",
    );
    expect(it.hands.open).not.toHaveBeenCalled();
  });

  it("without a configuration is said so", async () => {
    const it = world(jobOf({ opening: { run: "shop", scheme: "light", clock: null, fresh: false } }));
    it.hands.product.mockReturnValue(null);
    await run(it);
    expect(it.hands.end).toHaveBeenCalledExactlyOnceWith(4, [], "No run configuration is called shop.", "light");
  });

  it("shows why when the host has ended the job itself", async () => {
    const it = world(jobOf({ mayStart: false }));
    it.hands.end.mockRejectedValue(new Error("This capture has ended."));
    await run(it);
    expect(useDesignCapture.getState()).toMatchObject({
      job: null,
      last: { failed: [{ screen: "", why: expect.stringContaining("does not run here") }] },
    });
  });
});
