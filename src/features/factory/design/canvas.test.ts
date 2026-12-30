import { describe, expect, it } from "vitest";
import { tableDesign } from "../sample/design";
import { largeDesign } from "../sample/designCanvas";
import {
  bandTop,
  besideNames,
  besidePlace,
  exactOf,
  firstPlace,
  fitNames,
  framesNear,
  heldBand,
  heldNames,
  keepPlace,
  keptPlace,
  keptView,
  LARGE,
  LEAST_LIVE_ZOOM,
  LOOK_MS,
  lookOn,
  MOST_LIVE,
  NAME_OVER,
  NO_LOOKS,
  onScreen,
  openedView,
  resized,
  revealed,
  scrolled,
  scrollShare,
  shareLive,
  SMALL,
  toolbarPlace,
  topView,
  viewAt,
  viewOf,
  wantsLive,
  widthZoom,
  windowView,
  withFrames,
  zoomed,
} from "./canvasRules";
import { FRAME_POLICY, FRAME_SANDBOX, frameDocument } from "./frameDocument";
import { startIn } from "./CanvasWindow";
import { framesIn, placeBook } from "./place";
import {
  boundsOf,
  drawnArea,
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

const { width, height } = screen;
const book = tableDesign();
const placement = placeBook(book);
const view = topView(placement, screen, LARGE);
const band = (kind: string) => placement.bands.find((b) => b.kind === kind)!;

describe("the sheet", () => {
  it("is as wide as the view at first, at its top, and never above 100 %", () => {
    expect(placement.width * view.zoom).toBeCloseTo(width - 2 * LARGE.side);
    expect(view.y).toBe(0);
    expect(topView(placement, { width: 9000, height }, LARGE).zoom).toBe(1);
  });

  it("goes straight down while it fits, and stops at its edges", () => {
    const down = scrolled(view, placement, screen, LARGE, -40, -300);
    expect(down).toEqual({ ...view, y: -300 });
    expect(scrolled(view, placement, screen, LARGE, 0, 500)).toEqual(view);
    const end = scrolled(view, placement, screen, LARGE, 0, -1e6);
    expect(end.y + placement.height * end.zoom).toBeCloseTo(height - LARGE.bottom);
    const near = zoomed(view, placement, screen, LARGE, 1, { x: 500, y: 300 });
    expect(scrolled(near, placement, screen, LARGE, -40, 0).x).toBe(near.x - 40);
  });

  it("keeps the point under the pointer, away from its edges", () => {
    const from = scrolled(view, placement, screen, LARGE, 0, -600);
    const at = { x: 500, y: 300 };
    const under = toCanvas(from, at);
    const near = zoomed(from, placement, screen, LARGE, 1, at);
    expect(toScreen(near, under).x).toBeCloseTo(at.x);
    expect(toScreen(near, under).y).toBeCloseTo(at.y);
  });

  it("fills another window again, but only when it filled the one before", () => {
    const wide = { width: 1600, height };
    expect(resized(view, placement, screen, wide, LARGE).zoom).toBeCloseTo(widthZoom(placement, wide, LARGE));
    const near = zoomed(view, placement, screen, LARGE, 1, { x: 500, y: 300 });
    expect(resized(near, placement, screen, wide, LARGE).zoom).toBe(1);
  });

  it("says how far down it is", () => {
    expect(scrollShare(view, placement, screen, LARGE, "x")).toBeNull();
    expect(scrollShare(view, placement, screen, LARGE, "y")!.at).toBe(0);
    const end = scrollShare(scrolled(view, placement, screen, LARGE, 0, -1e6), placement, screen, LARGE, "y")!;
    expect(end.at + end.size).toBeCloseTo(1);
  });
});

describe("a place", () => {
  it("is the same whatever the size of the window", () => {
    const from = scrolled(view, placement, screen, LARGE, 0, -700);
    const exact = exactOf(placement, from, screen)!;
    const back = viewOf(placement, exact, screen)!;
    expect(back.x).toBeCloseTo(from.x);
    expect(back.y).toBeCloseTo(from.y);
    const small = { width: 400, height: 258 };
    expect(exactOf(placement, viewOf(placement, exact, small)!, small)!.frame).toBe(exact.frame);
  });

  it("stays where it is when the book changes over it", () => {
    const from = scrolled(view, placement, screen, LARGE, 0, -900);
    const { frame } = exactOf(placement, from, screen)!;
    const gone = placement.designs.find((d) => !d.frames.includes(frame) && d.page !== null)!;
    const after = placeBook({ ...book, pages: book.pages.filter((p) => p.id !== gone.page) });
    const kept = keptView(from, placement, after, screen);
    const was = onScreen(from, placement.frameByKey.get(frame)!);
    const is = onScreen(kept, after.frameByKey.get(frame)!);
    expect(is.x).toBeCloseTo(was.x);
    expect(is.y).toBeCloseTo(was.y);
  });

  it("is a band's title at the top, or a design in the middle with its name", () => {
    const built = viewAt(placement, { at: "built" }, screen, LARGE, false)!;
    expect(bandTop(placement, band("built"), built)).toBeCloseTo(0);
    const design = placement.designs[1]!;
    const on = onScreen(viewAt(placement, { at: "design", design: design.key }, screen, LARGE, false)!, design);
    expect(on.x).toBeGreaterThanOrEqual(0);
    expect(on.y).toBeGreaterThan(LARGE.bar + NAME_OVER);
    expect(viewAt(placement, { at: "design", design: "gone" }, screen, LARGE, false)).toBeNull();
    expect(viewAt(placement, { at: "band", band: "coming:gone" }, screen, LARGE, false)).toBeNull();
  });

  it("is in a small window its line as high as the window", () => {
    const frame = placement.frames[0]!;
    const small = { width: 640, height: 258 };
    const on = onScreen(windowView(frame, placement, small, SMALL), frame);
    expect(on.x).toBeCloseTo(SMALL.side);
    expect(on.y).toBeGreaterThanOrEqual(NAME_OVER);
    expect(on.y + on.height).toBeLessThanOrEqual(small.height);
  });

  it("moves no more than it must to show a frame", () => {
    const frame = placement.frames[0]!;
    const near = openedView(frame, placement, screen, LARGE);
    expect(near.zoom).toBeLessThanOrEqual(1);
    expect(revealed(near, frame, screen, LARGE)).toBe(near);
  });

  it("is kept for each project", () => {
    const exact = { frame: placement.frames[0]!.key, offset: { x: 3, y: 4 }, zoom: 0.5 };
    keepPlace("orders", { ...exact, filled: false });
    expect(keptPlace("orders")).toEqual({ ...exact, filled: false });
    expect(keptPlace("acme")).toBeNull();
    expect(firstPlace(placement, null, screen, LARGE)).toEqual(view);
    expect(firstPlace(placement, { ...exact, frame: "gone", filled: true }, screen, LARGE)).toEqual(view);
    localStorage.clear();
  });
});

it("of a design that was built since is the screen it became, and nothing when it is gone", () => {
  const left = book.left.find((l) => l.became.length > 0)!;
  expect(startIn(book, { at: "design", design: left.page })).toEqual({
    place: { at: "spot", spot: left.became[0] },
    since: left.title,
  });
  expect(startIn(book, { at: "design", design: "gone" })).toBeNull();
  expect(startIn(book, { at: "design", design: "email" })?.since).toBeNull();
});

describe("the names", () => {
  // Whatever is looked at, the design at the top has its name on the screen.
  it.each([0.05, 0.1, 0.2, view.zoom, 1])("stay at a zoom of %s", (zoom) => {
    let at = zoomed(view, placement, screen, LARGE, zoom, { x: 0, y: 0 });
    for (let y = 0; y < placement.height; y += 150) {
      at = scrolled({ ...at, y: 0 }, placement, screen, LARGE, 0, -y * zoom);
      const seen = framesIn(placement, drawnArea(at, screen, 0)).map((f) => ({ f, on: onScreen(at, f) }));
      const first = seen.find(({ on }) => on.y < height - LARGE.bottom && on.y + on.height > LARGE.bar + 40);
      if (!first || first.on.width < 100) continue;
      const names = [
        ...heldNames(placement, at, screen, LARGE).map((n) => n.key),
        ...besideNames(placement, at, screen, LARGE).flatMap((n) => n.designs.map((d) => d.key)),
        ...placement.designs.filter((d) => onScreen(at, d).y - NAME_OVER >= LARGE.bar).map((d) => d.key),
      ];
      expect(names).toContain(first.f.design);
    }
  });

  it("of a band stays at the top until the next one pushes it out", () => {
    expect(heldBand(placement, view, LARGE)).toBeNull();
    const [one, two] = placement.bands;
    const past = { ...view, y: -one!.y * view.zoom - 20 };
    expect(heldBand(placement, past, LARGE)).toEqual({ band: one, y: 0 });
    // Nearer, the designs of the first have left before the title of the second comes.
    const far = { ...view, zoom: 0.1 };
    const pushed = { ...far, y: far.y - bandTop(placement, two!, far) + 10 };
    expect(heldBand(placement, pushed, LARGE)).toEqual({ band: one, y: 10 - LARGE.bar });
    expect(heldBand(placement, past, SMALL)).toBeNull();
  });

  it("on one line lie over no other", () => {
    const names = [0, 20, 60, 300].map((left, i) => ({ key: `${i}`, left, right: left + (i === 3 ? 200 : 18), y: 0 }));
    const shown = fitNames(names, screen);
    shown.forEach((n, i) => i && expect(n.left).toBeGreaterThan(shown[i - 1]!.right));
    expect(shown.map((n) => n.key)).toContain("3");
  });
});

describe("the frames in the page", () => {
  const large = placeBook(largeDesign());
  const order = (frames: readonly { key: string }[]) => {
    const keys = new Set(frames.map((f) => f.key));
    return large.frames.filter((f) => keys.has(f.key)).map((f) => f.key);
  };

  it("keep the order of the sheet at every zoom, also when there are too many", () => {
    const wide = { width: 20_000, height: 20_000 };
    for (const zoom of [0.05, 0.06, 0.08]) {
      const near = framesNear(large, { x: 0, y: 0, zoom }, wide);
      expect(near).toHaveLength(400);
      expect(near.map((f) => f.key)).toEqual(order(near));
    }
  });

  it("have the chosen one at its own place while it is out of view", () => {
    const near = large.frames.slice(10, 20);
    const all = withFrames(large, near, [large.frames[3]!]);
    expect(all.map((f) => f.key)).toEqual(order([large.frames[3]!, ...near]));
    expect(withFrames(large, near, [near[2]!])).toBe(near);
  });
});

describe("what is live", () => {
  it("is nothing under 12 %, and the 24 nearest above", () => {
    const at = { ...view, zoom: LEAST_LIVE_ZOOM };
    const near = framesNear(placement, at, screen);
    expect(wantsLive(near, { ...at, zoom: LEAST_LIVE_ZOOM - 0.01 }, screen)).toEqual([]);
    const wants = wantsLive(near, at, screen);
    expect(wants).toHaveLength(Math.min(MOST_LIVE, near.length));
    expect(wants.map((w) => w.far)).toEqual([...wants.map((w) => w.far)].sort((a, b) => a - b));
  });

  it("is shared by all canvases, the nearest first", () => {
    const wants = (far: number) => Array.from({ length: 20 }, (_, i) => ({ key: `${i}`, far: far + i }));
    const live = shareLive(
      new Map([
        ["design", wants(0)],
        ["story:12", wants(10)],
      ]),
    );
    expect(live.get("design")!.size + live.get("story:12")!.size).toBe(MOST_LIVE);
    expect(live.get("design")!.size).toBeGreaterThan(live.get("story:12")!.size);
  });
});

it("counts as looked at once, after two seconds in view, and again when it is drawn again", () => {
  let { looks, due, wait } = lookOn(NO_LOOKS, ["a\n1"], 0);
  expect([due, wait]).toEqual([[], LOOK_MS]);
  ({ looks, due, wait } = lookOn(looks, ["a\n1"], LOOK_MS));
  expect([due, wait]).toEqual([["a\n1"], null]);
  ({ looks, due } = lookOn(looks, ["a\n1"], LOOK_MS * 2));
  expect(due).toEqual([]);
  ({ looks, due } = lookOn(looks, ["a\n2"], LOOK_MS * 2));
  ({ due } = lookOn(looks, ["a\n2"], LOOK_MS * 3));
  expect(due).toEqual(["a\n2"]);
});

describe("what stands at a frame", () => {
  const bar = { width: 200, height: 36 };
  it("stays inside the window", () => {
    const at = toolbarPlace({ x: 850, y: -400, width: 600, height: 900 }, bar, screen, LARGE)!;
    expect(at).toEqual({ x: width - bar.width - 8, y: LARGE.bar + 4 });
    expect(toolbarPlace({ x: 0, y: 900, width: 10, height: 10 }, bar, screen, LARGE)).toBeNull();
    expect(toolbarPlace({ x: 400, y: 300, width: 40, height: 40 }, bar, screen, LARGE)!.x).toBe(320);
  });

  it("lies on the side with more room", () => {
    const frame = { x: 100, y: 0, width: 300, height: 400 };
    expect(besidePlace(frame, 340, screen, LARGE).left).toBe(412);
    expect(besidePlace({ ...frame, x: 600 }, 340, screen, LARGE).left).toBe(248);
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
});

it("bounds nothing as nothing", () => expect(boundsOf([])).toBeNull());
