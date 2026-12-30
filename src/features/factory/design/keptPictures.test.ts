import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DesignDrawing, DesignDrawingOf, DesignRead, KeptPictureOf } from "@/platform/ipc";
import { usePlatform } from "@/platform/platformInfo";
import { useRemote } from "@/platform/remote";
import {
  AGAIN_MS,
  forgetKeptPictures,
  keptPicturesMoving,
  MOST_HELD,
  pictureWait,
  useKeptPicture,
  wantKeptPictures,
  type WantedPicture,
} from "./keptPictures";

const host = vi.hoisted(() => ({
  read: vi.fn<(of: KeptPictureOf[]) => Promise<unknown>>(),
  make: vi.fn<(of: KeptPictureOf, html: string) => Promise<unknown>>(),
  drawing: vi.fn<(of: DesignDrawingOf) => Promise<DesignDrawing>>(),
  design: vi.fn<(known: string | null) => Promise<DesignRead>>(),
}));
vi.mock("@/platform/ipc", async (importOriginal) => {
  const ipc = await importOriginal<typeof import("@/platform/ipc")>();
  return {
    ...ipc,
    isTauri: () => true,
    commands: { ...ipc.commands, keptPicturesRead: host.read, keptPictureMake: host.make },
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
  it("makes one at a time, the nearest first, from the document as the canvas draws it", async () => {
    host.drawing.mockResolvedValue({ document: "<p>ORD-123</p><script>go()</script>", problem: null });
    wantKeptPictures([want("near"), want("far")]);
    await flush();
    expect(made()).toEqual(["near"]);
    const [of, html] = host.make.mock.calls[0]!;
    expect(of).toEqual({ digest: "near", ...SIZE });
    expect(html).toContain("Content-Security-Policy");
    expect(html).not.toContain("script>");
    await finishOne();
    expect(made()).toEqual(["near", "far"]);
    await finishOne();
    expect(host.make).toHaveBeenCalledTimes(2);
  });

  it("goes on with what is wanted now, not with what was", async () => {
    wantKeptPictures([want("a"), want("b")]);
    await flush();
    wantKeptPictures([want("c")]);
    await finishOne();
    await finishOne();
    expect(made()).toEqual(["a", "c"]);
  });

  it("serves the nearest of every canvas, and stops for one that went", async () => {
    wantKeptPictures([want("a"), want("b")]);
    wantKeptPictures([want("s"), want("t")], "story");
    await flush();
    await finishOne();
    expect(made()).toEqual(["a", "s"]);
    wantKeptPictures([], "story");
    await finishOne();
    await finishOne();
    expect(made()).toEqual(["a", "s", "b"]);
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

  it("asks for no picture of an empty document or of none", async () => {
    host.drawing.mockResolvedValueOnce({ document: "<body> </body>", problem: null });
    host.drawing.mockResolvedValueOnce({ document: null, problem: "It is too large" });
    wantKeptPictures([want("empty"), want("none")]);
    await flush();
    expect(host.drawing).toHaveBeenCalledTimes(2);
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
