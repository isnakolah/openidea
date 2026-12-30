import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DesignBook } from "@/platform/ipc";
import { page, tableDesign } from "../sample/design";
import type { CanvasTop } from "./canvasApi";
import { bandsOf, fadedBy, firstFound, markedRow, placeOfRow, rowsOf, unfoldedAtFirst, wantedOf } from "./designList";
import { CanvasList } from "./SideList";
import type { Show } from "./standing";
import { useDesign, useSideList } from "./state";

const canvas = vi.hoisted(() => ({
  top: null as CanvasTop | null,
  fresh: new Set<string>(),
  beginSearch: vi.fn(),
  endSearch: vi.fn(),
  fadeDesigns: vi.fn(),
  flyTo: vi.fn(() => true),
}));
vi.mock("../client", () => ({ factoryClient: () => ({}) }));
vi.mock("./newSince", () => ({ useNewDesigns: () => canvas.fresh }));
vi.mock("./canvasApi", async (real) => ({
  ...(await real<object>()),
  beginSearch: canvas.beginSearch,
  endSearch: canvas.endSearch,
  fadeDesigns: canvas.fadeDesigns,
  flyTo: canvas.flyTo,
  useCanvasTop: () => canvas.top,
  whereIs: () => ({ at: "top" }),
}));

let book: DesignBook;
const fresh = useDesign.getInitialState();

beforeEach(() => {
  vi.clearAllMocks();
  book = tableDesign();
  canvas.top = null;
  canvas.fresh = new Set();
  useDesign.setState({ ...fresh, book, view: "canvas" }, true);
  useSideList.setState({ narrow: false });
  // jsdom lays nothing out: the list needs a size to draw what is in it.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(264);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(800);
});
afterEach(() => vi.restoreAllMocks());

const rowsFor = (over: { query?: string; only?: Show | null; open?: boolean } = {}) =>
  rowsOf(book, {
    query: over.query ?? "",
    only: over.only ?? null,
    isOpen: over.open === undefined ? unfoldedAtFirst : () => over.open!,
  });
const keys = (rows: ReturnType<typeof rowsOf>) => rows.map((r) => r.key);

describe("the rows", () => {
  it("are what is coming, what is built, then components and assets", () => {
    expect(bandsOf(book).map((b) => b.key)).toEqual([
      "coming:guests",
      "coming:staff",
      "built:guests",
      "built:",
      "components",
      "assets",
    ]);
    expect(keys(rowsFor())).toEqual([
      "band:coming:guests",
      "design:email",
      "design:pay-place",
      "design:checkout-tip",
      "band:coming:staff",
      "design:staff-view",
      "design:table-plan",
      "band:built:guests",
      "band:built:",
      "band:components",
      "band:assets",
    ]);
  });

  it("begin with a big feature folded", () => {
    const pages = Array.from({ length: 13 }, (_, i) => page(`d${i}`, `Design ${i}`, { group: "guests" }));
    const [big] = bandsOf({ ...book, pages });
    expect(unfoldedAtFirst(big!)).toBe(false);
    expect(unfoldedAtFirst({ ...big!, pages: pages.slice(1) })).toBe(true);
  });

  it("have a group that is only on Built once, and a new one without pages", () => {
    book = {
      ...book,
      groups: [...book.groups, { id: "new", title: "New group" }],
      pages: book.pages.filter((p) => p.shelf === "built"),
    };
    expect(bandsOf(book).map((b) => b.key)).toEqual([
      "coming:staff",
      "coming:new",
      "built:guests",
      "built:",
      "components",
      "assets",
    ]);
  });

  it("have no head when there is nothing to tell apart", () => {
    book = { ...book, groups: [], entries: [], pages: [page("one", "One"), page("two", "Two")] };
    expect(keys(rowsFor())).toEqual(["design:one", "design:two"]);
  });

  it("of a search are of both shelves, whatever is folded or filtered", () => {
    const rows = rowsFor({ query: "booking form", only: "offered", open: false });
    expect(keys(rows)).toEqual([
      "band:coming:guests",
      "design:checkout-tip",
      "frame:checkout-tip/form",
      "band:built:guests",
      "design:booking",
      "frame:booking/form",
    ]);
    expect(rows[0]).toMatchObject({ found: 1 });
    expect(firstFound(rows)).toBe("design:checkout-tip");
    expect(rows.map(placeOfRow)).toEqual([
      { at: "band", band: "coming:guests" },
      { at: "design", design: "checkout-tip" },
      { at: "spot", spot: "checkout-tip/form" },
      { at: "band", band: "built:guests" },
      { at: "design", design: "booking" },
      { at: "spot", spot: "booking/form" },
    ]);
    expect(keys(rowsFor({ query: "footer" }))).toContain("design:entry:footer");
    expect(firstFound(rowsFor({ query: "nowhere" }))).toBeNull();
  });
});

describe("the marked row", () => {
  it.each<[string, CanvasTop | null, string | null]>([
    ["the design at the top", { band: "coming:guests", design: "email" }, "design:email"],
    ["the band over its title", { band: "coming:guests", design: null }, "band:coming:guests"],
    ["the band while it is folded", { band: "built:guests", design: "site" }, "band:built:guests"],
    ["none before the canvas is there", null, null],
    ["none for a band that is gone", { band: "built:gone", design: "gone" }, null],
  ])("is %s", (_, top, key) => expect(markedRow(rowsFor(), top)).toBe(key));

  it("is of an entry too", () => {
    const top = { band: "components", design: "entry:footer" };
    expect(markedRow(rowsFor({ open: true }), top)).toBe("design:entry:footer");
  });
});

describe("a filter", () => {
  it("fades all but its own designs, and nothing without one", () => {
    expect(fadedBy(book, null)).toBeNull();
    const faded = fadedBy(book, "offered")!;
    expect(faded.has("staff-view")).toBe(false);
    for (const key of ["email", "table-plan", "site", "parts", "entry:footer", "entry:map"])
      expect(faded.has(key)).toBe(true);
  });

  it("lists only them", () => {
    expect(keys(rowsFor({ only: "offered", open: false }))).toEqual(["band:coming:staff", "design:staff-view"]);
  });
});

it("approves together only what is coming", () => {
  const rows = rowsFor({ open: true });
  const wanted = (...picked: string[]) => wantedOf(rows, new Set(picked));
  expect(wanted("band:coming:guests", "design:email", "design:staff-view")).toEqual({
    groups: ["guests"],
    pages: ["staff-view"],
  });
  expect(wanted("design:email", "design:site", "band:built:guests")).toBeNull();
});

const list = () => screen.getByRole("tree", { name: "Designs" });
const row = (name: RegExp) => within(list()).getByRole("treeitem", { name });
const names = () =>
  within(list())
    .getAllByRole("treeitem")
    .map((r) => r.getAttribute("aria-label"));
const field = () => screen.getByRole("textbox", { name: "Find in Designs" });
const show = () => {
  const { rerender } = render(<CanvasList book={book} />);
  return (top: CanvasTop) => {
    canvas.top = top;
    rerender(<CanvasList book={book} />);
  };
};

describe("the list", () => {
  it("says where each stands, and what is new", () => {
    canvas.fresh = new Set(["email", "site"]);
    show();
    expect(names()).toEqual([
      "For guests, 3 designs, 1 is being built",
      "Email confirmation, Being built by #47, New since you looked",
      "Where Pay goes, B is chosen",
      "Tip at checkout, Not drawn yet",
      "For staff, 2 designs, 1 waits for your choice",
      "Staff view, Waits for your choice",
      "Table plan, Built by #43. Waits for the capture",
      "For guests, 2 designs, Built, New since you looked",
      "Other, 1 design, Built",
      "Components, 7",
      "Assets, 5",
    ]);
  });

  it("goes along with the canvas and never takes the keyboard", () => {
    const goTo = show();
    goTo({ band: "coming:guests", design: "email" });
    expect(row(/^Email/)).toHaveAttribute("aria-selected", "true");
    expect(row(/^Email/).querySelector("[aria-current]")).not.toBeNull();
    expect(list()).not.toHaveFocus();
    // While it has the keyboard its cursor stays where it is.
    act(() => list().focus());
    goTo({ band: "coming:staff", design: "staff-view" });
    expect(row(/^Email/)).toHaveAttribute("aria-selected", "true");
    expect(row(/^Staff view/).querySelector("[aria-current]")).not.toBeNull();
    expect(canvas.flyTo).not.toHaveBeenCalled();
  });

  it("flies with a press, and a press on a band unfolds it", () => {
    show();
    fireEvent.click(row(/^Email/));
    expect(canvas.flyTo).toHaveBeenLastCalledWith({ at: "design", design: "email" }, { choose: true });
    fireEvent.click(row(/^Components/));
    expect(canvas.flyTo).toHaveBeenLastCalledWith({ at: "band", band: "components" }, { choose: false });
    expect(row(/^Footer/)).toBeInTheDocument();
    fireEvent.click(row(/^Components/));
    expect(row(/^Footer/)).toBeInTheDocument();
  });

  it("fades with a chip, and not after it is gone", () => {
    const { unmount } = render(<CanvasList book={book} />);
    fireEvent.click(screen.getByRole("button", { name: /^Waits for you/ }));
    expect(canvas.fadeDesigns).toHaveBeenLastCalledWith(fadedBy(book, "offered"));
    expect(canvas.flyTo).not.toHaveBeenCalled();
    unmount();
    expect(canvas.fadeDesigns).toHaveBeenLastCalledWith(null);
  });
});

describe("a search", () => {
  const type = (value: string) => fireEvent.change(field(), { target: { value } });
  const press = (key: string) => fireEvent.keyDown(field(), { key });

  it("begins with a letter, moves in the list only, and flies with Enter", () => {
    show();
    fireEvent.keyDown(list(), { key: "b" });
    expect(field()).toHaveValue("b");
    expect(field()).toHaveFocus();
    expect(canvas.beginSearch).toHaveBeenCalledOnce();
    type("booking form");
    expect(names()).toEqual([
      "For guests, 1 design, 1 is being built",
      "Tip at checkout, Not drawn yet",
      "Booking form",
      "For guests, 1 design, Built",
      "Booking",
      "Booking form",
    ]);
    expect(row(/^Tip at checkout/)).toHaveAttribute("aria-selected", "true");
    press("ArrowDown");
    expect(canvas.flyTo).not.toHaveBeenCalled();
    press("Enter");
    expect(canvas.flyTo).toHaveBeenCalledExactlyOnceWith({ at: "spot", spot: "checkout-tip/form" }, { choose: true });
    expect(field()).toHaveFocus();
    expect(field()).toHaveValue("booking form");
  });

  it("is cleared by Escape, and then goes back to where it began", () => {
    show();
    act(() => useDesign.setState({ finding: "tip" }));
    press("Escape");
    expect(field()).toHaveValue("");
    expect(canvas.endSearch).not.toHaveBeenCalled();
    press("Escape");
    expect(canvas.endSearch).toHaveBeenCalledExactlyOnceWith(true);
    expect(screen.queryByRole("textbox", { name: "Find in Designs" })).toBeNull();
  });

  it("says when there is nothing", () => {
    show();
    act(() => useDesign.setState({ finding: "nowhere" }));
    expect(screen.getByText("Nothing found")).toBeInTheDocument();
    press("Enter");
    expect(canvas.flyTo).not.toHaveBeenCalled();
  });
});

it("is a letter for each band in the strip, which flies there", () => {
  useSideList.setState({ narrow: true });
  canvas.top = { band: "coming:staff", design: "staff-view" };
  show();
  const strip = within(screen.getByRole("navigation", { name: "Designs" }));
  expect(strip.getAllByRole("button").map((b) => [b.textContent!.charAt(0), b.getAttribute("aria-label")])).toEqual([
    ["F", "For guests, 1 is being built"],
    ["F", "For staff, 1 waits for your choice"],
    ["F", "For guests, Built"],
    ["O", "Other, Built"],
    ["C", "Components, 7"],
    ["A", "Assets, 5"],
  ]);
  expect(strip.getByRole("button", { name: /^For staff/ })).toHaveAttribute("aria-current", "true");
  fireEvent.click(strip.getByRole("button", { name: /^Assets/ }));
  expect(canvas.flyTo).toHaveBeenCalledExactlyOnceWith({ at: "band", band: "assets" });
});
