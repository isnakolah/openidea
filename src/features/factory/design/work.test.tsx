import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DesignBook, FactoryAction, FactoryReceipt, FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { provideNotificationService } from "@/workbench/contributions";
import { applyDesign } from "../sample/design";
import { shopDesign, shopFactory, shopTasks, shopTexts, type ShopStage } from "../sample/designShop";
import { proof } from "../sample/task-parts";
import { useFactory } from "../store";
import { loadBook, useDesign } from "./state";
import { builtPicture, showWorkPage, stageFit, stepNow, useWorkDesign, waits, workPages } from "./work";
import { WorkDesign } from "./WorkDesign";

const host = vi.hoisted(() => ({ act: vi.fn(), design: vi.fn(), snapshot: vi.fn(), proof: vi.fn(), task: vi.fn() }));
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
const page = () => book.pages.find((p) => p.id === "p-closed")!;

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
  provideNotificationService({ notify });
  host.snapshot.mockImplementation(async () => factory);
  host.design.mockImplementation(async () => book);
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

const show = async (at: ShopStage) => {
  stage(at);
  render(<WorkDesign />);
  await act(loadBook);
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => act(async () => fireEvent.click(button(name)));
const type = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
const send = (name: string) =>
  act(async () => fireEvent.keyDown(screen.getByRole("textbox", { name }), { key: "Enter" }));

describe("the list", () => {
  it("says where each design stands, the waiting one first", async () => {
    await show("options");
    const rows = within(screen.getByRole("navigation", { name: "Designs" })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Shop closed message2 options, waits for youCRT-733",
      "Photo menu3 screens, builtCRT-741",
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
  });

  it("leads to the canvas of the design that is shown", async () => {
    await show("options");
    await press("Open the Canvas");
    expect(run).toHaveBeenCalledWith("factory.design.open", { page: "p-closed" });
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
    const frames = [a!, b!].map((el) => el.querySelector("iframe")!);
    expect(frames[0]!.style.transform).toBe(frames[1]!.style.transform);
    for (const f of frames) {
      expect(f.getAttribute("sandbox")).toBe("");
      // A Tab stop there would show nothing.
      expect(f.tabIndex).toBe(-1);
    }
  });

  it("are chosen with what to change, and the keyboard goes on from the next step", async () => {
    await show("options");
    await press("Add a Note");
    type("What to change", " Keep the button. ");
    await press("Choose A");
    expect(sent()).toEqual([{ type: "designChoose", page: "p-closed", option: "A", note: "Keep the button." }]);
    expect(button("Chosen")).toHaveAttribute("aria-current", "step");
    expect(button("Chosen")).toHaveFocus();
    expect(screen.getByText("Keep the button.")).toBeInTheDocument();
    expect(useFactory.getState().drafts["design:change:p-closed"]).toBe("");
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
    expect(screen.getByText("From CRT-733")).toBeInTheDocument();
  });

  it("have a brief that says the goal without the names of the members", async () => {
    await show("options");
    act(() =>
      useFactory.setState((s) => ({
        details: new Map(s.details).set(52, { ...s.details.get(52)!, goal: "Tester-1 found #52 open." }),
      })),
    );
    await press("Brief");
    expect(screen.getByText("The team found CRT-733 open.")).toBeInTheDocument();
  });

  it("name the ticket once when the task's card is not on the board", async () => {
    await show("options");
    const cards = factory.cards.filter((c) => c.id !== 52);
    act(() => useFactory.setState({ factory: { ...factory, cards } }));
    await press("Brief");
    expect(screen.getByText("From CRT-733")).toBeInTheDocument();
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
      { type: "designComment", page: "p-closed", frame: "f-closed-a", x: 0.5, y: 0.5, text: "Say it in Italian too" },
    ]);
    expect(button("Add a Note")).toHaveFocus();
    expect(button("Note 3")).toHaveAttribute("aria-pressed", "true");
  });

  it("puts nothing down when placing is given up", async () => {
    await show("chosen");
    await press("Add a Note");
    fireEvent.keyDown(button("Place the note here"), { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Place the note here" })).toBeNull();
    expect(button("Add a Note")).toHaveFocus();
    expect(sent()).toEqual([]);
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
    expect(sent()).toEqual([{ type: "designAccept", page: "p-closed", candidate: "A" }]);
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
      expect.objectContaining({ level: "info", body: "The Builder works on CRT-733 again." }),
    );
    await press("Built");
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: "It is not built yet.", body: "CRT-733 is being built now." }),
    );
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
    expect(workPages({ ...shop, pages: [...shop.pages.slice(1), shop.pages[0]!] })[0]!.id).toBe("p-closed");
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
