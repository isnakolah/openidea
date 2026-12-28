import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  DesignBook,
  DesignBuiltFrame,
  DesignFrame,
  DesignPage,
  FactoryAction,
  FactoryReceipt,
  FactorySnapshot,
  TaskDetail,
} from "@/platform/ipc";
import { provideNotificationService } from "@/workbench/contributions";
import { applyDesign } from "../sample/design";
import { shopDesign, shopFactory, shopTasks, shopTexts, type ShopStage } from "../sample/designShop";
import { proof } from "../sample/task-parts";
import { useFactory } from "../store";
import { forgetDrawings } from "./drawings";
import { loadBook, useDesign } from "./state";
import {
  arranged,
  builtPicture,
  chosenFrames,
  showWorkPage,
  shownOf,
  stageFit,
  stepNow,
  useWorkDesign,
  waits,
  workPages,
} from "./work";
import { WorkDesign } from "./WorkDesign";

const host = vi.hoisted(() => ({
  act: vi.fn(),
  design: vi.fn(),
  drawing: vi.fn(),
  designDifference: vi.fn(),
  snapshot: vi.fn(),
  proof: vi.fn(),
  task: vi.fn(),
}));
const board = vi.hoisted(() => ({ registerWorkView: vi.fn(), askLeadAbout: vi.fn() }));
const run = vi.hoisted(() => vi.fn(async (_id: string, _arg?: unknown) => true));
vi.mock("../client", () => ({ factoryClient: () => host }));
vi.mock("../board/workViews", () => ({ openWorkView: vi.fn(), registerWorkView: board.registerWorkView }));
vi.mock("../board/leadAsk", () => ({ askLeadAbout: board.askLeadAbout }));
vi.mock("@/platform/actions", async (load) => ({ ...(await load<object>()), executeAction: run }));

let book: DesignBook;
let factory: FactorySnapshot;
let tasks: Record<number, TaskDetail>;
const notify = vi.fn();
const freshDesign = useDesign.getInitialState();
const sent = () => host.act.mock.calls.map(([a]) => a as FactoryAction);
const page = () => book.pages.find((p) => p.title === "Shop closed message")!;
const drawn = () => book.frames.find((f) => f.page === page().id && f.option === "A")!;
const changePage = (over: Partial<DesignPage>) =>
  (book = { ...book, pages: book.pages.map((p) => (p.id === page().id ? { ...p, ...over } : p)) });
const changeFrame = (over: Partial<DesignFrame>) =>
  (book = { ...book, frames: book.frames.map((f) => (f.id === drawn().id ? { ...f, ...over } : f)) });

/** The chosen frame in two states: the first copied from the built screen, the other new. */
const twoStates = () => {
  const [first] = drawn().states;
  changeFrame({
    states: [
      { ...first!, title: "Usual", from: "menu/closed/usual", movedOn: false },
      { ...first!, id: "long", title: "Long text", from: null, movedOn: false },
    ],
  });
};
const asked = () => host.drawing.mock.calls.map(([of]) => of as unknown);

const stage = (at: ShopStage) => {
  book = shopDesign(at);
  tasks = shopTasks(at);
  factory = shopFactory(at);
  const details = new Map(Object.entries(tasks).map(([id, t]) => [Number(id), t]));
  useFactory.setState({ factory, drafts: {}, details });
};

beforeEach(() => {
  vi.clearAllMocks();
  useDesign.setState({ ...freshDesign, views: {} }, true);
  showWorkPage(null);
  forgetDrawings();
  provideNotificationService({ notify });
  host.snapshot.mockImplementation(async () => factory);
  host.design.mockImplementation(async () => ({ stamp: `${factory.revision}`, book }));
  host.drawing.mockImplementation(async () => ({ document: "<!doctype html><p>Drawn</p>", problem: null }));
  host.designDifference.mockImplementation(async () => ({
    from: "menu/closed/usual",
    movedOn: false,
    differences: [{ kind: "text", at: ".banner", was: "Open", now: "Closed until ten" }],
    css: "",
    tokens: [],
    sources: [],
  }));
  host.task.mockImplementation(async (id: number) => tasks[id]);
  host.proof.mockImplementation(async (d: string) => ({
    mime: "text/plain",
    text: shopTexts[d] ?? null,
    base64: null,
    path: d,
  }));
  host.act.mockImplementation(async (action: FactoryAction): Promise<FactoryReceipt> => {
    let made: string | null = null;
    if (action.type === "sendPins")
      factory = {
        ...factory,
        cards: factory.cards.map((c) => (c.id === action.task ? { ...c, state: "building" } : c)),
      };
    else ({ book, made } = applyDesign(book, action));
    factory = { ...factory, revision: factory.revision + 1 };
    return { revision: factory.revision, task: null, message: null, made, next: null, repeated: false };
  });
  // jsdom lays nothing out: the stage needs a size to fit designs into.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
});
afterEach(() => vi.restoreAllMocks());

const show = async (at: ShopStage, change?: () => void) => {
  stage(at);
  change?.();
  render(<WorkDesign />);
  await act(loadBook);
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => act(async () => fireEvent.click(button(name)));
const type = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
const switchTo = async (state: string) => {
  await press(`State shown, ${drawn().title}`);
  await act(async () => fireEvent.click(screen.getByRole("option", { name: state })));
};
const send = (name: string) =>
  act(async () => fireEvent.keyDown(screen.getByRole("textbox", { name }), { key: "Enter" }));

describe("the list", () => {
  it("says where each design stands, the waiting one first", async () => {
    await show("options");
    const rows = within(screen.getByRole("navigation", { name: "Designs" })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Shop closed message2 options, waits for youORD-733",
      "Photo menu3 screens, builtORD-741",
      "Table plan2 screens, built#43",
      "Deposit at bookingBeing drawn#50",
    ]);
  });

  it("explains what a design is for when there is none", async () => {
    stage("options");
    book = { ...book, pages: [], frames: [] };
    render(<WorkDesign />);
    await act(loadBook);
    expect(screen.getByText("No design yet")).toBeInTheDocument();
    await press("Open the Design Book");
    expect(run).toHaveBeenCalledWith("factory.design.open");
    // Nothing is there to be seen.
    expect(screen.queryByRole("button", { name: "See what is coming next" })).toBeNull();
  });

  it("leads to what is coming next when none of it is a task or a choice yet", async () => {
    await show("options", () => {
      book = { ...book, pages: book.pages.map((p) => ({ ...p, task: null, choice: null })) };
    });
    expect(screen.getByText("No design yet")).toBeInTheDocument();
    await press("See what is coming next");
    expect(run).toHaveBeenLastCalledWith("factory.design.showNext");
  });

  it("has the design that another copy of the project builds, without a number", async () => {
    await show("chosen", () => changePage({ task: { number: null, title: "Say it is closed" }, standing: "task" }));
    const row = within(screen.getByRole("navigation", { name: "Designs" })).getAllByRole("listitem")[0]!;
    expect(row).toHaveTextContent(/^Shop closed messageA task of another copy$/);
    await press("Brief");
    expect(
      within(screen.getByRole("group", { name: "Brief" })).getByText("A task of another copy"),
    ).toBeInTheDocument();
    expect(host.task).not.toHaveBeenCalled();
  });

  it("leads to the canvas of the design that is shown", async () => {
    await show("options");
    await press("Open the Canvas");
    expect(run).toHaveBeenCalledWith("factory.design.open", { page: page().id });
  });
});

describe("two options", () => {
  it("stand beside each other at one scale, with the Designer's pick marked", async () => {
    await show("options");
    const [a, b] = ["Option A, A banner over the menu", "Option B, A page of its own"].map((name) =>
      screen.getByRole("region", { name }),
    );
    expect(within(a!).getByRole("button")).toHaveAccessibleDescription("Recommended");
    expect(within(b!).getByRole("button")).not.toHaveAccessibleDescription();
    await waitFor(() => {
      for (const el of [a!, b!]) expect(el.querySelector("iframe")).toHaveAttribute("sandbox", "");
    });
    // A Tab stop there would show nothing.
    for (const el of [a!, b!]) expect(el.querySelector("iframe")!.tabIndex).toBe(-1);
    await press("Zoom Out");
    for (const el of [a!, b!])
      expect(el.querySelector<HTMLElement>('[style*="scale("]')!.style.transform).toBe("scale(0.75)");
  });

  it("switch the states of a drawing under it", async () => {
    await show("options", twoStates);
    const a = screen.getByRole("region", { name: /^Option A/ });
    expect(within(a).getByRole("button", { name: `State shown, ${drawn().title}` })).toBeInTheDocument();
    const b = screen.getByRole("region", { name: /^Option B/ });
    expect(within(b).queryByRole("button", { name: /^State shown/ })).toBeNull();
    await switchTo("Long text");
    await press("Choose A");
    // The next step goes on with it.
    expect(button("Chosen")).toHaveAttribute("aria-current", "step");
    expect(button(`State shown, ${drawn().title}`)).toHaveTextContent("Long text");
  });

  it("are chosen with what to change, and the keyboard goes on from the next step", async () => {
    await show("options");
    await press("Add a Note");
    type("What to change", " Keep the button. ");
    await press("Choose A");
    expect(sent()).toEqual([{ type: "designChoose", page: page().id, option: "A", note: "Keep the button." }]);
    expect(button("Chosen")).toHaveAttribute("aria-current", "step");
    expect(button("Chosen")).toHaveFocus();
    expect(screen.getByText("Keep the button.")).toBeInTheDocument();
    expect(useFactory.getState().drafts[`design:change:${page().id}`]).toBe("");
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Option A is chosen.", body: "The Builder has it." }),
    );
  });

  it("keep what was written when the factory refuses", async () => {
    await show("options");
    host.act.mockRejectedValueOnce(new Error("No"));
    await press("Add a Note");
    type("What to change", "Bigger");
    await press("Choose B");
    expect(screen.getByRole("textbox", { name: "What to change" })).toHaveValue("Bigger");
    expect(button("Options")).toHaveAttribute("aria-current", "step");
  });

  it("give the keyboard back when no note is written after all", async () => {
    await show("options");
    expect(screen.queryByRole("textbox", { name: "What to change" })).toBeNull();
    await press("Add a Note");
    const field = screen.getByRole("textbox", { name: "What to change" });
    await waitFor(() => expect(field).toHaveFocus());
    fireEvent.keyDown(field, { key: "Escape" });
    expect(button("Add a Note")).toHaveFocus();
    expect(screen.queryByRole("textbox", { name: "What to change" })).toBeNull();
  });

  it("have to be answered before a later step is shown", async () => {
    await show("options");
    await press("Built");
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Choose A or B first." }));
    expect(button("Options")).toHaveAttribute("aria-current", "step");
    await press("Brief");
    expect(screen.getByText("The menu stays readable.")).toBeInTheDocument();
    expect(screen.getByText("From ORD-733")).toBeInTheDocument();
  });

  it("have a brief that says the goal without the names of the members", async () => {
    await show("options");
    act(() =>
      useFactory.setState((s) => ({
        details: new Map(s.details).set(52, { ...s.details.get(52)!, goal: "Tester-1 found #52 open." }),
      })),
    );
    await press("Brief");
    expect(screen.getByText("The team found ORD-733 open.")).toBeInTheDocument();
  });

  it("name the ticket once when the task's card is not on the board", async () => {
    await show("options");
    const cards = factory.cards.filter((c) => c.id !== 52);
    act(() => useFactory.setState({ factory: { ...factory, cards } }));
    await press("Brief");
    expect(screen.getByText("From ORD-733")).toBeInTheDocument();
  });
});

describe("the chosen one", () => {
  const notes = () => within(screen.getByRole("list", { name: "Notes on the design" })).getAllByRole("listitem");
  const inNote = (at: number, name: string) => within(notes()[at]!).getByRole("button", { name });
  const pressIn = (at: number, name: string) => act(async () => fireEvent.click(inNote(at, name)));

  it("shows who wrote each note, and leaves the other option to its step", async () => {
    await show("chosen");
    expect(notes().map((n) => n.querySelector("b")!.textContent)).toEqual(["Designer", "You"]);
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
    await press("Note 2");
    expect(inNote(1, "Reply")).toBeInTheDocument();
    await press("Options");
    await press("Choose B Instead");
    expect(page().choice!.chosen).toBe("B");
  });

  it("marks a note with its pin, from either of them", async () => {
    await show("chosen");
    fireEvent.mouseEnter(notes()[1]!);
    expect(button("Note 2").className).toMatch(/pinOn/);
    expect(button("Note 1").className).not.toMatch(/pinOn/);
    fireEvent.mouseLeave(notes()[1]!);
    expect(button("Note 2").className).not.toMatch(/pinOn/);
    act(() => button("Note 1").focus());
    expect(notes()[0]).toHaveAttribute("data-marked");
    act(() => inNote(1, "Answer note 2").focus());
    expect(notes()[0]).not.toHaveAttribute("data-marked");
    expect(button("Note 2").className).toMatch(/pinOn/);
  });

  it("keeps the keyboard on a note that was answered or settled", async () => {
    await show("chosen");
    await press("Answer note 1");
    await pressIn(0, "Reply");
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Reply to comment 1" }), { key: "Escape" });
    expect(inNote(0, "Reply")).toHaveFocus();
    await pressIn(0, "Reply");
    type("Reply to comment 1", "Good");
    await send("Reply to comment 1");
    expect(sent().at(-1)).toEqual({ type: "designReply", comment: "n1", text: "Good" });
    expect(inNote(0, "Reply")).toHaveFocus();
    await pressIn(0, "Resolve");
    expect(within(notes()[0]!).getByText("Resolved")).toBeInTheDocument();
    expect(inNote(0, "Answer note 1")).toHaveFocus();
  });

  it("asks whether a change looks right without opening its note", async () => {
    stage("chosen");
    book = { ...book, comments: book.comments.map((c) => (c.id === "n1" ? { ...c, state: "changed" } : c)) };
    render(<WorkDesign />);
    await act(loadBook);
    await pressIn(0, "Looks Right");
    expect(sent()).toEqual([{ type: "designResolve", comment: "n1" }]);
    expect(inNote(0, "Answer note 1")).toHaveFocus();
  });

  it("takes a note from the keyboard, in the middle, and gives the focus back", async () => {
    await show("chosen");
    await press("Add a Note");
    expect(button("Place the note here")).toHaveFocus();
    await press("Place the note here");
    type("Your note", "Say it in Italian too");
    await send("Your note");
    expect(sent()).toEqual([
      {
        type: "designComment",
        page: page().id,
        frame: drawn().id,
        frameState: null,
        x: 0.5,
        y: 0.5,
        text: "Say it in Italian too",
      },
    ]);
    expect(button("Add a Note")).toHaveFocus();
    expect(button("Note 3")).toHaveAttribute("aria-pressed", "true");
  });

  it("puts a note on the state that is shown when there are several", async () => {
    await show("chosen", twoStates);
    await switchTo("Long text");
    await press("Add a Note");
    await press("Place the note here");
    type("Your note", "Too long");
    await send("Your note");
    expect(sent()).toMatchObject([{ type: "designComment", frame: drawn().id, frameState: "long" }]);
  });

  it("puts nothing down when placing is given up", async () => {
    await show("chosen");
    await press("Add a Note");
    fireEvent.keyDown(button("Place the note here"), { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Place the note here" })).toBeNull();
    expect(button("Add a Note")).toHaveFocus();
    expect(sent()).toEqual([]);
  });

  it("shows a note on the state it was put on, and that state when the note is opened", async () => {
    await show("chosen", () => {
      twoStates();
      const comments = book.comments.map((c) => (c.id === "n2" ? { ...c, frameState: "long" } : c));
      book = { ...book, comments };
    });
    expect(button("Note 1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Note 2" })).toBeNull();
    expect(notes()[1]).toHaveTextContent("Long text");
    await press("Answer note 2");
    expect(button("Note 2")).toHaveAttribute("aria-pressed", "true");
    expect(button(`State shown, ${drawn().title}`)).toHaveTextContent("Long text");
    // The other state was not copied from anything.
    expect(screen.queryByRole("button", { name: "What Changed" })).toBeNull();
  });

  it("stands beside the built screen it was copied from, with what differs", async () => {
    await show("chosen", twoStates);
    expect(host.designDifference).not.toHaveBeenCalled();
    await press("What Changed");
    expect(button("What Changed")).toHaveAttribute("aria-pressed", "true");
    const spot = `${drawn().id}/${drawn().states[0]!.id}`;
    expect(host.designDifference).toHaveBeenCalledWith(spot);
    await waitFor(() => expect(asked()).toContainEqual({ type: "from", spot }));
    await waitFor(() =>
      expect(screen.getByRole("region", { name: "Changed from the built screen" })).toHaveTextContent(
        "Closed until ten",
      ),
    );
    await press("What Changed");
    expect(screen.queryByRole("region", { name: "Changed from the built screen" })).toBeNull();
  });

  it("says when the product changed since it was copied", async () => {
    await show("chosen", () => {
      twoStates();
      changeFrame({ states: drawn().states.map((s) => ({ ...s, movedOn: s.from !== null })) });
    });
    expect(screen.getByText("The product changed since")).toBeInTheDocument();
    await switchTo("Long text");
    expect(screen.queryByText("The product changed since")).toBeNull();
  });

  it("can be made a task while none builds it", async () => {
    await show("chosen");
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    act(() => useDesign.setState({ book: changePage({ task: null, standing: "chosen" }) }));
    expect(button("Approve")).toHaveAttribute("aria-expanded", "false");
    expect(button("Approve")).toHaveAttribute(
      "data-tooltip",
      "The design becomes a task on the Work board, and the factory builds it.",
    );
    await press("Approve");
    // The box has a button of that name too.
    expect(screen.getByRole("button", { name: "Approve", expanded: true })).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("says why at a press on Approve that is off", async () => {
    await show("chosen");
    act(() => useDesign.setState({ book: changePage({ task: null, standing: "chosen" }), approving: true }));
    expect(button("Approve")).toHaveAttribute("aria-disabled", "true");
    await press("Approve");
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: "The design book was not changed",
        body: "Designs are being approved. Wait until that is done.",
      }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks the Lead for a change of it", async () => {
    await show("chosen");
    await press("Ask for a Change");
    expect(board.askLeadAbout).toHaveBeenCalledWith({
      label: "Shop closed message",
      text: "The design of Shop closed message, option A",
      what: "design",
      task: 52,
    });
  });
});

describe("what was built", () => {
  it("stands beside its design at the same size", async () => {
    await show("built");
    expect(screen.getByText("Matches the design")).toBeInTheDocument();
    const shot = await screen.findByRole("img", { name: "Shop closed message, as it was built" });
    expect(shot.getAttribute("src")).toContain("data:image/svg+xml");
    await press("Open in the Browser");
    expect(run).toHaveBeenCalledWith("factory.browser.open", { task: 52 });
    // The Tester said so already.
    expect(screen.queryByRole("button", { name: "Looks Right" })).toBeNull();
  });

  it("is right when the person says so, whatever the Tester found", async () => {
    await show("differs");
    await act(async () => fireEvent.click(await screen.findByRole("button", { name: "Looks Right" })));
    expect(sent()).toEqual([{ type: "designAccept", page: page().id, candidate: "A" }]);
    expect(screen.getByText("You said it looks right")).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Looks Right" })).toBeNull();
  });

  it("can't be said to look right before there is a picture of it", async () => {
    await show("built");
    await press(/^Photo menu/);
    expect(screen.getByText("There is no picture of it yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Looks Right" })).toBeNull();
    expect(button("Send Back With a Note")).toBeInTheDocument();
  });

  it("goes back with a note on the picture that was looked at", async () => {
    await show("differs");
    expect(screen.getByText("2 things differ")).toBeInTheDocument();
    expect(screen.getByText("The button is narrower than the banner.")).toBeInTheDocument();
    await press("Send Back With a Note");
    type("What is not right", "The button has to be as wide as the banner");
    await send("What is not right");
    expect(sent()).toMatchObject([
      {
        type: "sendPins",
        task: 52,
        pins: [{ text: "The button has to be as wide as the banner", pin: { still: "shop-differs", state: "open" } }],
      },
    ]);
    await waitFor(() => expect(button("Chosen")).toHaveFocus());
    expect(screen.getByText("Sent back, being built again")).toBeInTheDocument();
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ level: "info", body: "The Builder works on ORD-733 again." }),
    );
    await press("Built");
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: "It is not built yet.", body: "ORD-733 is being built now." }),
    );
  });
});

describe("what was captured", () => {
  const text = (now: string) => ({ kind: "text" as const, at: ".banner", was: "Closed", now });
  /** The Tester's copy has both states; only the second differs. */
  const captured = (over: Partial<DesignBuiltFrame> = {}) => {
    twoStates();
    const frame = drawn().id;
    const frames = [
      { frame, state: drawn().states[0]!.id, document: "doc-usual", differences: [], ...over },
      { frame, state: "long", document: "doc-long", differences: [text("Shut")] },
    ];
    changePage({ built: { ...page().built!, frames } });
  };
  const elsewhere = () => screen.queryByRole("list", { name: "Differences elsewhere" });

  it("stands beside its design in the same state, in place of the screenshot", async () => {
    await show("built", captured);
    await waitFor(() => expect(asked()).toContainEqual({ type: "document", digest: "doc-usual" }));
    expect(asked()).not.toContainEqual({ type: "document", digest: "doc-long" });
    expect(host.proof).not.toHaveBeenCalled();
    expect(screen.getByText("Captured from this version.")).toBeInTheDocument();
  });

  it("counts what differs in every state, and leads to the ones that are not shown", async () => {
    await show("built", captured);
    expect(screen.getByText("One thing differs")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Differences in this state" })).toBeNull();
    await act(async () => fireEvent.click(within(elsewhere()!).getByRole("button", { name: /Long text/ })));
    expect(button(`State shown, ${drawn().title}`)).toHaveTextContent("Long text");
    expect(screen.getByText("One thing differs")).toHaveFocus();
    expect(elsewhere()).toBeNull();
    const found = screen.getByRole("group", { name: "Differences in this state" });
    await waitFor(() => expect(found).toHaveTextContent("Shut"));
    await waitFor(() => expect(asked()).toContainEqual({ type: "document", digest: "doc-long" }));
  });

  it("can be said to look right without a screenshot", async () => {
    await show("built", captured);
    await press("Looks Right");
    expect(sent()).toEqual([{ type: "designAccept", page: page().id, candidate: "A" }]);
  });

  it("goes back with the state that was looked at", async () => {
    await show("built", captured);
    await switchTo("Long text");
    await press("Send Back With a Note");
    type("What is not right", "Say closed");
    await send("What is not right");
    const surface = `Shop closed message, ${drawn().title}, Long text`;
    expect(sent()).toMatchObject([{ type: "sendPins", pins: [{ text: "Say closed", pin: { surface, still: null } }] }]);
  });

  it("leaves the proof to the screenshot where a state was not captured", async () => {
    await show("built", () => captured({ document: null }));
    expect(await screen.findByRole("img", { name: "Shop closed message, as it was built" })).toBeInTheDocument();
    expect(screen.queryByText("Captured from this version.")).toBeNull();
  });

  it("keeps the state from one step to the next", async () => {
    await show("built", captured);
    await switchTo("Long text");
    for (const step of ["Chosen", "Options", "Built"]) {
      // oxlint-disable-next-line no-await-in-loop -- one press after the other
      await press(step);
      expect(button(`State shown, ${drawn().title}`)).toHaveTextContent("Long text");
    }
  });
});

describe("how far a design is", () => {
  const cardOf52 = (at: ShopStage) => shopFactory(at).cards.find((c) => c.id === 52)!;

  it("follows the choice and the candidate", () => {
    for (const [at, step] of [
      ["options", "options"],
      ["chosen", "chosen"],
      ["built", "built"],
    ] as const) {
      const shop = shopDesign(at);
      expect(stepNow(shop, shop.pages[0]!, cardOf52(at))).toBe(step);
    }
    // A sent back candidate can no longer be looked at.
    const built = shopDesign("built");
    expect(stepNow(built, built.pages[0]!, { ...cardOf52("built"), state: "building" })).toBe("chosen");
  });

  it("does not wait for the person while a mix is drawn", () => {
    const shop = shopDesign("options");
    const mixed = { ...shop.pages[0]!, choice: { ...shop.pages[0]!.choice!, mix: "A, with the button of B" } };
    expect([waits(shop.pages[0]!), waits(mixed)]).toEqual([true, false]);
    expect(workPages({ ...shop, pages: [...shop.pages.slice(1), shop.pages[0]!] })[0]!.id).toBe(shop.pages[0]!.id);
  });

  it("builds the chosen option and what belongs to none, and nothing of the others", () => {
    const shop = shopDesign("chosen");
    expect(chosenFrames(shop, shop.pages[0]!).map((f) => f.option)).toEqual(["A", null]);
    const waiting = shopDesign("options");
    expect(chosenFrames(waiting, waiting.pages[0]!)).toEqual([]);
  });

  it("shows the picture of this candidate only", () => {
    const at = shopDesign("built").pages[0]!;
    const detail = shopTasks("built")[52]!;
    expect(builtPicture(at, detail, "A")?.digest).toBe("shop-built");
    expect(builtPicture(at, detail, "B")).toBeUndefined();
    const check = { ...detail, checks: [] as TaskDetail["checks"] };
    check.checks.push({
      id: "c",
      text: "It opens",
      state: "passed",
      note: null,
      expected: null,
      candidate: "B",
      proof: [proof("log", "log", "run"), proof("shot", "screenshot", "phone.png")],
      fromComment: false,
    });
    expect(builtPicture(at, check, "B")?.digest).toBe("shot");
  });
});

it("moves a neighbour when a state is larger than its frame", () => {
  const shop = shopDesign("options");
  const base = shop.frames[0]!;
  const usual = { ...base.states[0]!, id: "usual", width: null, height: null };
  const wide = { ...usual, id: "wide", width: 160 };
  const at = (id: string, x: number, y = 0): DesignFrame => ({
    ...base,
    id,
    x,
    y,
    width: 100,
    height: 50,
    states: [usual, wide],
  });
  const frames = [at("a", 20), at("b", 140), at("c", 20, 80)];
  const placed = (states: Record<string, string>) => {
    const { width, frames: all } = arranged(frames.map((f) => shownOf(f, states)));
    return { width, x: all.map((f) => f.x) };
  };
  expect(placed({})).toEqual({ width: 220, x: [0, 120, 0] });
  expect(placed({ a: "wide" })).toEqual({ width: 280, x: [0, 180, 0] });
  // A state that is gone shows the first one.
  expect(placed({ a: "gone" })).toEqual({ width: 220, x: [0, 120, 0] });
});

it("fits designs into the stage, but not so small that they can't be read", () => {
  const phone = { width: 280, height: 500 };
  const wide = { width: 1280, height: 800 };
  const around = { gap: 48, words: 0, below: 0 };
  const noted = { ...around, words: 280 };
  const row = { under: false, stacked: false };
  expect(stageFit({ width: 2000, height: 2000 }, [phone, phone], around)).toEqual({ scale: 1, ...row });
  expect(stageFit({ width: 2000, height: 540 }, [phone], { ...noted, below: 130 })).toEqual({ scale: 0.82, ...row });
  // A short stage is scrolled.
  expect(stageFit({ width: 2000, height: 200 }, [phone, phone], around)).toEqual({ scale: 0.75, ...row });
  // A narrow one has the words under the designs, then the designs under each other.
  expect(stageFit({ width: 400, height: 2000 }, [phone], noted)).toEqual({ scale: 1, under: true, stacked: false });
  expect(stageFit({ width: 400, height: 2000 }, [phone, phone], around)).toMatchObject({ scale: 1, stacked: true });
  // A page for a desktop is read when it is smaller.
  expect(stageFit({ width: 1328, height: 900 }, [wide, wide], around)).toEqual({ scale: 0.5, ...row });
  expect(stageFit({ width: 0, height: 0 }, [phone], noted)).toEqual({ scale: 1, ...row });
});

it("keeps the zoom the person set until another step is shown", async () => {
  await show("chosen");
  await press("Zoom Out");
  expect(useWorkDesign.getState().zoom).toBe(0.75);
  await press("75%");
  expect(useWorkDesign.getState().zoom).toBeNull();
  expect(button("100%")).toBeInTheDocument();
  await press("Zoom Out");
  await press("Options");
  expect(useWorkDesign.getState().zoom).toBeNull();
});
