import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executeAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import type { DesignApproval, DesignBook, DesignBuilt, DesignPage, FactorySnapshot } from "@/platform/ipc";
import { provideEditorService, provideNotificationService } from "@/workbench/contributions";
import { state, tableDesign, TIP, tipVersions } from "../sample/design";
import { shopDesign, shopFactory, type ShopStage } from "../sample/designShop";
import { useFactory } from "../store";
import { builtFacts, builtLine } from "./asBuilt";
import { chosenNow, openStep, type DesignStep } from "./canvasApi";
import { useCanvas } from "./canvasStore";
import { canBring, NOW, placeWord, stepped, useEarlier } from "./earlier";
import { startFrameSteps, stepsOfFrame, stepsOfSeveral } from "./frameSteps";
import type { PlacedFrame } from "./place";
import { placementOf } from "./placement";
import { useDesign } from "./state";

const host = vi.hoisted(() => ({
  act: vi.fn(),
  design: vi.fn(),
  designChoose: vi.fn(),
  designDifference: vi.fn(),
  draw: vi.fn(),
  drawing: vi.fn(),
  drawingVersions: vi.fn(),
  snapshot: vi.fn(),
}));
vi.mock("../client", () => ({ factoryClient: () => host }));

const BANNER = "closed/over-menu/usual";
const OWN_PAGE = "closed/own-page/usual";
const notify = vi.fn();
const fresh = useDesign.getInitialState();
let off: () => void;

/** The shop's design, with its page changed. */
const shop = (stage: ShopStage, over: Partial<DesignPage> = {}, more: Partial<DesignBook> = {}): DesignBook => {
  const book = shopDesign(stage);
  return { ...book, ...more, pages: book.pages.map((p) => (p.id === "closed" ? { ...p, ...over } : p)) };
};
const placed = (book: DesignBook, key: string): PlacedFrame => placementOf(book).frameByKey.get(key)!;
const show = (book: DesignBook, factory: FactorySnapshot | null = null) => {
  host.design.mockResolvedValue({ stamp: null, book });
  host.snapshot.mockResolvedValue(factory);
  act(() => {
    useFactory.setState({ factory });
    useDesign.setState({ book });
  });
};
const choose = (...selection: string[]) => act(() => useDesign.setState({ selection }));
const stepsAt = (book: DesignBook, key: string, factory: FactorySnapshot | null = null) => {
  show(book, factory);
  return stepsOfFrame(book, placed(book, key), factory);
};
const names = (...at: Parameters<typeof stepsAt>) => stepsAt(...at).map((s) => s.alone ?? s.label);

const approval = (over: Partial<DesignApproval> = {}): DesignApproval => ({
  id: "approval-52",
  story: 52,
  kept: false,
  by: "You",
  atMs: 1,
  pickedUp: null,
  canTakeBack: true,
  ...over,
});

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  useDesign.setState({ ...fresh, view: "canvas" }, true);
  useFactory.setState({ factory: null, drafts: {} });
  useCanvas.setState({ beside: null, inPlace: null });
  setContext("projectOpen", true);
  provideNotificationService({ notify });
  provideEditorService({ openInput: async () => undefined } as never);
  host.act.mockResolvedValue({ revision: 1, task: null, made: null });
  host.draw.mockResolvedValue({ revision: 1, task: null, made: null });
  host.designChoose.mockResolvedValue(undefined);
  off = startFrameSteps();
});
afterEach(() => {
  off();
  document.body.replaceChildren();
  for (const name of ["factoryDesignCanvas", "factoryDesignInPlace"]) setContext(name, false);
  provideEditorService(undefined);
});

describe("the steps over a frame", () => {
  const drawn = { task: null, standing: "chosen" } as const;

  it("choose an option while the choice is open, with what it costs, also without a factory", async () => {
    const book = shop("options");
    const [step, ...others] = stepsAt(book, OWN_PAGE);
    expect(others).toEqual([]);
    expect(step).toMatchObject({ label: "Choose B", tip: "Clearer, but the menu is one tap away." });
    await act(async () => step!.run(null));
    expect(host.designChoose).toHaveBeenCalledWith("closed", "B", null);
    expect(names(book, BANNER)).toEqual(["Choose A"]);
    expect(names(book, "closed/sketch/usual")).toEqual([]);
  });

  it("approve what was chosen, and choose another one instead until then", () => {
    const book = shop("chosen", drawn);
    expect(names(book, BANNER)).toEqual(["Approve This Design"]);
    expect(names(book, OWN_PAGE)).toEqual(["Choose B Instead"]);
    const approved = shop("chosen", { standing: "task", approval: approval() });
    expect(names(approved, OWN_PAGE)).not.toContain("Choose B Instead");
  });

  it("take an approval back until it is picked up, and open the story", () => {
    expect(names(shop("chosen", { standing: "task", approval: approval() }), BANNER)).toEqual([
      "Take Back the Approval",
      "Open the Story",
    ]);
    const building = { standing: "building", approval: approval({ canTakeBack: false }) } as const;
    expect(names(shop("chosen", building), BANNER)).toEqual(["Open the Story"]);
  });

  it("capture what is built, and lead to what differs", () => {
    const built = { standing: "built", approval: approval({ canTakeBack: false }) } as const;
    expect(names(shop("built", built, { builtBy: "browser" }), BANNER)).toEqual(["Capture"]);
    expect(names(shop("differs", { ...built, differences: 2 }), BANNER)).toEqual([
      "Compare with What Was Built",
      "Open the Story",
    ]);
  });

  it("copy a built screen, and say what changes when a design of it is coming", () => {
    const book = tableDesign();
    const built = placementOf(book).frames.filter((f) => f.role === "built" && f.again === null);
    const next = built.find((f) => f.coming !== null)!;
    const coming = placed(book, next.coming!);
    const from = (spot: string | null): DesignBook => ({
      ...book,
      frames: book.frames.map((f) =>
        f.id === coming.frame ? { ...f, states: f.states.map((s) => ({ ...s, from: spot })) } : f,
      ),
    });
    expect(names(from(next.spot), next.key)).toEqual(["Copy to Coming Next", "What Changed"]);
    const alone = built.find((f) => f.coming === null)!;
    expect(names(book, alone.key)).toEqual(["Copy to Coming Next"]);
  });

  it("are none for an entry, and for a page that can't be read", () => {
    const book = tableDesign();
    const entry = placementOf(book).frames.find((f) => f.role === "entry")!;
    expect(names(book, entry.key)).toEqual([]);
    expect(names(shop("chosen", { ...drawn, problem: "Git left a conflict in this file." }), BANNER)).toEqual([]);
  });

  it("only approve several, each design once, and nothing that is built already", () => {
    const book = shop("chosen", drawn);
    show(book);
    const both = [placed(book, BANNER), placed(book, OWN_PAGE), placed(book, "deposit")];
    expect(stepsOfSeveral(both).map((s) => s.label)).toEqual(["Approve"]);
    expect(stepsOfSeveral([{ ...both[0]!, role: "built", shelf: "built" }])).toEqual([]);
  });

  it("stand in the toolbar as icons with their names, between Comment and More", () => {
    const book = shop("chosen", drawn);
    show(book);
    const Steps = useCanvas.getState().steps!;
    const { rerender } = render(<Steps frames={[placed(book, BANNER)]} />);
    const buttons = () => screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(buttons()).toEqual(["Try It", "Comment", "Approve This Design", "More"]);
    rerender(<Steps frames={[placed(book, BANNER), placed(book, "deposit")]} />);
    expect(buttons()).toEqual(["Approve"]);
  });
});

describe("what was built", () => {
  /** Two states that were captured; the first one differs. */
  const captured = (over: Partial<DesignBuilt> = {}): DesignBook => {
    const book = shop("built");
    const built = book.pages.find((p) => p.id === "closed")!.built!;
    return shop(
      "built",
      {
        built: {
          ...built,
          frames: [
            {
              frame: "closed/over-menu",
              state: "usual",
              document: "built-usual",
              differences: [
                { kind: "picture", at: "", was: null, now: "3.2% of the picture" },
                { kind: "text", at: "h1", was: "Closed", now: "We are closed" },
              ],
            },
            { frame: "closed/over-menu", state: "late", document: "built-late", differences: [] },
          ],
          ...over,
        },
      },
      {
        frames: book.frames.map((f) =>
          f.id === "closed/over-menu" ? { ...f, states: [...f.states, state("late", "Late", "<p>Late</p>")] } : f,
        ),
      },
    );
  };
  const USUAL = `${BANNER}#built`;
  const LATE = "closed/over-menu/late#built";
  const facts = (book: DesignBook, key: string, factory: FactorySnapshot | null = shopFactory("built")) =>
    builtFacts(book, placed(book, key), factory)!;
  const withCard = (over: object): FactorySnapshot => {
    const factory = shopFactory("built");
    return { ...factory, cards: factory.cards.map((c) => (c.id === 52 ? { ...c, ...over } : c)) };
  };

  it("says for each state whether it matches", () => {
    const book = captured();
    expect(facts(book, USUAL)).toMatchObject({
      text: "2 differences",
      said: ["3.2% of the picture differs"],
      elements: [{ kind: "text" }],
      toJudge: true,
    });
    expect(facts(book, LATE)).toMatchObject({ text: "Matches", count: 0 });
    expect(builtFacts(book, placed(book, BANNER), null)).toBeNull();
    expect(builtLine(book.pages.find((p) => p.id === "closed")!)).toMatch(/^\S+, .+/);
  });

  it("says what the Tester named at the first state alone", () => {
    const book = captured({ differences: ["The button is narrower than the banner."] });
    expect(facts(book, USUAL).text).toBe("3 differences");
    expect(facts(book, LATE).text).toBe("Matches");
  });

  it("asks nothing once it looks right, was sent back, or another version is built", () => {
    expect(facts(captured({ accepted: true }), USUAL)).toMatchObject({
      text: "You said it looks right",
      toJudge: false,
    });
    expect(facts(captured(), USUAL, withCard({ state: "building" }))).toMatchObject({
      text: "Sent back, being built again",
      toJudge: false,
      canSendBack: false,
    });
    expect(facts(captured(), USUAL, withCard({ candidate: "B" }))).toMatchObject({
      text: "Not compared yet",
      toJudge: false,
    });
  });

  it("has Looks Right and Send Back With a Note while it can be judged", async () => {
    const book = captured();
    const factory = shopFactory("built");
    const [right] = stepsAt(book, USUAL, factory);
    expect(names(book, USUAL, factory)).toEqual(["Looks Right", "Send Back With a Note"]);
    expect(names(captured({ accepted: true }), USUAL, factory)).toEqual(["Send Back With a Note"]);
    show(book, factory);
    await act(async () => right!.run(null));
    expect(host.act).toHaveBeenCalledWith({ type: "designAccept", page: "closed", candidate: "A" });
  });

  const card = () => useCanvas.getState().beside;

  it("puts what differs beside the chosen state, and nothing beside one that matches", () => {
    show(captured(), shopFactory("built"));
    choose(USUAL);
    expect(card()).toMatchObject({ frame: USUAL, label: "2 differences" });
    choose(LATE);
    expect(card()).toBeNull();
    choose(USUAL);
    const closed = card()!;
    act(() => {
      useCanvas.setState({ beside: null });
      closed.onClose!();
    });
    expect(card()).toBeNull();
    choose(LATE);
    choose(USUAL);
    expect(card()).not.toBeNull();
  });

  it("sends it back with the note that is written there", async () => {
    const book = captured();
    const factory = shopFactory("built");
    const back = stepsAt(book, USUAL, factory).at(-1)!;
    choose(USUAL);
    act(() => back.run(null));
    render(card()!.content);
    const note = await screen.findByRole("textbox", { name: "What is not right" });
    fireEvent.change(note, { target: { value: "Keep the words of the design." } });
    await act(async () => void fireEvent.keyDown(note, { key: "Enter" }));
    expect(host.act).toHaveBeenCalledWith({
      type: "sendPins",
      task: 52,
      pins: [
        {
          text: "Keep the words of the design.",
          pin: expect.objectContaining({ surface: expect.stringContaining("Shop closed message, "), still: null }),
        },
      ],
    });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Sent back with your note." }));
  });
});

describe("What Changed", () => {
  it("goes along with the chosen frame, and ends where nothing changed", async () => {
    const base = tableDesign();
    const tip = base.frames.find((f) => f.id === TIP)!;
    const book = {
      ...base,
      frames: base.frames.map((f) =>
        f.id === TIP ? { ...f, states: f.states.map((s) => ({ ...s, from: "booking/checkout/usual" })) } : f,
      ),
    };
    show(book);
    const key = `${TIP}/${tip.states[0]!.id}`;
    choose(key);
    await act(() => executeAction("factory.design.changes", { key, frame: TIP }));
    expect(useCanvas.getState().beside).toMatchObject({ frame: key, label: "What Changed" });
    choose();
    expect(useCanvas.getState().beside).toBeNull();
  });
});

describe("earlier drawings", () => {
  const KEY = `${TIP}/usual`;
  const shown = () => useEarlier.getState().shown;
  const word = () => placeWord(shown()!);
  const open = async () => {
    show(tableDesign(), shopFactory("built"));
    choose(KEY);
    await act(() => executeAction("factory.design.earlier", { key: KEY, frame: TIP }));
  };
  /** The keyboard is on the canvas, as while a drawing is shown there. */
  const onSheet = () => {
    const sheet = document.createElement("div");
    sheet.dataset.designCanvas = "design";
    sheet.tabIndex = 0;
    document.body.append(sheet);
    sheet.focus();
    setContext("factoryDesignCanvas", true);
    setContext("factoryDesignInPlace", true);
  };
  const press = (id: string) => act(() => executeAction(`factory.design.${id}`));

  beforeEach(() => void host.drawingVersions.mockResolvedValue(tipVersions[KEY]));

  it("begin with the one before this, and ← and → step from the oldest to now", async () => {
    await open();
    onSheet();
    expect(useCanvas.getState().inPlace).toMatchObject({ frame: KEY, label: "Earlier Drawings" });
    expect(word()).toBe("2 of 2");
    await press("earlierDrawing");
    expect(word()).toBe("1 of 2");
    expect(await press("earlierDrawing")).toBe(false);
    await press("laterDrawing");
    await press("laterDrawing");
    expect(word()).toBe("Now");
    expect(await press("laterDrawing")).toBe(false);
  });

  it("leave the arrows alone while the keyboard is in their bar", async () => {
    await open();
    setContext("factoryDesignInPlace", true);
    expect(await press("earlierDrawing")).toBe(false);
  });

  it("end with Escape, which takes them away, and when another frame is chosen", async () => {
    await open();
    act(() => useCanvas.setState({ inPlace: null }));
    expect(shown()).toBeNull();
    await open();
    choose(BANNER);
    expect(useCanvas.getState().inPlace).toBeNull();
    expect(shown()).toBeNull();
  });

  it("bring one back, and are then at now", async () => {
    await open();
    render(useCanvas.getState().inPlace!.steps);
    const back = await screen.findByRole("button", { name: "Bring Back" });
    await act(async () => void fireEvent.click(back));
    expect(host.draw).toHaveBeenCalledWith({ type: "restore", spot: KEY, digest: "checkout-6" });
    expect(useCanvas.getState().inPlace).toBeNull();
  });

  it("say that there are none, or why they can't be read", async () => {
    host.drawingVersions.mockResolvedValue([]);
    await open();
    expect(word()).toBe("Now");
    render(useCanvas.getState().inPlace!.steps);
    expect(await screen.findByRole("button", { name: "Earlier" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Later" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Bring Back" })).toBeNull();
    render(useCanvas.getState().inPlace!.under);
    expect(await screen.findByText(/^No earlier drawings on this computer/)).toBeInTheDocument();
    host.drawingVersions.mockRejectedValue(new Error("The disk is gone"));
    await open();
    expect(shown()).toMatchObject({ versions: [], error: "The disk is gone" });
  });

  it("can only be brought back on a page that can be changed", () => {
    show(tableDesign());
    const at = { isEntry: false, versions: tipVersions[KEY]!, error: null, at: 0, digest: null };
    expect(canBring({ ...at, key: KEY })).toBe(true);
    const built = placementOf(useDesign.getState().book!).frames.find((f) => f.role === "built")!;
    expect(canBring({ ...at, key: built.key })).toBe(false);
    expect(canBring({ ...at, key: KEY, isEntry: true })).toBe(false);
    expect(stepped({ ...at, key: KEY, at: NOW }, -1)).toBe(NOW);
  });
});

describe("a link in an old message", () => {
  const going = () => useDesign.getState().going?.place;

  it.each<[DesignStep, ShopStage, (f: PlacedFrame) => boolean]>([
    ["options", "options", (f) => f.role === "option"],
    ["chosen", "chosen", (f) => f.chosen === true],
    ["built", "built", (f) => f.role === "asBuilt"],
  ])("leads to %s on the canvas", async (step, stage, is) => {
    const book = shop(stage);
    show(book);
    await act(() => openStep("closed", step));
    const place = going();
    expect(place).toMatchObject({ at: "spot" });
    expect(is(placed(book, (place as { spot: string }).spot))).toBe(true);
  });

  it("leads to the design when the step is not there yet, and the brief to its story", async () => {
    show(shop("options"));
    await act(() => openStep("closed", "built"));
    expect(going()).toEqual({ at: "design", design: "closed" });
    const groups = [{ id: "guests", title: "Guests", story: null, parts: [] }];
    show(shop("options", { group: "guests" }, { groups }));
    await act(() => openStep("closed", "brief"));
    expect(going()).toEqual({ at: "band", band: "coming:guests" });
    expect(useDesign.getState().telling).toBe("guests");
  });

  it("leads to the screen a design became", async () => {
    const book = tableDesign();
    const left = book.left.find((l) => l.became.length > 0 && !placementOf(book).designByKey.has(l.page))!;
    show(book);
    await act(() => openStep(left.page, "chosen"));
    expect(going()).toEqual({ at: "spot", spot: left.became[0] });
    expect(chosenNow()).toEqual([]);
  });
});
