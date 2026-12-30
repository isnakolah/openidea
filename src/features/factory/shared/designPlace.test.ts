import { describe, expect, it } from "vitest";
import { tx } from "@/platform/i18n";
import type { AgentEntry, DesignBook } from "@/platform/ipc";
import type { Placement } from "../design/place";
import { tableDesign } from "../sample/design";
import { choiceOf, designInRecord, designOfTurn, fadedOf, notesOf, placeOfStep, shownOf, startOf } from "./designPlace";

type ToolEntry = Extract<AgentEntry, { type: "tool" }>;

const step = (tool: string, output: string, over: Partial<ToolEntry> = {}): ToolEntry => ({
  type: "tool",
  id: `${tool}-${output.length}`,
  title: `factory: ${tool}`,
  kind: "other",
  status: "completed",
  locations: [],
  output,
  diffs: [],
  attribution: { mcpTool: tool },
  ...over,
});
const asks: AgentEntry = { type: "user", text: "Draw the tip.", attachments: [] };
const says = (text: string): AgentEntry => ({ type: "agent", text });
const drew = step(
  "design_draw",
  'New page checkout-tip, "Tip at checkout".\nDrew checkout-tip/checkout/usual, 300×344.\n',
);

describe("the design in the factory's record", () => {
  const design = { spot: "pay-place/checkout-b/usual", shelf: "next" as const };
  const wrote = (atMs: number, over: object = {}) => ({ author: "Designer-1", atMs, ...over });
  const turn = { member: "Designer-1", fromMs: 100, toMs: 200 };

  it("is that of the message the member wrote in the turn", () => {
    expect(designInRecord([wrote(110), wrote(150, { design })], turn)).toBe(design);
  });

  it("is none when it wrote and only read, and unknown when it wrote nothing in it", () => {
    expect(designInRecord([wrote(150), wrote(50, { design })], turn)).toBeNull();
    const others = [wrote(50, { design }), wrote(250, { design }), wrote(150, { author: "Lead", design })];
    expect(designInRecord(others, turn)).toBeUndefined();
  });
});

describe("the place in a step of a session", () => {
  it("is what was drawn or changed", () => {
    expect(placeOfStep(drew)).toBe("checkout-tip/checkout/usual");
    const saved = "Saved. 2 changes to checkout-tip/checkout, state No tip.\n";
    expect(placeOfStep(step("design_draw", saved))).toBe("checkout-tip/checkout");
    expect(placeOfStep(step("design_draw", saved, { attribution: null }))).toBe("checkout-tip/checkout");
  });

  it("is none for reading, for a failure, and where none is told", () => {
    expect(placeOfStep(step("design_read", "Drew checkout-tip/checkout/usual, 300×344."))).toBeNull();
    expect(placeOfStep({ ...drew, status: "failed" })).toBeNull();
    expect(placeOfStep(step("design_offer", "Done."))).toBeNull();
  });
});

describe("the design of a session's last turn", () => {
  it("is the last one it came to, also when it read afterwards", () => {
    const next = step("design_draw", "Drew checkout-tip/thanks/usual, 300×255.\n");
    const read = step("design_read", "checkout-tip/checkout");
    expect(designOfTurn([asks, drew, next, read, says("Both are drawn.")])).toBe("checkout-tip/thanks/usual");
  });

  it("is none for a turn that only read, that wrote no message, or that came before", () => {
    expect(designOfTurn([asks, step("design_read", "checkout-tip"), says("It has two states.")])).toBeNull();
    expect(designOfTurn([asks, drew])).toBeNull();
    expect(designOfTurn([asks, drew, says("Drawn."), asks, says("You are welcome.")])).toBeNull();
  });

  it("goes on through what was sent into the running turn", () => {
    const steered: AgentEntry = { type: "user", text: "Wider.", attachments: [], steered: true };
    expect(designOfTurn([asks, drew, steered, says("Drawn.")])).toBe("checkout-tip/checkout/usual");
  });
});

describe("what a window shows", () => {
  const book = tableDesign();
  const without = (left: DesignBook["left"]): DesignBook => ({
    ...book,
    pages: book.pages.filter((p) => p.id !== "checkout-tip"),
    left,
  });

  it("is all states of a frame, and all options of a choice", () => {
    expect(shownOf(book, "checkout-tip/checkout/usual")).toEqual({
      start: { at: "spot", spot: "checkout-tip/checkout" },
      design: "checkout-tip",
      title: "Tip at checkout",
      since: null,
      gone: false,
    });
    expect(shownOf(book, "pay-place/checkout-b/usual").start).toEqual({ at: "design", design: "pay-place" });
  });

  it("is the built screen a design became, with the name it had", () => {
    const left = without([
      {
        page: "checkout-tip",
        title: "Tip at checkout",
        why: "built",
        became: ["booking/checkout"],
        task: null,
        on: "2026-12-22",
      },
    ]);
    expect(shownOf(left, "checkout-tip/checkout/usual")).toMatchObject({
      start: { at: "spot", spot: "booking/checkout" },
      design: "booking",
      since: "Tip at checkout",
      gone: false,
    });
  });

  it("is gone only when nothing came of it, and never before the book is read", () => {
    const left = without([
      { page: "checkout-tip", title: "Tip at checkout", why: "dropped", became: [], task: null, on: "2026-12-22" },
    ]);
    expect(shownOf(left, "checkout-tip/checkout/usual")).toMatchObject({ gone: true, title: "Tip at checkout" });
    expect(shownOf(without([]), "checkout-tip")).toMatchObject({ gone: true, since: null });
    expect(shownOf(undefined, "checkout-tip")).toMatchObject({ gone: false, title: null });
  });
});

describe("where a window over several designs starts", () => {
  const at = (design: string, gone = false) => ({
    start: { at: "design" as const, design },
    design,
    title: design,
    since: null,
    gone,
  });
  const placed = (...lines: string[][]) =>
    ({
      designByKey: new Map(lines.flat().map((key) => [key, { key, band: "coming:pay" }])),
      bandByKey: new Map([["coming:pay", { key: "coming:pay", lines: [0, lines.length] }]]),
      lines: lines.map((designs) => ({ designs })),
    }) as unknown as Placement;

  it("is the band when they are all of it, in one line", () => {
    expect(startOf([at("a"), at("b")], placed(["a", "b"]))).toEqual({ at: "band", band: "coming:pay" });
  });

  it("is the first that is still there otherwise", () => {
    expect(startOf([at("a"), at("b")], placed(["a", "b", "c"]))).toEqual(at("a").start);
    expect(startOf([at("a"), at("b")], placed(["a"], ["b"]))).toEqual(at("a").start);
    expect(startOf([at("a", true), at("b")], null)).toEqual(at("b").start);
    expect(startOf([], null)).toBeNull();
  });
});

it("says behind a built screen's name which designs it was", () => {
  const became = (since: string | null, design = "booking") => ({
    start: { at: "design" as const, design },
    design,
    title: "Checkout",
    since,
    gone: false,
  });
  expect([...notesOf([became("Tip at checkout"), became("Where Pay goes"), became(null, "email")], tx)]).toEqual([
    ["booking", "Tip at checkout, built since, Where Pay goes, built since"],
  ]);
});

it("fades what is unticked in the approve box, and nothing else", () => {
  expect(fadedOf([{ id: "a" }, { id: "b" }], new Set(["b", "elsewhere"]))).toEqual(["b"]);
});

it("has a step only for a choice that is open", () => {
  const book = tableDesign();
  const choosing = (state: "open" | "chosen"): DesignBook => ({
    ...book,
    pages: book.pages.map((p) => (p.id === "pay-place" ? { ...p, choice: { ...p.choice!, state } } : p)),
  });
  expect(choiceOf(choosing("open"), "pay-place")?.id).toBe("pay-place");
  expect(choiceOf(choosing("chosen"), "pay-place")).toBeUndefined();
  expect(choiceOf(book, "checkout-tip")).toBeUndefined();
});
