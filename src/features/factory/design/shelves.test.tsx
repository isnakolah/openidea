import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executeAction, registerAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { setLocale } from "@/platform/i18n";
import type {
  DesignBook,
  DesignDrawingOf,
  DesignDrawRequest,
  DesignPage,
  DesignStanding,
  FactoryAction,
  FactoryReceipt,
} from "@/platform/ipc";
import {
  provideEditorService,
  provideNotificationService,
  provideToolWindowService,
  useDesignCapture,
  useWebRunConfigs,
} from "@/workbench/contributions";
import { InputDialogsHost } from "@/workbench/inputDialogs";
import { ContextMenuHost } from "@/ui";
import { MessagesHost } from "@/workbench/messages";
import { cancelTask, useTasks } from "@/workbench/tasks";
import {
  applyDesign,
  applyDraw,
  browserDesign,
  captured,
  drawingOf,
  frame,
  page,
  tableDesign,
  TIP,
  tipChanges,
  tipVersions,
  uncapturedDesign,
} from "../sample/design";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { activateDesign } from "./activate";
import { APPROVE_TASK_ID, approveAll, MOST_WITHOUT_PROGRESS } from "./approve";
import { LEAST_LIVE_ZOOM, liveOf, MOST_LIVE, type CanvasNode } from "./Canvas";
import { DesignEditor } from "./DesignEditor";
import { askFor, forgetDrawings } from "./drawings";
import { wordsOf } from "./MakeTask";
import { findPages, groupsOn, screenOf } from "./model";
import { nextSteps, standingOf } from "./standing";
import {
  copyToNext,
  loadBook,
  moveFrames,
  openFrame,
  openPage,
  pageNow,
  placeGroup,
  placePage,
  shelfOf,
  showShelf,
  showState,
  spotNow,
  stepPage,
  toggleSpread,
  useDesign,
  useSideList,
} from "./state";
import { pictureSaid } from "./work";

const host = vi.hoisted(() => ({
  act: vi.fn(),
  design: vi.fn(),
  drawing: vi.fn(),
  drawingVersions: vi.fn(),
  designDifference: vi.fn(),
  draw: vi.fn(),
  capture: vi.fn(),
  snapshot: vi.fn(),
  task: vi.fn(),
}));
vi.mock("../client", () => ({ factoryClient: () => host }));

let book: DesignBook;
const NO_CAPTURE = { job: null, done: 0, of: 0, screen: null, last: null };
const sent = () => host.act.mock.calls.map(([a]) => a as FactoryAction);
const fresh = useDesign.getInitialState();
const receipt = (made: string | null, task: number | null = null): FactoryReceipt => ({
  revision: 1,
  task,
  message: null,
  made,
  next: null,
  repeated: false,
});
const pageOf = (id: string) => book.pages.find((p) => p.id === id)!;
const orderOn = (shelf: "built" | "next") =>
  groupsOn(book, shelf).map((g) => [g.group?.id ?? null, g.pages.map((p) => p.id)]);
const changePage = (id: string, over: Partial<DesignPage>) =>
  (book = { ...book, pages: book.pages.map((p) => (p.id === id ? { ...p, ...over } : p)) });

beforeEach(() => {
  localStorage.clear();
  book = tableDesign();
  forgetDrawings();
  setContext("projectOpen", true);
  setContext("factoryDesignList", false);
  setContext("factoryDesignCanvas", false);
  useDesign.setState({ ...fresh, view: "canvas", views: {} }, true);
  useSideList.setState({ narrow: false });
  useDesignCapture.setState(NO_CAPTURE);
  useWebRunConfigs.setState({ configs: [] });
  host.capture.mockReset().mockResolvedValue(1);
  useFactory.setState({ factory: tableForTwo(), drafts: {} });
  host.snapshot.mockImplementation(async () => useFactory.getState().factory);
  host.design.mockReset().mockImplementation(async () => ({ stamp: null, book }));
  host.drawing.mockReset().mockImplementation(async (of: DesignDrawingOf) => drawingOf(book, of));
  host.drawingVersions.mockImplementation(async (spot: string) => tipVersions[spot] ?? []);
  host.designDifference.mockImplementation(async (spot: string) => tipChanges[spot]);
  host.draw.mockReset().mockImplementation(async (request: DesignDrawRequest) => {
    const done = applyDraw(book, request);
    book = done.book;
    return receipt(done.made);
  });
  host.act.mockReset().mockImplementation(async (action: FactoryAction) => {
    const done = applyDesign(book, action);
    book = done.book;
    return receipt(done.made, action.type === "designMakeTask" ? 47 : null);
  });
  // jsdom lays nothing out: the canvas and the list need a size to draw what is in them.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(800);
});
afterEach(() => vi.restoreAllMocks());

const show = async () => {
  render(
    <>
      <DesignEditor />
      <MessagesHost />
      <ContextMenuHost />
      <InputDialogsHost />
    </>,
  );
  await act(loadBook);
};
const click = (el: HTMLElement) => act(async () => fireEvent.click(el));
const press = (name: string | RegExp) => click(screen.getByRole("button", { name }));
/** A button of the line over the canvas; the rows of the list have the same ones. */
const inHead = (name: string) =>
  within(screen.getAllByRole("heading", { level: 2 })[0]!.closest("header")!).getByRole("button", { name });
const list = () => screen.getByRole("tree", { name: "Pages" });
const rows = () => within(list()).getAllByRole("treeitem");
const names = () => rows().map((r) => r.getAttribute("aria-label"));
const row = (name: RegExp) => within(list()).getByRole("treeitem", { name });

describe("the shelves", () => {
  it("show what is coming next first, and each its own pages", async () => {
    await show();
    expect(names()).toEqual([
      "For guests",
      "Email confirmation, Being built by #47",
      "Where Pay goes, B is chosen",
      "Tip at checkout, Drawn",
      "For staff",
      "Staff view, Waits for your choice",
      "Table plan, Built by #43. Waits for the capture",
    ]);
    await click(screen.getByRole("radio", { name: /^Built/ }));
    expect(names()).toEqual(["For guests", "Website", "Booking", "Other", "Components"]);
    // The canvas goes along, and the shelf is kept for the next time.
    expect(screen.getByRole("region", { name: "Design canvas, page Website" })).toBeInTheDocument();
    useDesign.setState({ ...fresh }, true);
    await act(loadBook);
    expect(shelfOf(useDesign.getState())).toBe("built");
  });

  it("begin with what is built when nothing is coming next", async () => {
    book = { ...book, pages: book.pages.filter((p) => p.shelf === "built") };
    await show();
    expect(shelfOf(useDesign.getState())).toBe("built");
    act(() => showShelf("next"));
    expect(screen.getByText("Nothing is coming next yet")).toBeInTheDocument();
  });

  it("offer nothing on Built that would change it", async () => {
    await show();
    const off = activateDesign();
    act(() => openPage("booking"));
    expect(screen.queryByRole("button", { name: "Add Designs…" })).toBeNull();
    fireEvent.contextMenu(row(/^Booking/));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual([
      "Open",
      "Copy to Coming Next",
      "Copy the Name for an Agent",
    ]);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    const canvas = screen.getByRole("region", { name: "Design canvas, page Booking" });
    act(() => useDesign.setState({ selection: ["booking/checkout"] }));
    await act(async () => fireEvent.keyDown(canvas, { key: "ArrowRight" }));
    await stepPage("booking", -1);
    await placePage("booking", "staff", null);
    expect(sent()).toEqual([]);
    off();
  });

  it("are searched together, by pages and frames", async () => {
    await show();
    fireEvent.keyDown(list(), { key: "b" });
    const field = screen.getByRole("textbox", { name: "Find in Pages" });
    expect(field).toHaveValue("b");
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "booking form" } });
    expect(names()).toEqual([
      "Coming Next",
      "Tip at checkout, Drawn",
      "Booking form",
      "Built",
      "Booking",
      "Booking form",
    ]);
    fireEvent.keyDown(field, { key: "Escape" });
    expect(field).toHaveValue("");
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Find in Pages" })).toBeNull();
    expect(screen.getByRole("region", { name: /^Design canvas/ })).toHaveFocus();
    expect(findPages(book, "nowhere")).toEqual([]);
  });
});

describe("the order of pages", () => {
  it("is told as the group's new order", async () => {
    await act(loadBook);
    await placePage("checkout-tip", "guests", "email");
    expect(sent()).toEqual([
      { type: "designPagesOrder", pages: ["checkout-tip", "email", "pay-place"], group: "guests" },
    ]);
    expect(orderOn("next")[0]).toEqual(["guests", ["checkout-tip", "email", "pay-place"]]);
    // Where it is already nothing is asked.
    await placePage("checkout-tip", "guests", "email");
    expect(sent()).toHaveLength(1);
  });

  it("goes on in the next group past the end of one", async () => {
    await act(loadBook);
    await stepPage("checkout-tip", 1);
    expect(orderOn("next")).toEqual([
      ["guests", ["email", "pay-place"]],
      ["staff", ["checkout-tip", "staff-view", "table-plan"]],
    ]);
    await stepPage("checkout-tip", -1);
    expect(orderOn("next")[0]).toEqual(["guests", ["email", "pay-place", "checkout-tip"]]);
    await placeGroup("staff", "guests", "before");
    expect(orderOn("next").map(([group]) => group)).toEqual(["staff", "guests"]);
  });

  it("asks before a page with drawings goes, and shows the next one", async () => {
    await show();
    const off = activateDesign();
    act(() => openPage("pay-place"));
    let removing!: Promise<boolean>;
    act(() => void (removing = executeAction("factory.design.removePage")));
    expect(await screen.findByText("Remove “Where Pay goes”? Git keeps what was committed.")).toBeInTheDocument();
    expect(sent()).toEqual([]);
    await press("Remove");
    await act(() => removing);
    expect(sent()).toEqual([{ type: "designPageRemove", page: "pay-place" }]);
    expect(pageNow()?.id).toBe("checkout-tip");
    off();
  });

  it("never takes the page shown for a row of the list that is none", async () => {
    await act(loadBook);
    setContext("factoryDesignList", true);
    useDesign.setState({ listed: "guests" });
    expect(pageNow()).toBeUndefined();
    useDesign.setState({ listed: "email" });
    expect(pageNow()?.id).toBe("email");
  });

  it("names a page in its place, and leaves it as it was with Escape", async () => {
    await show();
    act(() => useDesign.setState({ renaming: "checkout-tip" }));
    const field = () => screen.getByRole("textbox", { name: "Name of Tip at checkout" });
    fireEvent.change(field(), { target: { value: "Tips" } });
    await act(async () => fireEvent.keyDown(field(), { key: "Escape" }));
    expect(sent()).toEqual([]);
    act(() => useDesign.setState({ renaming: "checkout-tip" }));
    fireEvent.change(field(), { target: { value: "Tips" } });
    await act(async () => fireEvent.keyDown(field(), { key: "Enter" }));
    expect(pageOf("checkout-tip").title).toBe("Tips");
    expect(sent()).toHaveLength(1);
  });
});

describe("frames", () => {
  it("that are moved together are one change", async () => {
    await act(loadBook);
    await moveFrames({ "email/wide": { x: 400, y: 60 }, "email/narrow": { x: 40, y: 60 } });
    expect(sent()).toEqual([
      {
        type: "designFramesMove",
        moves: [
          { frame: "email/wide", x: 400, y: 60 },
          { frame: "email/narrow", x: 40, y: 60 },
        ],
      },
    ]);
  });

  it("switch their state, which is kept while the page is", async () => {
    await show();
    act(() => openPage("checkout-tip"));
    const declined = () =>
      [...document.querySelectorAll("iframe")].some((f) => f.srcdoc.includes("Your card was declined"));
    await waitFor(() => expect(document.querySelector("iframe")).not.toBeNull());
    expect(declined()).toBe(false);
    await press("State shown, Checkout");
    await click(screen.getByRole("option", { name: "Card declined" }));
    await waitFor(() => expect(declined()).toBe(true));
    expect(spotNow(book.frames.find((f) => f.id === TIP)!)).toBe(`${TIP}/declined`);
    expect(screen.getByRole("img", { name: "The product changed since" })).toBeInTheDocument();
    // A frame with one state has nothing to switch.
    expect(screen.queryByRole("button", { name: "State shown, Booking form" })).toBeNull();
    expect(sent()).toEqual([]);
  });

  it("show all states under them, for looking only", async () => {
    await show();
    act(() => openPage("checkout-tip"));
    act(() => toggleSpread(TIP));
    expect(screen.getByText("Card declined")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Card declined" })).toBeNull();
    const canvas = screen.getByRole("region", { name: "Design canvas, page Tip at checkout" });
    fireEvent.keyDown(canvas, { key: "a", ctrlKey: true });
    expect(useDesign.getState().selection).toEqual([TIP, "checkout-tip/form", "checkout-tip/thanks"]);
    act(() => toggleSpread(TIP));
    expect(screen.queryByText("Card declined")).toBeNull();
  });

  it("say why a drawing is missing, with the file to look at", async () => {
    book = {
      ...book,
      frames: book.frames.map((f) =>
        f.id === TIP ? { ...f, states: [{ ...f.states[0]!, digest: null, problem: "It is too large" }] } : f,
      ),
    };
    await show();
    act(() => openPage("checkout-tip"));
    expect(screen.getByText("It is too large")).toBeInTheDocument();
    expect(screen.getByText("This drawing can't be shown")).toBeInTheDocument();
    expect(screen.getByText("Not drawn yet")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Open File" })).toHaveLength(2);
    expect(host.drawing).not.toHaveBeenCalledWith({ type: "state", spot: `${TIP}/usual` });
  });

  it("are opened by the name of a state", async () => {
    await act(loadBook);
    openFrame(`${TIP}/declined`);
    expect(useDesign.getState()).toMatchObject({
      page: "checkout-tip",
      selection: [TIP],
      states: { [TIP]: "declined" },
    });
  });

  it("stand beside the built screen with what differs", async () => {
    await show();
    act(() => openPage("checkout-tip"));
    expect(screen.queryByRole("button", { name: "What Changed" })).toBeNull();
    act(() => useDesign.setState({ selection: [TIP] }));
    await press("What Changed");
    const over = screen.getByRole("region", { name: "Checkout, Usual, beside the built screen" });
    expect(host.designDifference).toHaveBeenCalledWith(`${TIP}/usual`);
    await waitFor(() => expect(within(over).getByText("To pay now, with the tip")).toBeInTheDocument());
    expect(within(over).getByRole("group", { name: "Styles of this page" })).toHaveTextContent(".tip {");
    await waitFor(() =>
      expect([...over.querySelectorAll("iframe")].map((f) => f.srcdoc.includes(">Tip<"))).toEqual([false, true]),
    );
    fireEvent.keyDown(over, { key: "Escape" });
    expect(useDesign.getState().compare).toBeNull();
  });

  it("bring an earlier drawing back", async () => {
    await show();
    act(() => openPage("checkout-tip"));
    act(() => useDesign.setState({ compare: { of: "state", id: `${TIP}/usual`, digest: null } }));
    const versions = await screen.findByRole("navigation", { name: "Earlier Drawings" });
    await click(within(versions).getAllByRole("button")[1]!);
    await press("Bring Back");
    expect(host.draw).toHaveBeenCalledWith({ type: "restore", spot: `${TIP}/usual`, digest: "checkout-5" });
  });

  it("have a pin only in the state it was put on", async () => {
    const [one] = book.comments;
    book = {
      ...book,
      comments: [{ ...one!, page: "checkout-tip", frame: TIP, frameState: "declined", number: 7 }],
    };
    await show();
    act(() => openPage("checkout-tip"));
    expect(screen.queryByRole("button", { name: "Comment 7, Checkout" })).toBeNull();
    act(() => showState(TIP, "declined"));
    expect(screen.getByRole("button", { name: "Comment 7, Checkout" })).toBeInTheDocument();
  });

  it("are copied from Built with all their states, on one new page", async () => {
    await act(loadBook);
    const built = book.frames.filter((f) => f.page === "booking");
    await copyToNext("Booking", built);
    const [first, second] = host.draw.mock.calls.map(([r]) => r as DesignDrawRequest);
    expect(first).toEqual({ type: "copy", from: "booking/form", allStates: true, page: null, title: "Booking" });
    const made = useDesign.getState().page!;
    expect(second).toEqual({ type: "copy", from: "booking/checkout", allStates: true, page: made, title: null });
    expect(shelfOf(useDesign.getState())).toBe("next");
    expect(book.frames.filter((f) => f.page === made).map(screenOf)).toEqual(["booking/form", "booking/checkout"]);
  });
});

describe("a frame that is removed", () => {
  type Told = {
    level: string;
    title: string;
    body?: string;
    actions?: { label: string; undo?: boolean; run: () => void }[];
  };
  const notify = vi.fn<(told: Told) => void>();
  const last = () => notify.mock.lastCall![0];
  const title = () => book.frames.find((f) => f.id === TIP)!.title;
  const has = () => book.frames.some((f) => f.id === TIP);
  const choose = async (name: string) => {
    fireEvent.contextMenu(screen.getByRole("button", { name: title() }));
    await click(screen.getByRole("menuitem", { name }));
  };
  beforeEach(async () => {
    notify.mockReset();
    provideNotificationService({ notify } as never);
    await show();
    act(() => openPage("checkout-tip"));
  });

  it("goes without a question, and Undo puts it back", async () => {
    const about = { ...book.comments[0]!, id: "narrow", page: "checkout-tip", frame: TIP, frameState: "declined" };
    book = { ...book, comments: [...book.comments, about] };
    await act(loadBook);
    const [name, before] = [title(), book];
    await choose("Remove Frame");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(has()).toBe(false);
    expect(book.comments.some((c) => c.frame === TIP)).toBe(false);
    expect(last()).toMatchObject({ level: "info", title: `Removed “${name}”.` });
    expect(last().actions).toEqual([expect.objectContaining({ label: "Undo", undo: true })]);
    await act(async () => last().actions![0]!.run());
    await waitFor(() => expect(has()).toBe(true));
    expect(sent().at(-1)).toEqual({ type: "designPutBack", page: "checkout-tip", frame: TIP });
    // In its old place, with its comments.
    expect([book.frames, book.comments, book.entries]).toEqual([before.frames, before.comments, before.entries]);
    expect(useDesign.getState().selection).toEqual([TIP]);
  });

  const undone = async (body: string) => {
    const undo = last().actions![0]!;
    notify.mockClear();
    const open = useDesign.getState().selection;
    await act(async () => undo.run());
    await waitFor(() => expect(notify).toHaveBeenCalledOnce());
    expect(last()).toMatchObject({ level: "error", body });
    expect(last().actions).toBeUndefined();
    expect(useDesign.getState().selection).toEqual(open);
  };

  it("says why when its drawing was too large to be kept, and nothing else happens", async () => {
    book = {
      ...book,
      frames: book.frames.map((f) =>
        f.id === TIP ? { ...f, states: f.states.map((s) => ({ ...s, digest: null, bytes: 640 * 1024 })) } : f,
      ),
    };
    await act(loadBook);
    const name = title();
    await choose("Remove Frame");
    await undone(`A drawing of ${name} is not kept any more, so it can't be put back.`);
    expect(has()).toBe(false);
  });

  it("does not come back over another one, or without its row", async () => {
    const name = title();
    const { x, y } = book.frames.find((f) => f.id === TIP)!;
    await choose("Remove Frame");
    const [frames, pages] = [book.frames, book.pages];
    book = { ...book, frames: frames.map((f) => (f.id === "checkout-tip/form" ? { ...f, x, y } : f)) };
    const undo = last();
    await undone(`Booking form stands where ${name} was. Move it first.`);
    book = { ...book, frames, pages: pages.map((p) => (p.id === "checkout-tip" ? { ...p, rows: [] } : p)) };
    notify(undo);
    await undone(`The row ${name} was in is gone. Nothing was put back.`);
    expect(has()).toBe(false);
  });

  it("offers no Undo when nothing was removed", async () => {
    host.act.mockRejectedValueOnce(new Error("#47 builds this design"));
    await choose("Remove Frame");
    expect(has()).toBe(true);
    expect(notify).toHaveBeenCalledOnce();
    expect(last().level).toBe("error");
  });

  it("is asked about when it is only one of its states", async () => {
    const { length } = book.frames.find((f) => f.id === TIP)!.states;
    await choose("Remove State");
    expect(sent()).toEqual([]);
    await click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }));
    expect(book.frames.find((f) => f.id === TIP)!.states).toHaveLength(length - 1);
  });
});

describe("what is drawn at once", () => {
  const nodes = Array.from({ length: 60 }, (_, i): CanvasNode => ({
    id: `n${i}`,
    title: `${i}`,
    x: i * 100,
    y: 0,
    width: 90,
    height: 90,
    heavy: true,
    content: null,
  }));
  const size = { width: 1000, height: 600 };

  it("is at most 24 documents, the nearest to the middle", () => {
    const live = liveOf(nodes, { x: 0, y: 0, zoom: 1 }, size);
    expect(live.size).toBe(MOST_LIVE);
    expect(live.has("n5")).toBe(true);
    expect(live.has("n40")).toBe(false);
    expect(MOST_LIVE).toBe(24);
  });

  it("is none of them when all are too small to read", () => {
    expect(liveOf(nodes, { x: 0, y: 0, zoom: LEAST_LIVE_ZOOM - 0.01 }, size).size).toBe(0);
    expect(liveOf(nodes, { x: 0, y: 0, zoom: LEAST_LIVE_ZOOM }, size).size).toBe(MOST_LIVE);
  });

  it("leaves a sheet with the title in place of the others", async () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      frame(`s${i}`, "many", `Screen ${i}`, [(i % 10) * 60, Math.floor(i / 10) * 60, 50, 50], `<p>${i}</p>`),
    );
    book = { ...book, pages: [page("many", "Many")], frames: many, comments: [], present: [] };
    await show();
    await waitFor(() => expect(document.querySelectorAll("iframe")).toHaveLength(MOST_LIVE));
    expect(document.querySelectorAll("[data-sheet]")).toHaveLength(40 - MOST_LIVE);
  });

  it("is read four at a time, the nearest first, and not at all once it is gone", async () => {
    const answers: (() => void)[] = [];
    host.drawing.mockImplementation(
      () => new Promise((done) => answers.push(() => done({ document: "<p></p>", problem: null }))),
    );
    const got: number[] = [];
    const drop = [9, 3, 7, 1, 5, 8].map((far) =>
      askFor(
        { type: "document", digest: `x${far}` },
        `x${far}`,
        () => far,
        () => void got.push(far),
      ),
    );
    await act(async () => undefined);
    const askedFor = () => host.drawing.mock.calls.map(([of]) => (of as { digest: string }).digest);
    expect(askedFor()).toEqual(["x1", "x3", "x5", "x7"]);
    // 8 is next, but its frame has left the screen.
    drop[5]!();
    await act(async () => answers[0]!());
    expect(askedFor()).toEqual(["x1", "x3", "x5", "x7", "x9"]);
    expect(got).toEqual([1]);
  });
});

describe("where a page stands", () => {
  const at = (standing: DesignStanding, over: Partial<DesignPage> = {}): DesignPage => ({
    ...page("p", "Page"),
    standing,
    ...over,
  });
  const task = { number: 47, title: "Page" };
  const { choice } = tableDesign().pages.find((p) => p.id === "staff-view")!;
  const decided = { ...choice!, state: "chosen" as const, chosen: "B" };
  const steps = (p: DesignPage) => nextSteps(book, p).map((s) => s.label);

  it.each<[DesignPage, string, string[]]>([
    [at("drawn"), "Drawn", ["Approve"]],
    [at("offered", { choice }), "Waits for your choice", ["Choose", "Approve"]],
    [at("chosen", { choice: decided }), "B is chosen", ["Approve"]],
    [at("task", { task }), "Approved: #47", ["Open the Task", "Approve"]],
    [at("task", { task: { ...task, number: null } }), "A task of another copy", ["Approve"]],
    [at("building", { task }), "Being built by #47", ["Open the Task", "Approve"]],
    [at("built", { task }), "Built by #47. Waits for the capture", ["Copy the Capture Command"]],
  ])("says it and offers the next step: %#", (p, text, labels) => {
    expect(standingOf(p).text).toBe(text);
    expect(steps(p)).toEqual(labels);
  });

  it("says why a design with an open choice is no task yet", async () => {
    await show();
    act(() => openPage("staff-view"));
    const button = inHead("Approve");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAttribute(
      "aria-description",
      "Choose an option first. A design with an open choice can't be built.",
    );
    await click(button);
    expect(screen.queryByRole("dialog", { name: "Approve" })).toBeNull();
  });

  it("offers the capture the project has, and nothing for a page that can't be read", async () => {
    book = { ...book, capture: null };
    expect(steps(at("built", { task }))).toEqual([]);
    book = { ...book, builtBy: "pictures" };
    expect(steps(at("built", { task }))).toEqual([]);
    book = browserDesign();
    const [step] = nextSteps(book, pageOf("table-plan"));
    expect(step?.label).toBe("Capture");
    await act(async () => step!.run(null));
    expect(host.capture).toHaveBeenCalledWith({ screens: ["table-plan/tonight"], find: false });
    expect(steps(at("drawn", { problem: "Broken" }))).toEqual([]);
  });
});

describe("a task from a design", () => {
  it("says what it will be, is made with a size, and is opened", async () => {
    const opened = vi.fn();
    const off = registerAction({ id: "factory.task.open", title: "Open", run: ({ arg }) => opened(arg) });
    await show();
    act(() => openPage("pay-place"));
    await click(inHead("Approve"));
    const box = screen.getByRole("dialog", { name: "Approve" });
    expect(box).toHaveTextContent("Build the design “Where Pay goes”.");
    expect(box).toHaveTextContent("Design of Where Pay goes: B, Pay under the summary");
    expect(box).toHaveTextContent("Checkout: Usual. It is booking/checkout");
    await act(async () =>
      fireEvent.keyDown(within(box).getByRole("button", { name: "Approve" }), { key: "Enter", metaKey: true }),
    );
    expect(sent()).toEqual([{ type: "designMakeTask", page: "pay-place", size: "medium", again: false }]);
    expect(opened).toHaveBeenCalledWith({ task: 47 });
    expect(screen.queryByRole("dialog", { name: "Approve" })).toBeNull();
    off();
  });

  it("asks when another copy of the project has one", async () => {
    changePage("pay-place", { task: { number: null, title: "Pay" }, standing: "task" });
    await show();
    act(() => openPage("pay-place"));
    await click(inHead("Approve"));
    await click(within(screen.getByRole("dialog", { name: "Approve" })).getByRole("button", { name: "Approve" }));
    expect(sent()).toEqual([]);
    const question = await screen.findByText("Another copy of this project has a task for this design.");
    await click(
      within(question.closest<HTMLElement>("[role=dialog], [role=alertdialog]")!).getByRole("button", {
        name: "Approve",
      }),
    );
    await waitFor(() => expect(sent()).toMatchObject([{ type: "designMakeTask", again: true }]));
  });

  it("is large from the fourth frame on, and says which screens are new", () => {
    const words = wordsOf(book, pageOf("email"));
    expect(words.size).toBe("large");
    expect(words.includes).toContain("Wide, 600: Usual. It is email/wide, a new screen");
    expect(words.includes).toContain("Asked on the design: Make the date bigger. It is what people look for.");
  });

  it("is checked with the capture unless the Tester's pictures fill Built", () => {
    const checks = (over: Partial<DesignBook>) => wordsOf({ ...book, ...over }, pageOf("pay-place")).checks;
    const captures = "The capture shows booking/checkout as built";
    expect(checks({})).toContain(captures);
    expect(checks({ builtBy: "browser", capture: null })).toContain(captures);
    expect(checks({ builtBy: "pictures", capture: null })).toEqual([
      "“Checkout” looks like its design in each state: Usual",
    ]);
  });
});

describe("approving", () => {
  const TIPS = {
    en: ["Approve", "The design becomes a task on the Work board, and the factory builds it."],
    zh: ["批准", "设计会成为工作看板上的任务，由工厂构建。"],
  } as const;
  const notify = vi.fn();
  const told = () => notify.mock.lastCall![0] as { title: string; body?: string };
  const made = () => sent().map((a) => (a.type === "designMakeTask" ? a.page : a.type));
  /** Every drawing is there, and nobody builds these yet. */
  const drawAll = () => {
    book = {
      ...book,
      frames: book.frames.map((f) => ({ ...f, states: f.states.map((s) => ({ ...s, digest: s.digest ?? "x" })) })),
    };
    changePage("email", { task: null, standing: "drawn" });
  };
  const question = () =>
    screen.getByText(/^Approve \d+ designs\?/).closest<HTMLElement>("[role=dialog], [role=alertdialog]")!;
  const answer = (name: string) => click(within(question()).getByRole("button", { name }));
  beforeEach(() => {
    notify.mockReset();
    provideNotificationService({ notify });
  });
  afterEach(() => setLocale("en"));

  it.each(["en", "zh"] as const)("is a check with a name and what it does: %s", async (locale) => {
    await setLocale(locale);
    render(<DesignEditor />);
    await act(loadBook);
    act(() => openPage("pay-place"));
    const [name, tip] = TIPS[locale];
    const button = inHead(name);
    expect(button).toHaveAttribute("data-tooltip", `${name}\n${tip}`);
    expect(button).toHaveAttribute("aria-description", tip);
    expect(button).not.toHaveAttribute("aria-disabled");
  });

  it("is not on Built", async () => {
    await show();
    act(() => openPage("booking"));
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    fireEvent.contextMenu(row(/^Booking/));
    expect(screen.queryByRole("menuitem", { name: /^Approve/ })).toBeNull();
  });

  it.each([
    ["staff-view", "Choose an option first. A design with an open choice can't be built."],
    ["checkout-tip", "Thank you has no drawing yet."],
    ["email", "#47 builds this design already."],
  ])("says why %s can't be approved, in the head and in the menu", async (id, why) => {
    await show();
    act(() => openPage(id));
    const button = inHead("Approve");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAttribute("data-tooltip", `Approve\n${why}`);
    await click(button);
    expect(screen.queryByRole("dialog", { name: "Approve" })).toBeNull();
    fireEvent.contextMenu(row(new RegExp(`^${pageOf(id).title}`)));
    const item = screen.getByRole("menuitem", { name: "Approve" });
    expect(item).toHaveAttribute("aria-disabled", "true");
    expect(item).toHaveAttribute("aria-description", why);
  });

  it("asks once for the selected pages, sends them in the order of the list, and names those left out", async () => {
    drawAll();
    await show();
    list().focus();
    fireEvent.keyDown(list(), { key: "a", ctrlKey: true });
    fireEvent.contextMenu(row(/^Where Pay goes/));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Approve"]);
    await click(screen.getByRole("menuitem", { name: "Approve" }));
    expect(question()).toHaveTextContent("Approve 3 designs? Each becomes a task on the Work board.");
    expect(sent()).toEqual([]);
    await answer("Approve");
    await waitFor(() => expect(notify).toHaveBeenCalledOnce());
    expect(made()).toEqual(["email", "pay-place", "checkout-tip"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(told().title).toBe("3 designs were approved");
    expect(told().body?.split("\n")).toEqual([
      "2 were not:",
      "Staff view: Choose an option first. A design with an open choice can't be built.",
      "Table plan: Built by #43. Waits for the capture",
    ]);
    await waitFor(() => expect(list()).toHaveFocus());
  });

  it("approves a group, and says why the factory refused one", async () => {
    drawAll();
    await show();
    fireEvent.contextMenu(row(/^For guests/));
    await click(screen.getByRole("menuitem", { name: "Approve All in Group" }));
    host.act.mockRejectedValueOnce(new Error("The factory is stopped"));
    await answer("Approve");
    await waitFor(() => expect(notify).toHaveBeenCalledOnce());
    expect(made()).toEqual(["email", "pay-place", "checkout-tip"]);
    expect(told()).toMatchObject({
      title: "2 designs were approved",
      body: "1 was not:\nEmail confirmation: The factory is stopped",
    });
  });

  it("adds nothing when the question is cancelled, and the list has the keyboard again", async () => {
    drawAll();
    await show();
    fireEvent.contextMenu(row(/^For guests/));
    await click(screen.getByRole("menuitem", { name: "Approve All in Group" }));
    await answer("Cancel");
    expect(sent()).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
    await waitFor(() => expect(list()).toHaveFocus());
  });

  it("asks nothing for the only one of a group that can be, and leaves out what is approved already", async () => {
    await show();
    fireEvent.contextMenu(row(/^For guests/));
    await click(screen.getByRole("menuitem", { name: "Approve All in Group" }));
    await waitFor(() => expect(notify).toHaveBeenCalledOnce());
    expect(made()).toEqual(["pay-place"]);
    expect(told()).toMatchObject({
      title: "1 design was approved",
      body: "1 was not:\nTip at checkout: Thank you has no drawing yet.",
    });
  });

  it("offers no group of which nothing can be approved", async () => {
    await show();
    fireEvent.contextMenu(row(/^For staff/));
    expect(screen.getByRole("menuitem", { name: "Approve All in Group" })).toHaveAttribute(
      "aria-description",
      "No design of this group can be approved yet.",
    );
  });

  it("says in the list's menu that a factory is missing", async () => {
    await show();
    act(() => useFactory.setState({ factory: null }));
    fireEvent.contextMenu(row(/^For staff/));
    expect(screen.getByRole("menuitem", { name: "Approve All in Group" })).toHaveAttribute(
      "aria-description",
      "Start the factory first. Until then the design book can only be read.",
    );
  });

  it("is reached from the list with the keyboard, which goes back there", async () => {
    await show();
    act(() => openPage("pay-place"));
    list().focus();
    fireEvent.contextMenu(row(/^Where Pay goes/));
    await click(screen.getByRole("menuitem", { name: "Approve" }));
    await act(async () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    expect(screen.queryByRole("dialog", { name: "Approve" })).toBeNull();
    await waitFor(() => expect(list()).toHaveFocus());
    expect(sent()).toEqual([]);
  });

  describe("many at once", () => {
    const progress = () => useTasks.getState().tasks.find((t) => t.id === APPROVE_TASK_ID)?.title;
    let finish: () => void;
    const next = () => act(async () => finish());
    /** Asks for `count` designs and one without a drawing; each call waits for `next`. */
    const start = async (count: number) => {
      const drawn = book.frames.flatMap((f) => f.states).find((s) => s.digest !== null)!;
      const ids = Array.from({ length: count }, (_, i) => `many-${i + 1}`);
      book = {
        ...book,
        pages: [
          ...book.pages,
          ...[...ids, "bare"].map((id, place) => page(id, `Design ${id}`, { place, standing: "drawn" })),
        ],
        frames: [
          ...book.frames,
          ...ids.map((id) => frame("one", id, "One", [0, 0, 100, 100], null, { states: [drawn] })),
        ],
      };
      const real = host.act.getMockImplementation()!;
      host.act.mockImplementation(async (action: FactoryAction) => {
        await new Promise<void>((resolve) => (finish = resolve));
        return real(action);
      });
      await show();
      await act(async () => void approveAll([...ids, "bare"], false));
      await answer("Approve");
      return ids;
    };
    beforeEach(() => useTasks.setState({ tasks: [] }));

    it("shows no progress for a handful", async () => {
      const ids = await start(MOST_WITHOUT_PROGRESS);
      for (const id of ids) {
        expect(made().at(-1)).toBe(id);
        expect(progress()).toBeUndefined();
        // oxlint-disable-next-line no-await-in-loop
        await next();
      }
      await waitFor(() => expect(told().title).toBe("5 designs were approved"));
    });

    it("counts in the status bar above that, until the last one", async () => {
      const ids = await start(MOST_WITHOUT_PROGRESS + 1);
      for (const i of ids.keys()) {
        expect(progress()).toBe(`Approving designs: ${i + 1} of 6`);
        // oxlint-disable-next-line no-await-in-loop
        await next();
      }
      await waitFor(() => expect(told().title).toBe("6 designs were approved"));
      expect(made()).toEqual(ids);
      expect(progress()).toBeUndefined();
    });

    it("stops after the call under way when it is cancelled, and says what was not sent", async () => {
      const ids = await start(8);
      await next();
      act(() => cancelTask(APPROVE_TASK_ID));
      expect(notify).not.toHaveBeenCalled();
      await next();
      await waitFor(() => expect(notify).toHaveBeenCalledOnce());
      expect(made()).toEqual(ids.slice(0, 2));
      expect(told()).toMatchObject({
        title: "2 designs were approved",
        body: [
          "6 were not sent, because you cancelled.",
          "1 was not:",
          "Design bare: Design bare has no drawing yet.",
        ].join("\n"),
      });
      expect(progress()).toBeUndefined();
      expect(pageOf(ids[1]!).standing).toBe("task");
      expect(pageOf(ids[2]!).standing).toBe("drawn");
    });

    it("refuses another approval meanwhile, and says why", async () => {
      const why = "Designs are being approved. Wait until that is done.";
      const ids = await start(2);
      act(() => openPage("pay-place"));
      expect(inHead("Approve")).toHaveAttribute("aria-disabled", "true");
      expect(inHead("Approve")).toHaveAttribute("data-tooltip", `Approve\n${why}`);
      fireEvent.contextMenu(row(/^For guests/));
      const item = screen.getByRole("menuitem", { name: "Approve All in Group" });
      expect(item).toHaveAttribute("aria-disabled", "true");
      expect(item).toHaveAttribute("aria-description", why);
      await act(() => approveAll(["pay-place"], false));
      expect(made()).toEqual(ids.slice(0, 1));
      await next();
      await next();
      await waitFor(() => expect(notify).toHaveBeenCalledOnce());
      expect(made()).toEqual(ids);
      expect(inHead("Approve")).not.toHaveAttribute("aria-disabled");
    });
  });

  it("selects with a modifier and opens nothing", async () => {
    await show();
    act(() => openPage("email"));
    const other = row(/^Tip at checkout/);
    fireEvent.mouseDown(other, { shiftKey: true });
    fireEvent.click(other, { shiftKey: true });
    expect(pageNow()?.id).toBe("email");
    await waitFor(() => expect(useDesign.getState().picked).toEqual(["email", "pay-place", "checkout-tip"]));
  });
});

describe("a page in trouble", () => {
  it("is kept twice until one is settled", async () => {
    const mine = { ...pageOf("checkout-tip"), id: "tip-mine", title: "Tip (from the app)", copyOf: "checkout-tip" };
    book = { ...book, pages: [...book.pages, mine] };
    await show();
    act(() => openPage("checkout-tip"));
    expect(screen.getByText("This page was changed here and on disk. Both are kept.")).toBeInTheDocument();
    await press("Tip (from the app)");
    expect(useDesign.getState().page).toBe("tip-mine");
    await press("Keep Both");
    expect(sent()).toMatchObject([{ type: "designPageChange", page: "tip-mine", change: { copySettled: true } }]);
    expect(screen.queryByText("This page was changed here and on disk. Both are kept.")).toBeNull();
  });

  it("says that it can't be read, and nothing on it can be changed", async () => {
    changePage("checkout-tip", { problem: "Git left a conflict in this file." });
    await show();
    act(() => openPage("checkout-tip"));
    expect(screen.getByText("This page can't be read. Nothing on it was changed.")).toBeInTheDocument();
    expect(screen.getByText("Git left a conflict in this file.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open File" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    await stepPage("checkout-tip", -1);
    expect(sent()).toEqual([]);
  });
});

describe("how Built is filled", () => {
  const LINE = "a ticket whose prefix is not among the book's samples";
  const showBuilt = async () => {
    await show();
    act(() => showShelf("built"));
  };
  const bar = () => within(screen.getByRole("toolbar", { name: "Design book" }));
  const ends = (over: Parameters<typeof captured>[0]) =>
    act(async () => useDesignCapture.setState({ ...NO_CAPTURE, last: captured(over) }));

  it("is asked for in the bar by the way the project has, and only on Built", async () => {
    book = browserDesign();
    await show();
    expect(bar().queryByRole("button", { name: "Capture" })).toBeNull();
    act(() => showShelf("built"));
    await click(bar().getByRole("button", { name: "Capture" }));
    expect(host.capture).toHaveBeenLastCalledWith({ screens: [], find: false });
    await click(bar().getByRole("button", { name: "Find Screens" }));
    expect(host.capture).toHaveBeenLastCalledWith({ screens: [], find: true });
  });

  it.each([
    [null, true],
    ["dark" as const, false],
  ])("says whose theme the first capture takes, until it is settled: %s", async (scheme, says) => {
    book = browserDesign({ opening: { run: null, scheme, clock: null, fresh: false } });
    await showBuilt();
    act(() => useDesign.setState({ filling: true }));
    const box = within(screen.getByRole("dialog", { name: "How Built Is Filled" }));
    expect(box.queryByText("Follows the IDE’s theme until the first capture.") !== null).toBe(says);
  });

  it("has no button where the pictures come from the Tester", async () => {
    book = tableDesign({ builtBy: "pictures", capture: null });
    await showBuilt();
    expect(bar().getByText("Pictures come from the Tester")).toBeInTheDocument();
    for (const name of ["Capture", "Find Screens", "Copy the Capture Command"])
      expect(bar().queryByRole("button", { name })).toBeNull();
  });

  it("copies the command where the project has one", async () => {
    const off = activateDesign();
    await showBuilt();
    expect(bar().getByRole("button", { name: "Copy the Capture Command" })).toBeInTheDocument();
    expect(bar().queryByRole("button", { name: "Capture" })).toBeNull();
    off();
  });

  it("can't capture before a screen is listed, and says why", async () => {
    book = browserDesign({ screens: [] });
    await showBuilt();
    const button = bar().getByRole("button", { name: "Capture" });
    expect(button).toHaveAttribute("aria-description", "No screen is listed yet. Find Screens looks for them.");
    await click(button);
    expect(host.capture).not.toHaveBeenCalled();
  });

  it("says that no window can capture, and keeps the keyboard on the button", async () => {
    book = browserDesign();
    host.capture.mockRejectedValue(new Error("The capture needs this project open in OpenIDEA on a Mac."));
    await showBuilt();
    const button = bar().getByRole("button", { name: "Capture" });
    button.focus();
    await click(button);
    expect(screen.getByText("The capture needs this project open in OpenIDEA on a Mac.")).toBeInTheDocument();
    expect(button).toHaveFocus();
    await press("Close");
    expect(screen.queryByText("The capture needs this project open in OpenIDEA on a Mac.")).toBeNull();
    expect(button).toHaveFocus();
  });

  it("shows how far it is, asks for no second one, and reads the book when it ends", async () => {
    book = browserDesign();
    await showBuilt();
    const button = bar().getByRole("button", { name: "Capture" });
    button.focus();
    act(() => useDesignCapture.setState({ job: 4, done: 1, of: 4, screen: "booking/form" }));
    expect(screen.getByRole("progressbar", { name: "Capture" })).toHaveAttribute("aria-valuenow", "25");
    expect(screen.getByText("1 of 4")).toBeInTheDocument();
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveFocus();
    await click(button);
    expect(host.capture).not.toHaveBeenCalled();
    host.design.mockClear();
    await ends({ new: ["site/menu/usual"], same: 5 });
    expect(host.design).toHaveBeenCalled();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByText("1 new, 5 the same")).toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it("names the screens that failed, and leads to Run when the product did not start", async () => {
    const run = vi.fn();
    provideToolWindowService({ show: run } as never);
    book = browserDesign();
    await showBuilt();
    await ends({ failed: [{ screen: "site/hours", why: "It answered 500" }] });
    expect(screen.getByText("1 screen could not be captured. Its old drawings stay.")).toBeInTheDocument();
    expect(screen.getByText("It answered 500").closest("li")).toHaveTextContent("Opening hours");
    expect(screen.queryByRole("button", { name: "Open Run" })).toBeNull();
    await ends({ failed: [{ screen: "", why: "The product did not start.\nPort 4173 is in use" }] });
    expect(screen.getByRole("group", { name: "Output" })).toHaveTextContent("Port 4173 is in use");
    await press("Open Run");
    expect(run).toHaveBeenCalledWith("run", true);
  });

  it.each([
    ["The product does not run here, and this capture may not start it. Start it first.", "Open Run"],
    ["web ended before it served a page.", "Open Run"],
    ["web served no page within 5 minutes.", "Open Run"],
    ["No run configuration serves a page.", "Edit Configurations…"],
    ["No run configuration is called web.", "Edit Configurations…"],
    ["The product shows no page at /.", null],
    ["The capture took longer than 10 minutes, so it was stopped. The old drawings stay.", null],
  ])("leads only where it helps: %s", async (why, way) => {
    const [run, edit] = [vi.fn(), vi.fn()];
    provideToolWindowService({ show: run } as never);
    const off = registerAction({ id: "run.editConfigs", title: "Edit Configurations…", run: edit });
    book = browserDesign();
    await showBuilt();
    await ends({ failed: [{ screen: "", why }] });
    const line = within(screen.getByRole("region", { name: "Not captured" }));
    expect(line.getByText(why)).toBeInTheDocument();
    expect(line.queryAllByRole("button").map((b) => b.textContent)).toEqual(way ? [way] : []);
    if (way) await click(line.getByRole("button", { name: way }));
    expect(run).toHaveBeenCalledTimes(way === "Open Run" ? 1 : 0);
    expect(edit).toHaveBeenCalledTimes(way === "Edit Configurations…" ? 1 : 0);
    off();
  });

  it("lists what looks private by place and kind, and goes on to the next one when it is accepted", async () => {
    book = browserDesign();
    await showBuilt();
    await ends({
      refused: [
        { spot: "booking/form/usual", line: 12, kind: "a word of the private list" },
        { spot: "booking/checkout/declined", line: 31, kind: LINE },
      ],
    });
    const left = within(screen.getByRole("region", { name: "Left out" }));
    expect(left.getByRole("status")).toHaveTextContent("2 screens were left out: they show what looks private");
    expect(left.getAllByRole("listitem").map((l) => l.textContent)).toEqual([
      "Booking formLine 12a word of the private list",
      `Checkout, Card declinedLine 31${LINE}`,
    ]);
    await click(left.getAllByRole("button", { name: "Accept as Sample" })[0]!);
    expect(sent()).toEqual([{ type: "designSampleAdd", spot: "booking/form/usual", line: 12 }]);
    expect(left.getByRole("status")).toHaveTextContent("1 screen was left out: it shows what looks private");
    expect(left.getByRole("button", { name: "Accept as Sample" })).toHaveFocus();
    await click(left.getByRole("button", { name: "Accept as Sample" }));
    expect(left.getByRole("status")).toHaveTextContent("The next capture takes these screens in.");
    expect(bar().getByRole("button", { name: "Capture" })).toHaveFocus();
  });

  it("keeps a line that the factory did not accept", async () => {
    book = browserDesign();
    await showBuilt();
    await ends({ refused: [{ spot: "booking/form/usual", line: 12, kind: LINE }] });
    host.act.mockRejectedValueOnce(new Error("No"));
    await press("Accept as Sample");
    expect(screen.getByRole("button", { name: "Accept as Sample" })).toBeInTheDocument();
  });

  it("is changed in the bar's menu; a command has to be written", async () => {
    provideEditorService({ openInput: async () => undefined } as never);
    const off = activateDesign();
    book = browserDesign();
    await showBuilt();
    await click(bar().getByRole("button", { name: "More" }));
    await click(screen.getByRole("menuitem", { name: "How Built Is Filled…" }));
    const box = within(screen.getByRole("dialog", { name: "How Built Is Filled" }));
    expect(box.getByRole("radio", { name: "The browser" })).toBeChecked();
    expect(box.queryByRole("textbox")).toBeNull();
    await click(box.getByRole("radio", { name: "A command" }));
    expect(box.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(box.getByRole("textbox", { name: "Capture command" }), {
      target: { value: " pnpm design:capture --only {frames} " },
    });
    await click(box.getByRole("button", { name: "Save" }));
    expect(sent()).toEqual([
      { type: "designBuiltBySet", by: "command", capture: "pnpm design:capture --only {frames}" },
    ]);
    expect(screen.queryByRole("dialog", { name: "How Built Is Filled" })).toBeNull();
    expect(bar().getByRole("button", { name: "Copy the Capture Command" })).toBeInTheDocument();
    off();
  });

  it("captures one screen from its frame, when the browser draws it", async () => {
    const off = activateDesign();
    book = browserDesign();
    await showBuilt();
    const menuOf = (name: string) => fireEvent.contextMenu(screen.getByRole("button", { name }));
    act(() => openPage("booking"));
    menuOf("Checkout");
    await click(screen.getByRole("menuitem", { name: "Capture This Screen" }));
    expect(host.capture).toHaveBeenCalledWith({ screens: ["booking/checkout"], find: false });
    act(() => openPage("parts"));
    menuOf("Footer");
    expect(screen.queryByRole("menuitem", { name: "Capture This Screen" })).toBeNull();
    off();
  });

  it("begins with finding screens, or with a run configuration where nothing serves a page", async () => {
    const edit = vi.fn();
    const off = registerAction({ id: "run.editConfigs", title: "Edit", run: edit });
    book = uncapturedDesign();
    await showBuilt();
    expect(screen.getByText("No run configuration serves a page")).toBeInTheDocument();
    await press("Edit Configurations…");
    expect(edit).toHaveBeenCalled();
    act(() =>
      useWebRunConfigs.setState({
        configs: [{ id: "web", name: "Shop", url: "http://localhost:4173/", running: false }],
      }),
    );
    const empty = screen.getByText("Nothing is captured yet").parentElement!;
    await click(within(empty).getByRole("button", { name: "Find Screens" }));
    expect(host.capture).toHaveBeenLastCalledWith({ screens: [], find: true });
    await click(within(empty).getByRole("button", { name: "Capture" }));
    expect(host.capture).toHaveBeenLastCalledWith({ screens: [], find: false });
    off();
  });
});

it("says of two pictures how much differs, or that they have another size", () => {
  const picture = (now: string) => pictureSaid({ kind: "picture", at: "", was: null, now });
  expect(picture("3.2% of the picture")).toBe("3.2% of the picture differs");
  expect(picture("another size, 1280×720 → 1920×1080")).toBe("Another size: 1280×720 → 1920×1080");
  expect(picture("something else")).toBe("something else");
});
