import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DesignBook } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { tableDesign } from "../sample/design";
import type { FrameMark } from "./canvasApi";
import { kept, MOST_GONE, MOST_PROJECTS, startNewSince, useNewDesigns } from "./newSince";
import { placeBook, type PlacedFrame } from "./place";
import { useDesign } from "./state";

const canvas = vi.hoisted(() => ({ markFrames: vi.fn(), onLookedAt: vi.fn(), placementNow: vi.fn() }));
vi.mock("./canvasApi", async (real) => ({ ...(await real<object>()), ...canvas }));

const FORM = "checkout-tip/form/usual";
const SCREEN = "booking/checkout/declined";
/** The book with another drawing on a spot, or none. */
const drawnAs = (book: DesignBook, spot: string, digest: string | null): DesignBook => ({
  ...book,
  frames: book.frames.map((f) => ({
    ...f,
    states: f.states.map((s) => (`${f.id}/${s.id}` === spot ? { ...s, digest } : s)),
  })),
});

let look: (frame: PlacedFrame) => void = () => {};
let stop = () => {};
const put = (book: DesignBook | undefined) => act(() => useDesign.setState({ book }));
const marks = () => canvas.markFrames.mock.lastCall![1] as ReadonlyMap<string, FrameMark>;
const rows = () => [...renderHook(() => useNewDesigns()).result.current];
const lookAt = (spot: string) => act(() => look(placeBook(useDesign.getState().book!).frameBySpot.get(spot)!));
const openProject = (root: string) => useProject.setState({ project: { root, name: "orders" } as never });
const restart = () => {
  stop();
  stop = startNewSince();
};

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  canvas.onLookedAt.mockImplementation((listener: typeof look) => {
    look = listener;
    return () => (look = () => {});
  });
  canvas.placementNow.mockImplementation(() => {
    const { book } = useDesign.getState();
    return book ? placeBook(book) : null;
  });
  openProject("/work/orders");
  useDesign.setState({ book: tableDesign() });
  stop = startNewSince();
});
afterEach(() => {
  stop();
  useDesign.setState({ book: undefined });
  useProject.setState({ project: null });
});

it("has nothing new on the first day", () => {
  expect(marks().size).toBe(0);
  expect(rows()).toEqual([]);
});

it("marks a drawing that changed, on its frame and its row, until it is looked at", () => {
  put(drawnAs(tableDesign(), FORM, "another-drawing"));
  expect([...marks()]).toEqual([[FORM, { look: "dot", tip: "New since you looked" }]]);
  expect(rows()).toEqual(["checkout-tip"]);
  lookAt("email/header/usual");
  expect(marks().size).toBe(1);
  lookAt(FORM);
  expect(marks().size).toBe(0);
  expect(rows()).toEqual([]);
});

it("is new again with the next drawing, and not with one that was looked at before", () => {
  const before = tableDesign();
  put(drawnAs(before, FORM, "another-drawing"));
  lookAt(FORM);
  put(drawnAs(before, FORM, "a-third-drawing"));
  expect(rows()).toEqual(["checkout-tip"]);
  put(drawnAs(before, FORM, "another-drawing"));
  expect(rows()).toEqual([]);
});

it("marks nothing where a drawing is gone, and knows it when it comes back", () => {
  put(drawnAs(tableDesign(), FORM, null));
  expect(marks().size).toBe(0);
  put(tableDesign());
  expect(marks().size).toBe(0);
});

it("marks a built screen wherever it stands, and only its own row", () => {
  put(drawnAs(tableDesign(), SCREEN, "captured-again"));
  expect(marks().size).toBeGreaterThan(1);
  expect(rows()).toEqual(["booking"]);
  lookAt(SCREEN);
  expect(marks().size).toBe(0);
});

it("is kept for the project, and another one has a first day of its own", () => {
  const book = drawnAs(tableDesign(), FORM, "another-drawing");
  put(book);
  restart();
  expect(rows()).toEqual(["checkout-tip"]);
  put(undefined);
  expect(marks().size).toBe(0);
  openProject("/work/kitchen");
  put(book);
  expect(rows()).toEqual([]);
  put(undefined);
  openProject("/work/orders");
  put(book);
  expect(rows()).toEqual(["checkout-tip"]);
});

describe("what is kept", () => {
  it("is all that is in the book, and the last drawings that are gone", () => {
    const gone = Array.from({ length: MOST_GONE + 5 }, (_, i) => `gone-${i}`);
    const left = kept(new Set(["here", ...gone]), new Map([["a/b/c", "here"]]));
    expect(left.size).toBe(MOST_GONE + 1);
    expect(left.has("here")).toBe(true);
    expect(left.has("gone-4")).toBe(false);
    expect(left.has("gone-5")).toBe(true);
  });

  it("goes with the project that was opened longest ago", () => {
    for (let i = 0; i < MOST_PROJECTS; i++) {
      put(undefined);
      openProject(`/work/shop-${i}`);
      put(tableDesign());
    }
    const of = (project: string) => localStorage.getItem(`openidea.factory.designSeen:${project}`);
    expect(of("/work/orders")).toBeNull();
    expect(of("/work/shop-0")).not.toBeNull();
  });
});
