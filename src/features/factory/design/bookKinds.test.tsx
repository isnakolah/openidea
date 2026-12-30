import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DesignBook, DesignEntry } from "@/platform/ipc";
import { tableDesign } from "../sample/design";
import { builtFrames, countOfKind, looseScreens, placeOfEntry } from "./bookKinds";
import { BookView } from "./BookView";
import type { BesideFrame } from "./canvasApi";
import { useEntryBeside } from "./EntryDetail";
import { HistoryView } from "./HistoryView";
import { entriesOf } from "./model";
import type { PlacedFrame } from "./place";
import { BookList } from "./SideList";
import { useDesign, useSideList } from "./state";

const canvas = vi.hoisted(() => ({
  chosen: [] as Partial<PlacedFrame>[],
  openLargeCanvas: vi.fn(async () => undefined),
  showBeside: vi.fn(),
}));
vi.mock("../client", () => ({ factoryClient: () => ({ drawing: async () => ({ document: null, problem: null }) }) }));
vi.mock("./newSince", () => ({ useNewDesigns: () => new Set() }));
vi.mock("./canvasApi", async (real) => ({
  ...(await real<object>()),
  openLargeCanvas: canvas.openLargeCanvas,
  showBeside: canvas.showBeside,
  useChosen: () => canvas.chosen,
}));

let book: DesignBook;
const fresh = useDesign.getInitialState();
const over = (id: string, change: Partial<DesignEntry>) =>
  (book = { ...book, entries: book.entries.map((e) => (e.id === id ? { ...e, ...change } : e)) });
const entry = (id: string) => book.entries.find((e) => e.id === id)!;

beforeEach(() => {
  vi.clearAllMocks();
  book = tableDesign();
  canvas.chosen = [];
  useDesign.setState({ ...fresh, book }, true);
  useSideList.setState({ narrow: false });
});

describe("the number of a kind", () => {
  it("is for Screens the built frames and the screens on no built page, without the retired ones", () => {
    const count = () => Number(countOfKind(book, "screen")?.text);
    const frames = builtFrames(book).length;
    const loose = () => looseScreens(book, entriesOf(book, "screen")).map((e) => e.id);
    expect(frames).toBe(17);
    // Its frame is on Coming Next.
    expect(loose()).toEqual(["email"]);
    expect(count()).toBe(frames + 1);
    // The frame of a retired entry is built all the same.
    over("opening-hours", { state: "retired" });
    expect(count()).toBe(frames + 1);
    over("email", { state: "retired" });
    expect(loose()).toEqual([]);
    expect(count()).toBe(frames);
  });

  it("is for the others their entries, and left out where there are none", () => {
    expect(countOfKind(book, "component")).toEqual({ text: "7", fresh: 0 });
    over("footer", { state: "proposed" });
    expect(countOfKind(book, "component")).toEqual({ text: "6 + 1", fresh: 1 });
    book = { ...book, entries: [], frames: [] };
    for (const kind of ["screen", "component", "asset"] as const) expect(countOfKind(book, kind)).toBeNull();
  });
});

it("knows where an entry stands", () => {
  expect(placeOfEntry(book, entry("footer"))).toEqual({ at: "design", design: "entry:footer" });
  expect(placeOfEntry(book, entry("checkout"))).toEqual({ at: "spot", spot: "booking/checkout" });
  expect(placeOfEntry(book, entry("ink"))).toBeNull();
  over("footer", { state: "retired" });
  expect(placeOfEntry(book, entry("footer"))).toBeNull();
});

describe("the sections", () => {
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  it("open the canvas, and the values their lists", () => {
    render(<BookList book={book} />);
    press("Screens, 18");
    press("Components, 7");
    press("Assets, 5");
    expect(canvas.openLargeCanvas.mock.calls).toEqual([
      [{ at: "built" }],
      [{ at: "band", band: "components" }],
      [{ at: "band", band: "assets" }],
    ]);
    press("Spacing, 6");
    expect(useDesign.getState()).toMatchObject({ view: "book", kind: "spacing" });
  });

  it("have no number and lead nowhere without anything", () => {
    book = { ...book, entries: book.entries.filter((e) => e.kind !== "asset") };
    render(<BookList book={book} />);
    const assets = screen.getByRole("button", { name: "Assets" });
    expect(assets).toHaveTextContent(/^Assets$/);
    expect(assets).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(assets);
    expect(canvas.openLargeCanvas).not.toHaveBeenCalled();
  });
});

describe("a search in the Book", () => {
  it("lists screens and components as rows that go to the canvas", () => {
    render(<BookView book={book} query="footer" />);
    fireEvent.click(within(screen.getByRole("region", { name: "Components" })).getByRole("button", { name: "Footer" }));
    expect(canvas.openLargeCanvas).toHaveBeenLastCalledWith({ at: "design", design: "entry:footer" }, { choose: true });
    // The frame that draws it is not listed a second time.
    expect(screen.queryByRole("region", { name: "Screens" })).toBeNull();
  });

  it("leads to a built screen", () => {
    render(<BookView book={book} query="menu page" />);
    const screens = within(screen.getByRole("region", { name: "Screens" }));
    fireEvent.click(screens.getByRole("button", { name: /^Menu page/ }));
    expect(canvas.openLargeCanvas).toHaveBeenLastCalledWith({ at: "spot", spot: "site/menu" }, { choose: true });
  });
});

describe("the facts of an entry", () => {
  const Canvas = () => {
    useEntryBeside();
    return null;
  };
  const last = () => canvas.showBeside.mock.lastCall![0] as BesideFrame | null;

  it("stand beside it while it is chosen, without its picture", () => {
    canvas.chosen = [{ key: "entry:order-summary", role: "entry", entry: "order-summary" }];
    const { rerender } = render(<Canvas />);
    expect(last()).toMatchObject({ frame: "entry:order-summary", label: "Order summary" });
    const card = render(last()!.content);
    expect(within(card.container).getByText("Checkout")).toBeInTheDocument();
    expect(card.container.querySelector("iframe")).toBeNull();
    canvas.chosen = [{ key: "booking/form/usual", role: "built", entry: "booking-form" }];
    rerender(<Canvas />);
    expect(last()).toBeNull();
  });

  it("leave another card alone that took their place", () => {
    canvas.chosen = [{ key: "entry:footer", role: "entry", entry: "footer" }];
    const { unmount } = render(<Canvas />);
    act(() => last()!.onClose!());
    unmount();
    expect(canvas.showBeside).toHaveBeenCalledOnce();
  });
});

it("goes from the history to the screen that a design became", () => {
  render(<HistoryView book={book} />);
  const [first] = screen.getAllByRole("listitem");
  expect(first).toHaveTextContent(/^Book without an account · Built since/);
  fireEvent.click(within(first!).getByRole("button", { name: "Booking form" }));
  expect(canvas.openLargeCanvas).toHaveBeenCalledExactlyOnceWith(
    { at: "spot", spot: "booking/form" },
    { choose: true },
  );
});
