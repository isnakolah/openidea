import { describe, expect, it } from "vitest";
import { anchorAt, pinOnScreen, placeOf } from "./anchor";
import { FRAME_POLICY, FRAME_SANDBOX, frameDocument, pictureUrl } from "./frameDocument";
import { snapMove } from "./snap";
import {
  boundsOf,
  drawnArea,
  firstView,
  fitTo,
  HOME,
  intersects,
  MAX_ZOOM,
  MIN_ZOOM,
  reveal,
  toCanvas,
  toScreen,
  zoomAt,
  zoomStep,
  type Rect,
} from "./viewport";

const screen = { width: 1000, height: 600 };

describe("the view", () => {
  it("keeps the point under the pointer while zooming", () => {
    let view = { x: 40, y: -20, zoom: 1 };
    const at = { x: 333, y: 210 };
    const under = toCanvas(view, at);
    for (const factor of [1.3, 0.4, 2.7, 5, 0.01]) {
      view = zoomAt(view, view.zoom * factor, at);
      expect(toScreen(view, under).x).toBeCloseTo(at.x);
      expect(toScreen(view, under).y).toBeCloseTo(at.y);
    }
  });

  it("stays between the smallest and the largest zoom", () => {
    expect(zoomAt(HOME, 1000, { x: 0, y: 0 }).zoom).toBe(MAX_ZOOM);
    expect(zoomAt(HOME, 0, { x: 0, y: 0 }).zoom).toBe(MIN_ZOOM);
    expect(zoomStep(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(zoomStep(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
  });

  it("steps from any zoom to the next round one", () => {
    expect([zoomStep(1, 1), zoomStep(1, -1), zoomStep(0.62, 1), zoomStep(1.65, -1)]).toEqual([1.25, 0.75, 0.67, 1.5]);
  });

  it("fits everything in the middle and enlarges nothing", () => {
    const wide = { x: 100, y: 50, width: 4000, height: 500 };
    const view = fitTo(wide, screen);
    const a = toScreen(view, wide);
    const b = toScreen(view, { x: 4100, y: 550 });
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(b.x).toBeLessThanOrEqual(1000);
    expect(a.x).toBeCloseTo(1000 - b.x);
    expect(a.y).toBeCloseTo(600 - b.y);
    expect(fitTo({ x: 0, y: 0, width: 50, height: 50 }, screen).zoom).toBe(1);
  });

  it("opens a page as it was laid out when that fits", () => {
    expect(firstView({ x: 32, y: 30, width: 640, height: 500 }, screen)).toEqual(HOME);
    expect(firstView({ x: 32, y: 30, width: 2000, height: 500 }, screen).zoom).toBeLessThan(1);
  });

  it("moves only as far as needed to show something", () => {
    const seen = { x: 100, y: 100, width: 200, height: 100 };
    expect(reveal(HOME, seen, screen)).toBe(HOME);
    expect(reveal(HOME, { ...seen, x: 950 }, screen)).toEqual({ x: -174, y: 0, zoom: 1 });
  });

  it("draws only the frames near the screen", () => {
    const frames: Rect[] = Array.from({ length: 200 }, (_, i) => ({
      x: (i % 20) * 420,
      y: Math.floor(i / 20) * 860,
      width: 375,
      height: 812,
    }));
    const drawn = frames.filter((f) => intersects(f, drawnArea(HOME, screen)));
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.length).toBeLessThan(15);
  });
});

describe("snapping", () => {
  const others = [{ x: 0, y: 0, width: 100, height: 100 }];
  const moving = { x: 300, y: 300, width: 100, height: 60 };

  it("lines a frame up with an edge near it and shows the line", () => {
    const snap = snapMove(moving, 0, -297, others, 6);
    expect(moving.y + snap.dy).toBe(0);
    expect(snap.guides).toContainEqual({ axis: "y", at: 0, from: 0, to: 400 });
  });

  it("lines up centres too", () => {
    expect(moving.y + snapMove(moving, 0, -282, others, 6).dy + 30).toBe(50);
  });

  it("moves freely out of reach, to whole pixels", () => {
    expect(snapMove(moving, 40.4, 33.6, others, 6)).toEqual({ dx: 40, dy: 34, guides: [] });
  });
});

describe("comment places", () => {
  const frame = { id: "a", x: 100, y: 50, width: 200, height: 400 };
  const frames = new Map<string, Rect>([["a", frame]]);

  it("stay on the same spot of the frame at every zoom", () => {
    const anchor = anchorAt({ x: 150, y: 250 }, [frame]);
    expect(anchor).toEqual({ frame: "a", x: 0.25, y: 0.5 });
    for (const zoom of [0.1, 1, 6]) {
      const view = zoomAt(HOME, zoom, { x: 77, y: 12 });
      const pin = pinOnScreen(anchor, frames, view)!;
      const corner = toScreen(view, frame);
      expect((pin.x - corner.x) / (frame.width * zoom)).toBeCloseTo(0.25);
      expect((pin.y - corner.y) / (frame.height * zoom)).toBeCloseTo(0.5);
    }
  });

  it("follow a frame that moved or grew", () => {
    const moved = new Map([["a", { x: 500, y: 0, width: 400, height: 400 }]]);
    expect(placeOf({ frame: "a", x: 0.25, y: 0.5 }, moved)).toEqual({ x: 600, y: 200 });
  });

  it("belong to the topmost frame, else to the page", () => {
    const over = { ...frame, id: "b" };
    expect(anchorAt({ x: 150, y: 250 }, [frame, over]).frame).toBe("b");
    expect(anchorAt({ x: 5, y: 7 }, [frame])).toEqual({ frame: null, x: 5, y: 7 });
  });

  it("are gone with their frame", () => {
    expect(placeOf({ frame: "gone", x: 0, y: 0 }, frames)).toBeNull();
  });
});

describe("a frame's document", () => {
  const page = (html: string) => new DOMParser().parseFromString(frameDocument(html), "text/html");

  it("is granted nothing", () => {
    expect(FRAME_SANDBOX).toBe("");
    expect(FRAME_POLICY).toContain("default-src 'none'");
    expect(FRAME_POLICY).not.toMatch(/script-src|connect-src|https?:/);
  });

  it("carries its policy before anything of the design", () => {
    const first = page("<head><style>b{}</style></head><b>Pay</b>").head.firstElementChild!;
    expect(first.getAttribute("http-equiv")).toBe("Content-Security-Policy");
    expect(first.getAttribute("content")).toBe(FRAME_POLICY);
  });

  it("keeps the drawing and drops whatever runs, loads or leads away", () => {
    const doc = page(`<meta http-equiv="refresh" content="0;url=https://example.com"><base href="https://example.com">
      <script>1</script><iframe src="https://example.com"></iframe><b onclick="x()" style="color:red">Pay</b>
      <a href="https://example.com">Terms</a><a href="#top">Top</a>
      <img src="https://example.com/a.png"><img src="data:image/png;base64,AA"><form action="https://example.com"></form>`);
    expect(doc.querySelectorAll("script, iframe, base, [onclick], [action], meta[content*=url]")).toHaveLength(0);
    expect(doc.querySelector("b")!.getAttribute("style")).toBe("color:red");
    expect([...doc.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([null, "#top"]);
    expect([...doc.images].map((i) => i.getAttribute("src"))).toEqual([null, "data:image/png;base64,AA"]);
  });

  it("draws kept pictures as images", () => {
    expect(pictureUrl({ mime: "image/png", text: null, base64: "AA" })).toBe("data:image/png;base64,AA");
    expect(pictureUrl({ mime: "text/plain", text: "<svg></svg>", base64: null })).toMatch(/^data:image\/svg\+xml/);
    expect(pictureUrl({ mime: "text/html", text: "<b>Pay</b>", base64: null })).toBeNull();
  });
});

it("bounds nothing as nothing", () => expect(boundsOf([])).toBeNull());
