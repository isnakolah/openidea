import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DesignDrawing, DesignDrawingOf, DesignRead, KeptPictureOf } from "@/platform/ipc";
import { usePlatform } from "@/platform/platformInfo";
import { useRemote } from "@/platform/remote";
import { tableDesign } from "../sample/design";
import { pictureOf } from "./CanvasFrames";
import {
  AGAIN_MS,
  forgetKeptPictures,
  keptPicturesMoving,
  MOST_AHEAD,
  MOST_HELD,
  ROOM_MS,
  STILL_MS,
  pictureWait,
  useKeptPicture,
  wantKeptPictures,
  type WantedPicture,
} from "./keptPictures";
import { placementOf } from "./placement";
import { useDesign } from "./state";

const host = vi.hoisted(() => ({
  read: vi.fn<(of: KeptPictureOf[]) => Promise<unknown>>(),
  have: vi.fn<(of: KeptPictureOf[]) => Promise<unknown>>(),
  room: vi.fn<() => Promise<unknown>>(),
  make: vi.fn<(of: KeptPictureOf, html: string) => Promise<unknown>>(),
  drawing: vi.fn<(of: DesignDrawingOf) => Promise<DesignDrawing>>(),
  design: vi.fn<(known: string | null) => Promise<DesignRead>>(),
}));
vi.mock("@/platform/ipc", async (importOriginal) => {
  const ipc = await importOriginal<typeof import("@/platform/ipc")>();
  return {
    ...ipc,
    isTauri: () => true,
    commands: {
      ...ipc.commands,
      keptPicturesRead: host.read,
      keptPicturesHave: host.have,
      keptPicturesRoom: host.room,
      keptPictureMake: host.make,
    },
  };
});
vi.mock("../client", () => ({ factoryClient: () => ({ drawing: host.drawing, design: host.design }) }));

const SIZE = { width: 1400, height: 828 };
const want = (digest: string): WantedPicture => ({
  of: { type: "state", spot: `orders/${digest}/usual` },
  digest,
  size: SIZE,
});
const ok = (data: unknown) => ({ status: "ok", data });
const made = () => host.make.mock.calls.map(([of]) => of.digest);
const flush = () => act(() => vi.advanceTimersByTimeAsync(0));

/** The book as the host has it now: each drawing under its own digest, but for those in `changed`. */
const bookNow = (changed: Record<string, string> = {}) =>
  ({
    stamp: "now",
    book: {
      frames: ["near", "far", "a", "b", "c", "s", "t", "late"].map((name) => ({
        id: `orders/${name}`,
        ...SIZE,
        states: [{ id: "usual", digest: changed[name] ?? name, width: null, height: null }],
      })),
    },
  }) as unknown as DesignRead;

/** What the cache on disk has. */
const disk = new Map<string, string>();
/** Answers the pictures under way, oldest first. */
let finish: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  forgetKeptPictures();
  disk.clear();
  finish = [];
  usePlatform.setState({ os: "macos" });
  host.read.mockReset().mockImplementation(async (of) => ok(of.map((one) => disk.get(one.digest) ?? null)));
  host.have.mockReset().mockImplementation(async (of) => ok(of.map((one) => disk.has(one.digest))));
  host.room.mockReset().mockResolvedValue(ok(true));
  host.drawing.mockReset().mockResolvedValue({ document: "<p>ORD-123</p>", problem: null });
  host.design.mockReset().mockResolvedValue(bookNow());
  host.make.mockReset().mockImplementation(
    ({ digest }) =>
      new Promise((done) => {
        finish.push(() => {
          disk.set(digest, `data:${digest}`);
          done(ok(`data:${digest}`));
        });
      }),
  );
});
afterEach(async () => {
  // The next test waits for no picture of this one.
  wantKeptPictures([]);
  wantKeptPictures([], "story");
  // oxlint-disable-next-line no-await-in-loop -- one at a time
  while (finish.length) await finishOne();
  useRemote.setState({ session: null });
  vi.useRealTimers();
});

const finishOne = async () => {
  finish.shift()!();
  await flush();
};

describe("making", () => {
  it("hands over no more than are drawn at once, the nearest first, as the canvas draws them", async () => {
    host.drawing.mockResolvedValue({ document: "<p>ORD-123</p><script>go()</script>", problem: null });
    wantKeptPictures(["near", "a", "b", "far"].map(want));
    await flush();
    expect(made()).toEqual(["near", "a", "b"]);
    const [of, html] = host.make.mock.calls[0]!;
    expect(of).toEqual({ digest: "near", ...SIZE });
    expect(html).toContain("Content-Security-Policy");
    expect(html).not.toContain("script>");
    await finishOne();
    expect(made()).toEqual(["near", "a", "b", "far"]);
    await finishOne();
    expect(host.make).toHaveBeenCalledTimes(4);
  });

  it("goes on with what is wanted now, not with what was", async () => {
    wantKeptPictures(["a", "b", "c", "s", "t"].map(want));
    await flush();
    wantKeptPictures([want("late"), want("t")]);
    await finishOne();
    await finishOne();
    await finishOne();
    expect(made()).toEqual(["a", "b", "c", "late", "t"]);
  });

  it("serves the nearest of every canvas, and stops for one that went", async () => {
    keptPicturesMoving(true);
    wantKeptPictures([want("a"), want("b"), want("c")]);
    wantKeptPictures([want("s"), want("t")], "story");
    keptPicturesMoving(false);
    await flush();
    expect(made()).toEqual(["a", "s", "b"]);
    wantKeptPictures([], "story");
    await finishOne();
    await finishOne();
    expect(made()).toEqual(["a", "s", "b", "c"]);
  });

  it("begins nothing while any canvas moves", async () => {
    keptPicturesMoving(true);
    keptPicturesMoving(true, "story");
    wantKeptPictures([want("a")]);
    await flush();
    keptPicturesMoving(false);
    await flush();
    expect(host.make).not.toHaveBeenCalled();
    keptPicturesMoving(false, "story");
    await flush();
    expect(made()).toEqual(["a"]);
  });

  it("does not draw what began to move while it was read, and does so afterwards", async () => {
    let answer = (_: DesignDrawing) => {};
    host.drawing.mockImplementationOnce(() => new Promise((done) => (answer = done)));
    wantKeptPictures([want("a")]);
    await flush();
    keptPicturesMoving(true);
    answer({ document: "<p>ORD-123</p>", problem: null });
    await flush();
    expect(host.make).not.toHaveBeenCalled();
    keptPicturesMoving(false);
    await flush();
    expect(made()).toEqual(["a"]);
  });

  it("makes none the cache has", async () => {
    disk.set("a", "data:a");
    wantKeptPictures([want("a")]);
    await flush();
    expect(host.drawing).not.toHaveBeenCalled();
    expect(host.make).not.toHaveBeenCalled();
  });

  it("asks for no picture where there is no document", async () => {
    host.drawing.mockResolvedValueOnce({ document: null, problem: "It is too large" });
    wantKeptPictures([want("none")]);
    await flush();
    expect(host.drawing).toHaveBeenCalledTimes(1);
    expect(host.make).not.toHaveBeenCalled();
  });

  it("keeps no picture under the old digest of a drawing that changed since it was wanted", async () => {
    host.drawing.mockImplementationOnce(async () => {
      host.design.mockResolvedValue(bookNow({ a: "a2" }));
      return { document: "<p>ORD-456</p>", problem: null };
    });
    wantKeptPictures([want("a"), want("b")]);
    await flush();
    expect(made()).toEqual(["b"]);
    await finishOne();
    expect(disk.has("a")).toBe(false);
    wantKeptPictures([{ ...want("a"), digest: "a2" }]);
    await flush();
    await finishOne();
    expect([...disk.keys()]).toEqual(["b", "a2"]);
  });

  it("keeps no picture of a drawing whose digest leaves out its styles", async () => {
    wantKeptPictures([{ of: { type: "entry", digest: "a" }, digest: "a", size: SIZE }]);
    await flush();
    expect(host.make).not.toHaveBeenCalled();
  });

  it("goes on after one that could not be made, and tries it again only later", async () => {
    host.make.mockResolvedValueOnce(ok(null));
    wantKeptPictures([want("a"), want("b")]);
    await flush();
    await finishOne();
    expect(made()).toEqual(["a", "b"]);
    wantKeptPictures([want("a")]);
    await flush();
    expect(host.make).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(AGAIN_MS);
    wantKeptPictures([want("a")]);
    await flush();
    expect(made()).toEqual(["a", "b", "a"]);
  });

  it("does nothing in a remote window or where no picture can be taken", async () => {
    usePlatform.setState({ os: "linux" });
    wantKeptPictures([want("a")]);
    renderHook(() => useKeptPicture("a", SIZE));
    await flush();
    usePlatform.setState({ os: "macos" });
    useRemote.setState({ session: { host: "example.com" } as never });
    wantKeptPictures([want("a")]);
    renderHook(() => useKeptPicture("a", SIZE));
    await flush();
    expect(host.read).not.toHaveBeenCalled();
    expect(host.drawing).not.toHaveBeenCalled();
  });
});

describe("making ahead", () => {
  /** One for each picture of the book, in the order they stand. */
  let all: WantedPicture[] = [];
  let hasFocus = true;
  const press = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
  const nameOf = ({ digest, size }: WantedPicture) => `${digest} ${size.width}x${size.height}`;

  beforeEach(() => {
    const book = tableDesign();
    useDesign.setState({ ...useDesign.getInitialState(), book, stamp: "now" }, true);
    host.design.mockResolvedValue({ stamp: "now", book: null });
    const found = placementOf(book).frames.flatMap((f) => pictureOf(book, f) ?? []);
    all = [...new Map(found.map((one) => [nameOf(one), one])).values()];
    hasFocus = true;
    vi.spyOn(document, "hasFocus").mockImplementation(() => hasFocus);
  });
  afterEach(() => {
    forgetKeptPictures();
    useDesign.setState(useDesign.getInitialState(), true);
    vi.restoreAllMocks();
  });

  /** What is in view has its picture; the first ones ahead are under way. */
  async function seen(...wanted: WantedPicture[]) {
    for (const one of wanted) disk.set(one.digest, `data:${one.digest}`);
    wantKeptPictures(wanted);
    await flush();
  }

  it("fills the rest of the book once what is in view is there, and leaves a place for what comes", async () => {
    await seen(all[0]!);
    expect(made()).toHaveLength(MOST_AHEAD);
    expect(made()).not.toContain(all[0]!.digest);
    const late = all.findLast((one) => !made().includes(one.digest))!;
    wantKeptPictures([late]);
    await flush();
    expect(made().at(-1)).toBe(late.digest);
    // Nothing more is begun ahead while it is made.
    await finishOne();
    expect(host.make).toHaveBeenCalledTimes(MOST_AHEAD + 1);
    // oxlint-disable-next-line no-await-in-loop -- one after another
    for (let i = 0; i < 2 * all.length && finish.length; i++) await finishOne();
    const names = host.make.mock.calls.map(([of]) => `${of.digest} ${of.width}x${of.height}`);
    expect(new Set(names).size).toBe(names.length);
    for (const one of all) expect(disk.has(one.digest)).toBe(true);
  });

  it("makes nothing ahead before a canvas has shown something", async () => {
    wantKeptPictures([]);
    await flush();
    expect(host.room).not.toHaveBeenCalled();
    expect(host.make).not.toHaveBeenCalled();
  });

  it("makes nothing again that an earlier start kept", async () => {
    for (const one of all) disk.set(one.digest, "data:kept");
    await seen(all[0]!);
    await act(() => vi.advanceTimersByTimeAsync(10 * ROOM_MS));
    expect(host.have).toHaveBeenCalledTimes(1);
    expect(host.drawing).not.toHaveBeenCalled();
  });

  it("stops at a key and goes on when the person is still again", async () => {
    await seen(all[0]!);
    press();
    await finishOne();
    await finishOne();
    expect(host.make).toHaveBeenCalledTimes(MOST_AHEAD);
    await act(() => vi.advanceTimersByTimeAsync(STILL_MS - 1));
    expect(host.make).toHaveBeenCalledTimes(MOST_AHEAD);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(host.make).toHaveBeenCalledTimes(2 * MOST_AHEAD);
  });

  it("draws what is looked at also while the person types", async () => {
    await seen(all[0]!);
    press();
    const late = all.findLast((one) => !made().includes(one.digest))!;
    wantKeptPictures([late]);
    await flush();
    expect(made().at(-1)).toBe(late.digest);
  });

  it("waits while the computer has no room, and while another window is in front", async () => {
    host.room.mockResolvedValue(ok(false));
    await seen(all[0]!);
    expect(host.make).not.toHaveBeenCalled();
    host.room.mockResolvedValue(ok(true));
    hasFocus = false;
    await act(() => vi.advanceTimersByTimeAsync(2 * ROOM_MS));
    expect(host.make).not.toHaveBeenCalled();
    hasFocus = true;
    window.dispatchEvent(new Event("focus"));
    await flush();
    expect(host.make).toHaveBeenCalledTimes(MOST_AHEAD);
  });

  it("makes what left the view before what was never in it", async () => {
    const left = all.at(-1)!;
    keptPicturesMoving(true);
    wantKeptPictures([left]);
    await seen(all[0]!);
    keptPicturesMoving(false);
    await flush();
    expect(made()[0]).toBe(left.digest);
  });
});

describe("showing", () => {
  it("shows a kept picture, and one that is made while it is looked at", async () => {
    disk.set("kept", "data:kept");
    const kept = renderHook(() => useKeptPicture("kept", SIZE));
    const late = renderHook(() => useKeptPicture("late", SIZE));
    const none = renderHook(() => useKeptPicture(null, SIZE));
    expect(kept.result.current).toBeUndefined();
    await flush();
    expect(host.read).toHaveBeenCalledTimes(1);
    expect(kept.result.current).toBe("data:kept");
    expect(late.result.current).toBeUndefined();
    wantKeptPictures([want("late")]);
    await flush();
    await finishOne();
    expect(late.result.current).toBe("data:late");
    expect(none.result.current).toBeUndefined();
  });

  it("reads a drawing of another size as another picture", async () => {
    disk.set("a", "data:a");
    const { result, rerender } = renderHook(({ size }) => useKeptPicture("a", size), { initialProps: { size: SIZE } });
    await flush();
    expect(result.current).toBe("data:a");
    rerender({ size: { width: 390, height: 844 } });
    expect(result.current).toBeUndefined();
    await flush();
    expect(host.read.mock.lastCall![0]).toEqual([{ digest: "a", width: 390, height: 844 }]);
  });

  it("lets go of those longest out of view, and never of one that is shown", async () => {
    const third = "x".repeat(MOST_HELD / 3);
    for (const digest of ["shown", "a", "b", "c"]) disk.set(digest, third);
    const visit = async (digest: string) => {
      const { result, unmount } = renderHook(() => useKeptPicture(digest, SIZE));
      const atOnce = result.current !== undefined;
      await flush();
      expect(result.current).toBe(third);
      return { atOnce, unmount };
    };
    const shown = await visit("shown");
    (await visit("a")).unmount();
    (await visit("b")).unmount();
    (await visit("c")).unmount();
    // "a" went when "c" came; "c" and what is shown are still there.
    const c = await visit("c");
    expect(c.atOnce).toBe(true);
    c.unmount();
    expect((await visit("a")).atOnce).toBe(false);
    shown.unmount();
    expect((await visit("shown")).atOnce).toBe(true);
  });

  it("says that none comes when one that was let go can't be read again", async () => {
    disk.set("a", "x".repeat(MOST_HELD + 1));
    const { unmount } = renderHook(() => useKeptPicture("a", SIZE));
    await flush();
    expect(pictureWait(want("a"))).toBeNull();
    unmount();
    host.read.mockRejectedValue(new Error("gone"));
    renderHook(() => useKeptPicture("a", SIZE));
    wantKeptPictures([want("a")]);
    await flush();
    expect(pictureWait(want("a"))).toBe(0);
  });
});
