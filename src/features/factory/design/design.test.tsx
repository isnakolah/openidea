import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setContext } from "@/platform/context";
import type { DesignBook, DesignDrawingOf, FactoryAction, FactoryReceipt } from "@/platform/ipc";
import { provideNotificationService } from "@/workbench/contributions";
import { orders } from "../sample/board";
import { applyDesign, drawingOf, firstDesign, tableDesign, tipVersions } from "../sample/design";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { addPaths } from "./addFiles";
import { pictureWidth } from "./BookView";
import { mixText } from "./CanvasView";
import { CommentsPanel } from "./CommentsPanel";
import { DesignEditor } from "./DesignEditor";
import { forgetDrawings } from "./drawings";
import { HistoryView } from "./HistoryView";
import {
  framesOn,
  layOutBook,
  layOutOptions,
  spacingGroups,
  specimensOf,
  stepComment,
  textFamilyOf,
  typeGroups,
  typeOf,
  versionBefore,
} from "./model";
import { loadBook, moveFrames, openComment, openPage, setNarrow, showsOptions, useDesign, useSideList } from "./state";

const host = vi.hoisted(() => ({
  act: vi.fn(),
  designChoose: vi.fn(),
  design: vi.fn(),
  drawing: vi.fn(),
  drawingVersions: vi.fn(),
  foundations: vi.fn(),
  snapshot: vi.fn(),
  task: vi.fn(),
}));
vi.mock("../client", () => ({ factoryClient: () => host }));

let book: DesignBook;
const sent = () => host.act.mock.calls.map(([a]) => a as FactoryAction);
const fresh = useDesign.getInitialState();

beforeEach(() => {
  localStorage.clear();
  book = tableDesign();
  useDesign.setState({ ...fresh, views: {} }, true);
  useSideList.setState({ narrow: false });
  useFactory.setState({ factory: tableForTwo(), drafts: {} });
  host.snapshot.mockImplementation(async () => useFactory.getState().factory);
  forgetDrawings();
  host.design.mockImplementation(async () => ({ stamp: null, book }));
  host.drawing.mockImplementation(async (of: DesignDrawingOf) => drawingOf(book, of));
  host.drawingVersions.mockImplementation(async (spot: string) => tipVersions[spot] ?? []);
  host.act.mockReset().mockImplementation(async (action: FactoryAction): Promise<FactoryReceipt> => {
    const done = applyDesign(book, action);
    book = done.book;
    return { revision: 1, task: null, message: null, made: done.made, next: null, repeated: false };
  });
  // jsdom lays nothing out: the canvas needs a size to draw frames.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(800);
});
afterEach(() => vi.restoreAllMocks());

const show = async () => {
  render(<DesignEditor />);
  await act(loadBook);
};
const press = (name: string | RegExp) => act(async () => fireEvent.click(screen.getByRole("button", { name })));

describe("without a factory", () => {
  beforeEach(() => useFactory.setState({ factory: null }));

  it("shows the book all the same, and says why nothing can be changed", async () => {
    const notify = vi.fn();
    provideNotificationService({ notify } as never);
    await show();
    expect(screen.queryByText("This project has no factory")).toBeNull();
    act(() => openPage("checkout-tip"));
    const why = "Start the factory first. Until then the design book can only be read.";
    await act(() => addPaths(["/work/orders/tip.png"]));
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ level: "info", title: "The design book was not changed", body: why }),
    );
    expect(sent()).toEqual([]);
  });

  it("takes a choice, and another one instead", async () => {
    const notify = vi.fn();
    provideNotificationService({ notify } as never);
    host.designChoose.mockImplementation(async (page: string, option: string, note: string | null) => {
      book = applyDesign(book, { type: "designChoose", page, option, note }).book;
    });
    await show();
    act(() => openPage("staff-view"));
    await press("Choose A");
    expect(host.designChoose).toHaveBeenCalledExactlyOnceWith("staff-view", "A", null);
    const option = (name: string) => within(screen.getByRole("region", { name }));
    expect(option("Option A, By time").getByText("Chosen")).toBeTruthy();
    expect(option("Option B, By table").getByText("Kept in history")).toBeTruthy();
    await press("Choose B Instead");
    expect(option("Option B, By table").getByText("Chosen")).toBeTruthy();
    expect(notify).not.toHaveBeenCalled();
    host.designChoose.mockRejectedValueOnce(new Error("There is no design A here"));
    await press("Choose A Instead");
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: "The design book was not changed" }),
    );
    expect(sent()).toEqual([]);
  });

  it("leads to Work while the project is set up", async () => {
    const notify = vi.fn();
    provideNotificationService({ notify } as never);
    await show();
    setContext("factorySetup", true);
    await act(() => addPaths(["/work/orders/tip.png"]));
    setContext("factorySetup", false);
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ actions: [expect.objectContaining({ label: "Open the Board" })] }),
    );
    expect(sent()).toEqual([]);
  });

  it("offers to make the project a factory when it has no book", async () => {
    host.design.mockResolvedValue({ stamp: "", book: null });
    await show();
    expect(screen.getByText("This project has no factory")).toBeTruthy();
  });

  it("does so on a host that shows no book without a factory", async () => {
    host.design.mockRejectedValue(
      Object.assign(new Error("This project has no factory"), { kind: "unavailable", data: null }),
    );
    await show();
    expect(screen.getByText("This project has no factory")).toBeTruthy();
    expect(screen.queryByText("The design book could not be read")).toBeNull();
  });
});

describe("the side list", () => {
  it("narrows as a whole with one button and stays so", async () => {
    await show();
    expect(screen.getByRole("navigation").className).not.toMatch(/narrow/);
    await press("Show Only Icons in the List");
    const list = screen.getByRole("navigation");
    expect(list.className).toMatch(/narrow/);
    // Every row is still there with its name, in words and as a tooltip.
    expect(within(list).getAllByRole("button")).toHaveLength(6);
    expect(within(list).getByRole("button", { name: "Screens, 5 + 1" }).dataset.tooltip).toBe("Screens · 5 + 1");
    expect(localStorage.getItem("openidea.factory.designList")).toBe("icons");
    // The canvas's list is the same list.
    act(() => openPage("email"));
    expect(screen.getByRole("navigation").className).toMatch(/narrow/);
    await press("Show Names in the List");
    expect(localStorage.getItem("openidea.factory.designList")).toBe("names");
  });

  it("still narrows when nothing can be stored", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    setNarrow(true);
    expect(useSideList.getState().narrow).toBe(true);
  });
});

describe("the book", () => {
  it("shows an entry with its parts, versions and changes", async () => {
    await show();
    await press(/^Checkout/);
    const detail = screen.getByRole("complementary", { name: "Checkout" });
    expect(within(detail).getByText("Order summary")).toBeTruthy();
    expect(within(detail).getByText("Pay sits under the summary. The footer scrolls")).toBeTruthy();
    await act(async () =>
      fireEvent.click(within(detail).getAllByRole("button", { name: /^Compare with the drawing of/ })[1]!),
    );
    const compare = screen.getByRole("region", { name: "Checkout, before and after" });
    await waitFor(() =>
      expect([...compare.querySelectorAll("iframe")].map((f) => f.srcdoc.includes("Your card was declined"))).toEqual([
        true,
        false,
      ]),
    );
    fireEvent.keyDown(compare, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Checkout, before and after" })).toBeNull();
  });

  it("says so when it is empty, and offers files", async () => {
    book = tableDesign({ entries: [], pages: [], frames: [], comments: [] });
    await show();
    expect(screen.getByText("No designs yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add Designs…" })).toBeTruthy();
  });

  it("explains a book that can't be read", async () => {
    host.design.mockRejectedValue(new Error("The host is away"));
    await show();
    expect(screen.getByText("The host is away")).toBeTruthy();
  });

  it("shares a row between its cards", () => {
    expect(pictureWidth(840)).toBe((840 - 30) / 4 - 16);
    expect(pictureWidth(100)).toBe(174);
  });

  it("lays out what a project had on day one without overlaps", () => {
    const items = layOutBook(firstDesign()).flatMap((s) => s.items);
    expect(items).toHaveLength(24);
    for (const a of items)
      for (const b of items)
        if (a !== b)
          expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(
            true,
          );
  });
});

describe("frames", () => {
  it("are drawn in a sandbox that grants nothing", async () => {
    await show();
    act(() => openPage("email"));
    await waitFor(() => expect(document.querySelectorAll("iframe")).toHaveLength(5));
    for (const f of document.querySelectorAll("iframe")) {
      expect(f.getAttribute("sandbox")).toBe("");
      expect(f.getAttribute("referrerpolicy")).toBe("no-referrer");
      expect(f.hasAttribute("src")).toBe(false);
      expect(f.srcdoc).toContain("default-src 'none'");
    }
  });

  it("move at once and go back when the factory refuses", async () => {
    await act(loadBook);
    let refuse!: (e: Error) => void;
    host.act.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    const moving = moveFrames({ "email/wide": { x: 900, y: 60 } });
    expect(useDesign.getState().moves["email/wide"]).toEqual({ x: 900, y: 60 });
    await waitFor(() => expect(host.act).toHaveBeenCalled());
    refuse(new Error("Designer is drawing it"));
    await moving;
    expect(useDesign.getState().moves).toEqual({});
    expect(useDesign.getState().book!.frames.find((f) => f.id === "email/wide")!.x).toBe(340);
  });

  it("send only the last place when moved again before their turn", async () => {
    await act(loadBook);
    void moveFrames({ "email/wide": { x: 400, y: 60 } });
    await moveFrames({ "email/wide": { x: 500, y: 60 } });
    expect(sent()).toEqual([{ type: "designFramesMove", moves: [{ frame: "email/wide", x: 500, y: 60 }] }]);
    expect(useDesign.getState().moves).toEqual({});
  });

  it("move with the arrow keys, but not while another hand holds them", async () => {
    await show();
    act(() => openPage("email"));
    const canvas = screen.getByRole("region", { name: "Design canvas, page Email confirmation" });
    act(() => useDesign.setState({ selection: ["email/no-table"] }));
    fireEvent.keyDown(canvas, { key: "ArrowRight" });
    act(() => useDesign.setState({ selection: ["email/narrow"] }));
    await act(async () => fireEvent.keyDown(canvas, { key: "ArrowRight", shiftKey: true }));
    expect(sent()).toEqual([{ type: "designFramesMove", moves: [{ frame: "email/narrow", x: 42, y: 52 }] }]);
  });
});

describe("comments", () => {
  it("start on the selected frame from the keyboard; the draft survives closing and a refusal", async () => {
    await show();
    act(() => openPage("email"));
    const canvas = screen.getByRole("region", { name: "Design canvas, page Email confirmation" });
    act(() => useDesign.setState({ selection: ["email/wide"] }));
    fireEvent.keyDown(canvas, { key: "c" });
    const box = () => screen.getByRole("textbox", { name: "Comment on Wide, 600" });
    fireEvent.change(box(), { target: { value: "Too wide" } });
    fireEvent.keyDown(box(), { key: "Escape" });
    fireEvent.keyDown(canvas, { key: "c" });
    expect(box()).toHaveProperty("value", "Too wide");
    host.act.mockRejectedValueOnce(new Error("No"));
    await act(async () => fireEvent.keyDown(box(), { key: "Enter" }));
    expect(box()).toHaveProperty("value", "Too wide");
    await act(async () => fireEvent.keyDown(box(), { key: "Enter" }));
    expect(sent().at(-1)).toEqual({
      type: "designComment",
      page: "email",
      frame: "email/wide",
      frameState: null,
      x: 0.5,
      y: 0.5,
      text: "Too wide",
    });
    expect(useFactory.getState().drafts["design:new:email"] ?? "").toBe("");
  });

  it("are answered and settled in the list", async () => {
    render(<CommentsPanel />);
    await act(loadBook);
    act(() => openPage("email"));
    const thread = screen.getByRole("article", { name: "Comment 1, Narrow, 375" });
    await act(async () => fireEvent.click(within(thread).getByRole("button", { name: "Looks Right" })));
    expect(sent()).toEqual([{ type: "designResolve", comment: "c1" }]);
    act(() => openComment("c2"));
    const reply = screen.getByRole("textbox", { name: "Reply to comment 2" });
    fireEvent.change(reply, { target: { value: "Good" } });
    await act(async () => fireEvent.keyDown(reply, { key: "Enter" }));
    expect(sent().at(-1)).toEqual({ type: "designReply", comment: "c2", text: "Good" });
  });

  it("are walked through in order, past resolved ones, and round again", () => {
    const open = book.comments.filter((c) => c.page === "email");
    expect(stepComment(open, null, 1)?.number).toBe(1);
    expect(stepComment(open, "c1", 1)?.number).toBe(2);
    expect(stepComment(open, "c2", 1)?.number).toBe(1);
    expect(stepComment(open, null, -1)?.number).toBe(2);
  });
});

describe("choosing", () => {
  it("shows the options level and at one zoom, or in one place", () => {
    const page = book.pages.find((p) => p.id === "staff-view")!;
    const [a, b] = layOutOptions(book, page);
    expect(a!.y).toBe(b!.y);
    expect(b!.x - a!.x).toBe(556);
    const one = layOutOptions(book, page, true);
    expect(one[0]!.x).toBe(one[1]!.x);
  });

  it("marks the choice, keeps the other and lets the person change their mind", async () => {
    await show();
    act(() => openPage("staff-view"));
    expect(screen.getByText("Recommended")).toBeTruthy();
    await press("Choose B");
    expect(sent()).toEqual([{ type: "designChoose", page: "staff-view", option: "B", note: null }]);
    expect(showsOptions(useDesign.getState())).toBe(true);
    expect(within(screen.getByRole("region", { name: "Option B, By table" })).getByText("Chosen")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Option A, By time" })).getByText("Kept in history")).toBeTruthy();
    const decided = book.pages.find((p) => p.id === "staff-view")!;
    expect(framesOn(book, decided).map((f) => f.id)).toEqual(["staff-view/by-table"]);
    await press("Choose A Instead");
    expect(book.pages.find((p) => p.id === "staff-view")!.choice!.chosen).toBe("A");
  });

  it("asks for a mix with what to take from each", async () => {
    await show();
    act(() => openPage("staff-view"));
    await press("Take From Each");
    fireEvent.change(screen.getByRole("textbox", { name: /From A/ }), { target: { value: "the next arrival" } });
    fireEvent.change(screen.getByRole("textbox", { name: /From B/ }), { target: { value: "the tables." } });
    await press("Send");
    expect(sent()).toEqual([
      { type: "designMix", page: "staff-view", text: "From A: the next arrival. From B: the tables." },
    ]);
    expect(screen.getByRole("status").textContent).toContain("From A: the next arrival");
    expect(mixText([{ letter: "A", take: "  " }])).toBe("");
  });

  it("keeps what was asked when the factory refuses", async () => {
    await show();
    act(() => openPage("staff-view"));
    host.act.mockRejectedValueOnce(new Error("No"));
    fireEvent.change(screen.getByRole("textbox", { name: "Mix them" }), { target: { value: "B with A on top" } });
    await press("Send");
    expect(screen.getByRole("textbox", { name: "Mix them" })).toHaveProperty("value", "B with A on top");
  });
});

it("says what the book takes when a file is none of it, as a hint", async () => {
  const notify = vi.fn();
  provideNotificationService({ notify });
  await addPaths(["src/OrderService.cs"]);
  expect(notify).toHaveBeenCalledWith(
    expect.objectContaining({ level: "info", title: "The design book takes pages (HTML) and pictures." }),
  );
  expect(sent()).toEqual([]);
});

describe("the history", () => {
  it("names a task as the board does", () => {
    useFactory.setState({ factory: orders() });
    const line = (text: string) => ({ text, atMs: 1 });
    render(<HistoryView book={{ ...book, left: [], history: [line("It goes into #52"), line("Drawn for #5")] }} />);
    expect(screen.getAllByRole("listitem").map((l) => l.textContent!.match(/ORD-\d+|#\d+/g))).toEqual([
      ["ORD-733"],
      ["#5"],
    ]);
  });

  it("begins with what was built, and leads to the screen it became", () => {
    useDesign.setState({ book, view: "history" });
    render(<HistoryView book={book} />);
    const [first] = screen.getAllByRole("listitem");
    expect(first).toHaveTextContent(/^Book without an account · Built since/);
    fireEvent.click(within(first!).getByRole("button", { name: "Booking form" }));
    expect(useDesign.getState()).toMatchObject({ view: "canvas", page: "booking", selection: ["booking/form"] });
  });
});

it("finds the version a comment was about", () => {
  const checkout = book.entries.find((e) => e.id === "checkout")!;
  expect(versionBefore(checkout, checkout.versions[0]!.atMs + 1)?.digest).toBe("checkout-5");
  expect(versionBefore(checkout)?.digest).toBe("checkout-6");
});

const token = (kind: "type" | "spacing", name: string, value: string): DesignBook["entries"][number] => ({
  ...book.entries[0]!,
  id: name,
  kind,
  name,
  value,
  path: "src/styles/tokens.css",
  captured: true,
  versions: [],
});
const TYPE: readonly [string, string][] = [
  ["fs-small", "11px"],
  ["font-weight-strong", "600"],
  ["font-mono", "Menlo, monospace"],
  ["lh-text", "1.4"],
  ["fs-large", "1.5rem"],
  ["font-ui", "'Inter Variable', sans-serif"],
  ["heading", "600 19px/24px Inter"],
];
/** The sample's book with the tokens of a style sheet in place of its own. */
const withTokens = (): DesignBook => ({
  ...book,
  foundationsRead: true,
  entries: [
    ...book.entries.filter((e) => e.kind !== "type" && e.kind !== "spacing"),
    ...TYPE.map(([name, value]) => token("type", name, value)),
    token("spacing", "radius-card", "8px"),
    token("spacing", "space-2", "8px"),
    token("spacing", "space-1", "4px"),
  ],
  tokenLines: { "fs-large": 17 },
});

describe("the project's own tokens", () => {
  it("tells what a type entry is by its value and its name", () => {
    const of = (name: string, value: string) => typeOf(token("type", name, value));
    expect(of("heading", "600 15px/20px Inter")).toEqual({ part: "style", px: 15, weight: 600, line: "20px" });
    expect(of("text", "12px Inter")).toEqual({ part: "style", px: 12, weight: 400, line: undefined });
    expect(of("fontSizeBody", "1rem")).toEqual({ part: "size", px: 16 });
    expect(of("text-page", "clamp(20px, 4vw, 28px)")).toEqual({ part: "size", px: 28 });
    expect(of("font-weight", "bold")).toEqual({ part: "weight", weight: 700 });
    expect(of("lineHeightText", "18px")).toEqual({ part: "lineHeight", line: "18px" });
    expect(of("font-ui", "Inter, sans-serif")).toEqual({ part: "family" });
  });

  it("puts them in groups, each in its order", () => {
    const { entries, tokenLines } = withTokens();
    const names = (groups: { title: string; entries: { name: string }[] }[]) =>
      groups.map((g) => [g.title, ...g.entries.map((e) => e.name)]);
    const of = (kind: string) => entries.filter((e) => e.kind === kind);
    expect(names(typeGroups(of("type"), tokenLines))).toEqual([
      ["Families", "font-mono", "font-ui"],
      ["Sizes", "fs-large", "fs-small"],
      ["Weights", "font-weight-strong"],
      ["Line heights", "lh-text"],
      ["Styles", "heading"],
    ]);
    expect(names(spacingGroups(of("spacing")))).toEqual([
      ["Spacing", "space-1", "space-2"],
      ["Corners", "radius-card"],
    ]);
  });

  it("sets its words in the family of its text", () => {
    expect(textFamilyOf(withTokens())).toBe("'Inter Variable', sans-serif");
    expect(specimensOf(book, "Orders")).toContain("Checkout");
    expect(specimensOf({ ...book, frames: [] }, "Orders")).toEqual(["Orders"]);
  });

  it("shows typography with the place of each, and a detail that leads there", async () => {
    book = withTokens();
    useDesign.setState({ view: "book", kind: "type" });
    await show();
    const sizes = screen.getByRole("region", { name: "Sizes" });
    const large = within(sizes).getByRole("button", { name: /^fs-large/ });
    expect(large).toHaveTextContent("1.5rem");
    expect(within(sizes).getByRole("button", { name: "Open src/styles/tokens.css at line 17" })).toHaveTextContent(
      "tokens.css:17",
    );
    fireEvent.click(large);
    expect(large).toHaveAttribute("aria-pressed", "true");
    const detail = screen.getByRole("complementary", { name: "fs-large" });
    expect(within(detail).getByText("src/styles/tokens.css:17")).toBeTruthy();
    expect(within(detail).queryByText("Earlier Drawings")).toBeNull();
  });

  it("reads them on a press, also without a factory, and says why it could not", async () => {
    useFactory.setState({ factory: null });
    const full = withTokens();
    book = { ...book, entries: book.entries.filter((e) => e.kind !== "type") };
    useDesign.setState({ view: "book", kind: "type" });
    host.foundations.mockReset().mockRejectedValueOnce(new Error("No space left"));
    await show();
    expect(screen.getByText("Not read from the project yet.")).toBeTruthy();
    expect(host.foundations).not.toHaveBeenCalled();
    await press("Read From the Project");
    expect(screen.getByText("No space left")).toBeTruthy();
    host.foundations.mockImplementationOnce(async () => void (book = full));
    await press("Read From the Project");
    expect(screen.getByRole("region", { name: "Families" })).toBeTruthy();
  });

  it("says how many the project has over those shown, and nothing when these are all", async () => {
    book = { ...withTokens(), foundationsLeft: [{ kind: "type", left: 30, withheld: 2 }] };
    useDesign.setState({ view: "book", kind: "type" });
    await show();
    expect(screen.getByText("7 of 37, the ones the code uses most.")).toBeTruthy();
    expect(screen.getByText("2 left out by the privacy scan.")).toBeTruthy();
    act(() => useDesign.setState({ kind: "spacing" }));
    expect(screen.getByRole("region", { name: "Corners" })).toBeTruthy();
    expect(screen.queryByText(/the ones the code uses most/)).toBeNull();
  });

  it("says that a project has none once it was read", async () => {
    book = { ...book, foundationsRead: true, entries: book.entries.filter((e) => e.kind !== "spacing") };
    useDesign.setState({ view: "book", kind: "spacing" });
    await show();
    expect(screen.getByText("This project has no spacing tokens.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Read From the Project" })).toBeNull();
  });
});
