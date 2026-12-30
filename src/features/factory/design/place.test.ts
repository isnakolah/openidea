/**
 * Where the designs stand: the same books and places as `crates/ide-design/tests/place.rs` reads, which also
 * says how the whole one is written again.
 */
import { describe, expect, it } from "vitest";
import type { DesignBook, DesignEntry, DesignFrame, DesignKind, DesignPage, DesignShelf } from "@/platform/ipc";
import { screenOf } from "./model";
import {
  bandAt,
  designAt,
  designsIn,
  firstBuiltBand,
  frameAt,
  framesIn,
  nearestFrame,
  nextFrame,
  placeBook,
  rectOfBand,
  rectOfDesign,
  rectOfSpot,
  type Placement,
} from "./place";
import { intersects } from "./viewport";

interface Short {
  groups?: { id: string; parts?: { id: string; title: string }[] }[];
  entries?: { id: string; kind: DesignKind; state?: DesignEntry["state"]; frame?: string; width?: number }[];
  pages?: ShortPage[];
}
interface ShortPage {
  id: string;
  shelf: DesignShelf;
  group?: string;
  part?: string;
  rows?: { id: string; title: string }[];
  choice?: string;
  problem?: string;
  built?: { picture?: string; frames: { frame: string; state: string; document?: string }[] };
  frames?: {
    id: string;
    width: number;
    height: number;
    row?: string;
    option?: string;
    becomes?: string;
    states?: { id: string; width?: number; height?: number; from?: string }[];
  }[];
}
interface Case {
  about: string;
  book: Short;
  places: ReturnType<typeof placesOf>;
}

const files = import.meta.glob<Case>("../../../../crates/ide-design/tests/place/*.json", {
  eager: true,
  import: "default",
});
const byHand = Object.values(files);
const named = (name: string) => Object.entries(files).find(([path]) => path.endsWith(`/${name}.json`))![1];
/** This repository's book as it once was; the Rust test writes it. */
const [own] = Object.values(
  import.meta.glob<Case>("../../../../crates/ide-design/tests/data/own-book.places.json", {
    eager: true,
    import: "default",
  }),
);

const pageOf = (p: ShortPage): DesignPage => ({
  id: p.id,
  shelf: p.shelf,
  title: p.id,
  group: p.group ?? null,
  part: p.part ?? null,
  place: 0,
  ownStyles: false,
  rows: p.rows ?? [],
  choice:
    p.choice === undefined
      ? null
      : {
          question: "",
          options: [],
          state: p.choice === "open" ? "open" : "chosen",
          chosen: p.choice === "open" ? null : p.choice,
          by: null,
          note: null,
          mix: null,
          atMs: null,
        },
  task: null,
  built: p.built
    ? {
        candidate: "",
        picture: p.built.picture ?? null,
        checked: null,
        differences: [],
        frames: p.built.frames.map((f) => ({ ...f, document: f.document ?? null, differences: [] })),
        by: "",
        atMs: 0,
        accepted: false,
      }
    : null,
  standing: null,
  copyOf: null,
  problem: p.problem ?? null,
});

const framesOf = (p: ShortPage): DesignFrame[] =>
  (p.frames ?? []).map((f) => ({
    id: `${p.id}/${f.id}`,
    page: p.id,
    title: f.id,
    caption: null,
    row: f.row ?? null,
    x: 0,
    y: 0,
    width: f.width,
    height: f.height,
    option: f.option ?? null,
    entry: null,
    becomes: f.becomes ?? null,
    states: (f.states ?? []).map((s) => ({
      id: s.id,
      title: s.id,
      width: s.width ?? null,
      height: s.height ?? null,
      from: s.from ?? null,
      movedOn: false,
      digest: null,
      bytes: 0,
      problem: null,
    })),
    holder: null,
  }));

const whole = ({ groups = [], entries = [], pages = [] }: Short): DesignBook => ({
  groups: groups.map((g) => ({ id: g.id, title: g.id, story: null, parts: g.parts ?? [] })),
  entries: entries.map((e) => ({
    id: e.id,
    kind: e.kind,
    name: e.id,
    state: e.state ?? "inUse",
    value: null,
    frame: e.frame ?? null,
    uses: [],
    width: e.width ?? null,
    path: null,
    captured: false,
    versions: [],
  })),
  pages: pages.map(pageOf),
  frames: pages.flatMap(framesOf),
  comments: [],
  left: [],
  capture: null,
  samples: [],
  trouble: [],
  present: [],
  history: [],
});

const placesOf = (p: Placement) => ({
  sheet: [p.width, p.height],
  bands: p.bands.map((b) => [b.key, b.y, b.height, b.count]),
  lines: p.lines.map((l) => [l.band, l.top, l.bottom]),
  titles: p.titles.map((t) => [t.key, t.x, t.y, t.width]),
  designs: p.designs.map((d) => [d.key, d.x, d.y, d.width, d.height]),
  frames: p.frames.map((f) => [f.key, f.role, f.x, f.y, f.width, f.height]),
  coming: p.frames
    .flatMap((f) => (f.coming === null ? [] : [[f.key, f.coming] as const]))
    .sort(([a], [b]) => (a < b ? -1 : 1)),
});

const keys = (things: readonly { key: string }[]) => things.map((t) => t.key);

/** No two frames touch, none but one wider than the sheet passes its edge, and each proposal is under its screen. */
function holds(book: DesignBook) {
  const placed = placeBook(book);
  const { frames } = placed;
  expect(placeBook(book)).toEqual(placed);
  expect(placed.frameByKey.size).toBe(frames.length);

  const bad: string[] = [];
  frames.forEach((a, i) => {
    if (a.x + a.width > placed.width && (a.width <= placed.width || a.x > 0)) bad.push(`${a.key} passes the edge`);
    for (let n = i + 1; n < frames.length && frames[n]!.y <= a.y + a.height; n++) {
      const b = frames[n]!;
      if (a.x + a.width >= b.x && b.x + b.width >= a.x) bad.push(`${a.key} and ${b.key} touch`);
    }
  });

  const shelves = new Map(book.pages.map((p) => [p.id, p.shelf]));
  const built = new Set(book.frames.filter((f) => shelves.get(f.page) === "built").map((f) => f.id));
  for (const frame of book.frames.filter((f) => !built.has(f.id) && built.has(screenOf(f)))) {
    const stack = placed.designByKey.get(frame.page)!.stacks.find((s) => s.screen === screenOf(frame));
    const [first, next] = stack?.runs ?? [];
    if (first?.role !== "built" || next?.y !== first.y + first.height + 160 || next.x !== first.x)
      bad.push(`${frame.id} is not under its screen`);
  }
  expect(bad).toEqual([]);
}

describe("the places", () => {
  it.each(byHand.map((c) => [c.about, c] as const))("are those worked out by hand: %s", (_, { book, places }) => {
    expect(placesOf(placeBook(whole(book)))).toEqual(places);
    holds(whole(book));
  });

  it("are the same as in Rust for a whole book", () => {
    expect(own, "PLACE_GOLDEN=write cargo test -p ide-design --test place").toBeDefined();
    const { book, places } = own!;
    expect(placesOf(placeBook(whole(book)))).toEqual(places);
    holds(whole(book));
  });

  it("move by one offset when a page is added above", () => {
    const { book } = named("phones");
    const before = placeBook(whole(book));
    const page: ShortPage = {
      id: "above",
      shelf: "next",
      group: "above",
      frames: [{ id: "new", width: 300, height: 700, states: [{ id: "usual" }] }],
    };
    const after = placeBook(
      whole({ ...book, groups: [{ id: "above" }, ...book.groups!], pages: [page, ...book.pages!] }),
    );
    const offset = 240 + 150 + 700 + 400;
    expect(after.frames.slice(1).map((f) => [f.key, f.x, f.y])).toEqual(
      before.frames.map((f) => [f.key, f.x, f.y + offset]),
    );
  });

  it("are kept by an option that was not chosen", () => {
    const placed = placeBook(whole(named("options").book));
    expect(placed.frameByKey.get("pick/a/usual")).toMatchObject({ role: "option", option: "A", chosen: false });
    expect(placed.frameByKey.get("pick/b/usual")).toMatchObject({ option: "B", chosen: true });
    expect(placed.frameByKey.get("open/a/usual")!.chosen).toBeNull();
  });

  it("say what was built, by its document or else its picture", () => {
    const placed = placeBook(whole(named("options").book));
    expect(placed.frameByKey.get("pick/b/usual#built")!.built).toEqual({ type: "document", digest: "document-1" });
    expect(placed.frameByKey.get("pick/b/paid#built")!.built).toEqual({ type: "picture", digest: "picture-1" });
  });

  it("put a picture alone under the option that was chosen, else under the last design", () => {
    const { book } = named("sketch");
    const builtOf = (short: Short) =>
      placeBook(whole(short))
        .frames.filter((f) => f.role === "asBuilt")
        .map((f) => f.key);
    expect(builtOf(book)).toEqual(["closed/banner/usual#built", "plan/two/usual#built"]);
    const pages = book.pages!.map((p) => (p.choice ? { ...p, choice: "open" } : p));
    expect(builtOf({ ...book, pages })).toEqual(["closed/page/usual#built", "plan/two/usual#built"]);
  });

  it("name a screen that is shown again, and its original", () => {
    const placed = placeBook(whole(named("phones").book));
    expect(placed.frameByKey.get("home/table/usual@tip")).toMatchObject({
      again: "home/table/usual",
      spot: "home/table/usual",
      design: "tip",
      band: "coming:pay",
      coming: null,
    });
    expect(placed.frameBySpot.get("home/table/usual")!.key).toBe("home/table/usual");
  });

  it("of an empty book are none", () => {
    const placed = placeBook(whole({}));
    expect(placed).toMatchObject({ width: 1800, height: 0, bands: [], frames: [] });
    expect([
      nearestFrame(placed, { x: 0, y: 0 }),
      bandAt(placed, 0),
      designAt(placed, 0),
      firstBuiltBand(placed),
    ]).toEqual([null, null, null, null]);
  });
});

describe("looking up", () => {
  const phones = placeBook(whole(named("phones").book));
  const shelves = placeBook(whole(named("both-shelves").book));
  const options = placeBook(whole(named("options").book));

  it("finds the same as walking all of them", () => {
    for (const placed of [phones, shelves, options, placeBook(whole(named("wide").book))])
      for (let y = -300; y < placed.height + 300; y += 170)
        for (const x of [-50, 350, 1200]) {
          const area = { x, y, width: 500, height: 420 };
          expect(framesIn(placed, area)).toEqual(placed.frames.filter((f) => intersects(f, area)));
          expect(designsIn(placed, area)).toEqual(placed.designs.filter((d) => intersects(d, area)));
          const gap = (f: (typeof placed.frames)[number]) =>
            Math.hypot(Math.max(f.x - x, 0, x - f.x - f.width), Math.max(f.y - y, 0, y - f.y - f.height));
          expect(gap(nearestFrame(placed, { x, y })!)).toBe(Math.min(...placed.frames.map(gap)));
        }
  });

  it("goes from frame to frame", () => {
    const go = (from: string, ...way: Parameters<typeof nextFrame>[2][]) =>
      way.reduce<string | null>((at, d) => (at === null ? null : (nextFrame(phones, at, d)?.key ?? null)), from);
    expect(go("home/table/empty@tip", "down")).toBe("tip/tip/paid");
    expect(go("home/table/usual@tip", "right")).toBe("home/table/empty@tip");
    expect(go("home/table/usual@tip", "right", "right")).toBe("split/split/usual");
    expect(go("split/split/usual", "right")).toBeNull();
    expect(go("home/table/usual@tip", "left")).toBeNull();
    expect(go("home/table/usual@tip", "up")).toBeNull();
    expect(go("tip/tip/usual", "up")).toBe("home/table/usual@tip");
    expect(go("tip/tip/usual", "down")).toBe("loose/a/usual");
    expect(go("home/table/usual", "down")).toBeNull();
  });

  it("goes down from a built screen to what it becomes", () => {
    expect(nextFrame(options, "shop/cart/usual@open", "down")!.key).toBe("open/a/usual");
    expect(nextFrame(shelves, "list/table/usual@filter", "down")!.key).toBe("filter/bar/usual");
  });

  it("knows a spot, a screen and a page", () => {
    expect(frameAt(phones, "home/table/empty")!.key).toBe("home/table/empty");
    expect(frameAt(phones, "home/table/gone")!.key).toBe("home/table/usual");
    expect(frameAt(phones, "tip")!.key).toBe("tip/tip/usual");
    expect(frameAt(phones, "nowhere/at/all")).toBeNull();
    expect(rectOfSpot(phones, "home/table/empty")).toEqual({ x: 380, y: 3930, width: 300, height: 600 });
    expect(rectOfSpot(phones, "tip/tip")).toEqual({ x: 0, y: 1150, width: 680, height: 600 });
    expect(rectOfSpot(phones, "tip")).toEqual({ x: 0, y: 390, width: 680, height: 1360 });
    expect(rectOfDesign(phones, "tip")).toEqual(rectOfSpot(phones, "tip"));
    expect(rectOfSpot(phones, "nowhere")).toBeNull();
    expect(rectOfBand(phones, "built:home")).toEqual({ x: 0, y: 3930, width: 1800, height: 600 });
  });

  it("knows the band and the design at a height", () => {
    expect(firstBuiltBand(phones)!.key).toBe("built:home");
    expect([0, 390, 2000, 2540, 9000].map((y) => bandAt(phones, y)!.key)).toEqual([
      "coming:pay",
      "coming:pay",
      "coming:pay",
      "coming:",
      "built:home",
    ]);
    expect(designAt(phones, 500)!.key).toBe("tip");
    expect(designAt(phones, 500, 900)!.key).toBe("split");
    expect(designAt(phones, 1800)!.key).toBe("loose");
    expect(designAt(phones, 9000)!.key).toBe("home");
    expect(keys(designsIn(phones, { x: 0, y: 0, width: 1800, height: 1000 }))).toEqual(["tip", "split"]);
  });
});
