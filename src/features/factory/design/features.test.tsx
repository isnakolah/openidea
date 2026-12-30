import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executeAction, registerAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import type {
  DesignApproval,
  DesignApprove,
  DesignBook,
  DesignDrawingOf,
  DesignPage,
  DesignStanding,
} from "@/platform/ipc";
import { ContextMenuHost } from "@/ui";
import { provideEditorService, provideNotificationService } from "@/workbench/contributions";
import { MessagesHost } from "@/workbench/messages";
import { drawingOf, frame, page, tableDesign } from "../sample/design";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { activateDesign } from "./activate";
import { DesignEditor } from "./DesignEditor";
import { forgetDrawings } from "./drawings";
import { featuresOn, isBig, partsOf } from "./features";
import { layOutFeature, layOutShelf } from "./overviewLayout";
import { blockedBy, countOf, featureSteps, nextSteps, standingOf, standingOfFeature } from "./standing";
import { loadBook, openFeature, openPage, openShelf, showOnly, useDesign, useSideList } from "./state";

const host = vi.hoisted(() => ({
  act: vi.fn(),
  design: vi.fn(),
  drawing: vi.fn(),
  designDifference: vi.fn(),
  designApprove: vi.fn(),
  designTakeBack: vi.fn(),
  designStory: vi.fn(),
  snapshot: vi.fn(),
  task: vi.fn(),
}));
vi.mock("../client", () => ({ factoryClient: () => host }));

const STORY = "As a guest, I want to tip while I pay, so that nobody has to ask.";
const approval = (story: number | null, over: Partial<DesignApproval> = {}): DesignApproval => ({
  id: `approval-${story ?? "kept"}`,
  story,
  kept: story === null,
  by: "You",
  atMs: 1,
  pickedUp: null,
  canTakeBack: true,
  ...over,
});
const at = (id: string, title: string, standing: DesignStanding, over: Partial<DesignPage> = {}): DesignPage => ({
  ...page(id, title, over),
  standing,
});
const { choice } = tableDesign().pages.find((p) => p.id === "staff-view")!;
const open = { choice };
const decided = { choice: { ...choice!, state: "chosen" as const, chosen: "B" } };
const drawnFrame = (id: string) => frame("one", id, `Screen of ${id}`, [0, 0, 300, 400], "<p>Drawn</p>");

/** A book with these features; every design has one drawn frame unless it is named in `bare`. */
const bookOf = (features: Record<string, DesignPage[]>, bare: readonly string[] = []): DesignBook => {
  const pages = Object.entries(features).flatMap(([group, of]) => of.map((p) => ({ ...p, group: group || null })));
  return tableDesign({
    groups: Object.keys(features)
      .filter(Boolean)
      .map((id) => ({ id, title: `The ${id}`, story: id === "pay" ? STORY : null, parts: [] })),
    pages,
    frames: pages.map((p) =>
      bare.includes(p.id) ? frame("one", p.id, `Screen of ${p.id}`, [0, 0, 300, 400], null) : drawnFrame(p.id),
    ),
    comments: [],
    present: [],
    builtBy: "browser",
  });
};
const small = () =>
  bookOf({
    pay: [at("where", "Where Pay goes", "drawn"), at("tip", "Tip at checkout", "drawn")],
    staff: [at("view", "Staff view", "offered", open), at("plan", "Table plan", "drawn")],
  });
const large = () => {
  const parts = ["Look", "Book", "Pay"].map((title) => ({ id: title.toLowerCase(), title }));
  const pages = Array.from({ length: 14 }, (_, i) =>
    at(`d${i}`, `Design ${i}`, "drawn", { part: i < 6 ? "look" : i < 13 ? "book" : null }),
  );
  const made = bookOf({ whole: pages });
  return { ...made, groups: made.groups.map((g) => ({ ...g, parts })) };
};

let book: DesignBook;
const notify = vi.fn();
type Told = { title: string; body?: string; actions?: { label: string; run: () => void }[] };
const told = () => notify.mock.lastCall![0] as Told;
const asked = () => host.designApprove.mock.calls.map(([a]) => a as DesignApprove);
const fresh = useDesign.getInitialState();
let off: () => void;

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  book = small();
  forgetDrawings();
  for (const name of ["factoryDesignList", "factoryDesignCanvas"]) setContext(name, false);
  setContext("projectOpen", true);
  useDesign.setState({ ...fresh, view: "canvas", views: {} }, true);
  useSideList.setState({ narrow: false });
  useFactory.setState({ factory: tableForTwo(), drafts: {} });
  provideNotificationService({ notify });
  provideEditorService({ openInput: async () => undefined } as never);
  host.snapshot.mockImplementation(async () => useFactory.getState().factory);
  host.design.mockImplementation(async () => ({ stamp: null, book }));
  host.drawing.mockImplementation(async (of: DesignDrawingOf) => drawingOf(book, of));
  host.designDifference.mockResolvedValue({
    from: null,
    movedOn: false,
    differences: [],
    css: "",
    tokens: [],
    sources: [],
  });
  host.designStory.mockImplementation(async (group: string, story: string) => {
    book = { ...book, groups: book.groups.map((g) => (g.id === group ? { ...g, story: story || null } : g)) };
  });
  host.designApprove.mockResolvedValue({
    stories: [{ approval: "a", title: "The pay", number: 952, designs: ["where", "tip"] }],
    leftOut: [],
    kept: false,
  });
  host.designTakeBack.mockResolvedValue({ again: { groups: ["pay"] } });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(800);
  off = activateDesign();
});
afterEach(() => {
  off();
  vi.restoreAllMocks();
});

const show = async () => {
  render(
    <>
      <DesignEditor />
      <MessagesHost />
      <ContextMenuHost />
    </>,
  );
  await act(loadBook);
};
const click = (el: HTMLElement) => act(async () => fireEvent.click(el));
const list = () => screen.getByRole("tree", { name: "Designs" });
const rows = () => within(list()).getAllByRole("treeitem");
const names = () => rows().map((r) => r.getAttribute("aria-label"));
const row = (name: RegExp) => within(list()).getByRole("treeitem", { name });
const head = () => within(screen.getAllByRole("heading", { level: 2 })[0]!.closest("header")!);
const key = (el: HTMLElement, name: string, over = {}) =>
  act(async () => fireEvent.keyDown(el, { key: name, ...over }));
const box = () => screen.getByRole("dialog", { name: "Approve" });
const inBox = () => within(box());
const canvas = (name: string) => screen.getByRole("region", { name: `Design canvas, ${name}` });
const toFeature = async (id: string) => {
  await show();
  act(() => openFeature(id));
};

describe("where a design stands", () => {
  it.each<[DesignPage, string, string[]]>([
    [at("p", "P", "chosen", decided), "B is chosen", ["Approve"]],
    [at("p", "P", "task", { approval: approval(952) }), "Approved: #952", ["Take Back the Approval", "Open the Story"]],
    [at("p", "P", "task", { approval: approval(null) }), "Approved, waits for the factory", ["Take Back the Approval"]],
    [
      at("p", "P", "building", { approval: approval(952, { canTakeBack: false }) }),
      "Being built by #952",
      ["Open the Story"],
    ],
    [at("p", "P", "built", { approval: approval(952) }), "Built by #952. Waits for the capture", ["Capture"]],
    [
      at("p", "P", "built", { approval: approval(952), differences: 2 }),
      "Built by #952, 2 differences",
      ["Compare with What Was Built", "Open the Story"],
    ],
  ])("is said with its next step: %#", (p, text, steps) => {
    expect(standingOf(p).text).toBe(text);
    expect(nextSteps(book, p).map((s) => s.label)).toEqual(steps);
  });

  it("names the story, not the sub-task that builds it", () => {
    const p = at("p", "P", "building", { task: { number: 955, title: "Part" }, approval: approval(954) });
    expect(standingOf(p).text).toBe("Being built by #954");
  });
});

describe("where a feature stands", () => {
  const drawn = () => at("a", "A", "drawn");
  const built = (over = {}) => at("b", "B", "built", { approval: approval(952, { canTakeBack: false }), ...over });
  it.each<[string, DesignPage[], string, string, string, string | undefined]>([
    [
      "a choice first",
      [at("c", "C", "offered", open), built()],
      "needsYou",
      "1 waits for your choice",
      "1/2",
      "Choose",
    ],
    [
      "then what is built now",
      [at("c", "C", "building", { approval: approval(952, { canTakeBack: false }) }), built()],
      "progress",
      "1 is being built",
      "1/2",
      "Open the Story",
    ],
    [
      "then an approval",
      [at("c", "C", "task", { approval: approval(952) })],
      "waiting",
      "Approved: #952",
      "1",
      "Take Back the Approval",
    ],
    [
      "a kept one",
      [at("c", "C", "task", { approval: approval(null) })],
      "waiting",
      "Approved, waits for the factory",
      "1",
      "Take Back the Approval",
    ],
    [
      "all of it built",
      [built({ differences: 1 }), { ...built({ differences: 2 }), id: "b2" }],
      "done",
      "Built by #952, 3 differences",
      "2/2",
      "Open the Story",
    ],
    ["else how many there are", [drawn(), { ...drawn(), id: "a2" }], "neutral", "2 designs", "2", "Approve"],
    [
      "Approve while anything can be",
      [drawn(), at("c", "C", "offered", open)],
      "needsYou",
      "1 waits for your choice",
      "2",
      "Approve",
    ],
  ])("is %s", (_, pages, icon, text, count, step) => {
    book = bookOf({ pay: pages });
    const [feature] = featuresOn(book);
    expect(standingOfFeature(feature!)).toMatchObject({ icon, text });
    expect(countOf(feature!)).toBe(count);
    expect(featureSteps(book, feature!)[0]?.label).toBe(step);
  });

  it("offers no approval of the designs without a feature together", () => {
    book = bookOf({ "": [drawn()] });
    expect(featureSteps(book, featuresOn(book)[0]!)).toEqual([]);
  });

  it("is blocked by the first reason of the factory's order", () => {
    book = bookOf({ pay: [at("c", "C", "offered", open), at("d", "D", "drawn"), built()] }, ["c", "d"]);
    expect(book.pages.map((p) => blockedBy(book, p)?.reason)).toEqual([
      "Choose an option first",
      "Has no drawing yet",
      "Built by #952 already",
    ]);
  });

  it("is big from thirteen designs in two parts on", () => {
    book = large();
    const [feature] = featuresOn(book);
    expect(partsOf(feature!, feature!.pages).map((p) => [p.title, p.pages.length])).toEqual([
      ["Look", 6],
      ["Book", 7],
      [null, 1],
    ]);
    expect(isBig(feature!, feature!.pages)).toBe(true);
    expect(isBig(feature!, feature!.pages.slice(0, 12))).toBe(false);
    expect(isBig({ ...feature!, group: { ...feature!.group!, parts: [] } }, feature!.pages)).toBe(false);
  });
});

describe("the canvas", () => {
  it("lays nothing over another", () => {
    for (const of of [small(), large()])
      for (const sections of [
        layOutShelf(of, featuresOn(of)),
        ...featuresOn(of).map((f) => layOutFeature(of, f, f.pages)),
      ]) {
        const items = sections.flatMap((s) => s.items);
        for (const a of items)
          for (const b of items)
            if (a !== b)
              expect(
                a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y,
              ).toBe(true);
      }
  });

  it("goes from all features to one, to a design, and back with the keyboard where it came from", async () => {
    await show();
    expect(head().getByRole("heading")).toHaveTextContent("Coming Next");
    expect(head().getByText("2 features, 4 designs")).toBeInTheDocument();
    await click(within(canvas("everything in Coming Next")).getByRole("button", { name: "Open The pay" }));
    await click(within(canvas("The pay")).getByRole("button", { name: "Open Tip at checkout" }));
    expect(head().getByRole("heading")).toHaveTextContent("Tip at checkout");
    await click(head().getByRole("button", { name: "The pay" }));
    await waitFor(() =>
      expect(within(canvas("The pay")).getByRole("button", { name: "Open Tip at checkout" })).toHaveFocus(),
    );
    await click(head().getByRole("button", { name: "Coming Next" }));
    await waitFor(() =>
      expect(within(canvas("everything in Coming Next")).getByRole("button", { name: "Open The pay" })).toHaveFocus(),
    );
  });

  it("shows a big feature by its parts", async () => {
    book = large();
    await toFeature("whole");
    const on = within(canvas("The whole"));
    expect(on.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Look", "Book", "Other"]);
    await click(on.getByRole("button", { name: "Design 3" }));
    expect(useDesign.getState().page).toBe("d3");
  });

  it("is opened at a feature by an action, and at the shelf when that is gone", async () => {
    await show();
    await act(() => executeAction("factory.design.open", { feature: "staff" }));
    expect(canvas("The staff")).toBeInTheDocument();
    await act(() => executeAction("factory.design.open", { feature: "gone" }));
    expect(canvas("everything in Coming Next")).toBeInTheDocument();
  });

  it("says that nothing is coming, and leads to Built", async () => {
    const all = tableDesign();
    book = { ...all, pages: all.pages.filter((p) => p.shelf === "built") };
    useDesign.setState({ shelf: "next" });
    await show();
    expect(screen.getByText("A design you ask an agent for comes here.")).toBeInTheDocument();
    await click(screen.getByRole("button", { name: "Show Built" }));
    expect(useDesign.getState().shelf).toBe("built");
  });
});

describe("the list", () => {
  it("counts each kind, and shows only one of them until it is pressed again", async () => {
    await show();
    const chips = within(screen.getByRole("toolbar", { name: "Show only" }));
    expect(chips.getAllByRole("button").map((b) => b.textContent)).toEqual(["3", "1", ""]);
    await click(chips.getByRole("button", { name: /^Waits for you/ }));
    expect(names()).toEqual(["The staff, 2 designs, 1 waits for your choice", "Staff view, Waits for your choice"]);
    expect(head().getByText("1 waits for your choice")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open The pay" })).toBeNull();
    list().focus();
    await key(list(), "Escape");
    expect(useDesign.getState().only).toBeNull();
    expect(rows()).toHaveLength(6);
    act(() => showOnly("offered"));
    act(() => showOnly("offered"));
    expect(useDesign.getState().only).toBeNull();
  });

  it("moves without opening, opens with Enter, and goes to the feature with Left", async () => {
    await show();
    list().focus();
    await key(list(), "ArrowDown");
    await key(list(), "ArrowDown");
    expect(useDesign.getState().page).toBeNull();
    await key(list(), " ");
    expect(screen.queryByRole("textbox", { name: "Find in Designs" })).toBeNull();
    await key(list(), "Enter");
    expect(useDesign.getState().page).toBe("where");
    await key(list(), "ArrowLeft");
    expect(row(/^The pay/)).toHaveAttribute("aria-selected", "true");
    await key(list(), "Enter");
    expect(canvas("The pay")).toBeInTheDocument();
    await key(list(), "ArrowLeft");
    expect(rows()).toHaveLength(4);
    await key(list(), "ArrowRight");
    expect(rows()).toHaveLength(6);
  });

  it("has every step in the menu", async () => {
    await show();
    fireEvent.contextMenu(row(/^The pay/));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual([
      "Open",
      "Approve",
      "Change the Story",
      expect.stringMatching(/^Rename…/),
      "Remove Group",
    ]);
  });

  it("says what is chosen together, and approves that", async () => {
    await show();
    fireEvent.mouseDown(row(/^The pay/));
    for (const name of [/^The staff/]) {
      fireEvent.mouseDown(row(name), { metaKey: true });
      fireEvent.click(row(name), { metaKey: true });
    }
    await waitFor(() => expect(head().getByRole("heading")).toHaveTextContent("2 features"));
    await click(head().getByRole("button", { name: "Approve" }));
    expect(inBox().queryByRole("radio")).toBeNull();
    expect(inBox().getByText("2 stories, in the order of the list.")).toBeInTheDocument();
  });
});

describe("the story", () => {
  const field = () => screen.getByRole("textbox", { name: "Story of The pay" });
  const start = async () => {
    await toFeature("pay");
    await click(screen.getByRole("button", { name: "Change the Story" }));
  };

  it("is changed in its place with Enter", async () => {
    await start();
    expect(field()).toHaveFocus();
    fireEvent.change(field(), { target: { value: " As a guest, I want to tip. " } });
    await key(field(), "Enter", { shiftKey: true });
    expect(host.designStory).not.toHaveBeenCalled();
    await key(field(), "Enter");
    expect(host.designStory).toHaveBeenCalledExactlyOnceWith("pay", "As a guest, I want to tip.");
    expect(screen.getByText("As a guest, I want to tip.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Change the Story" })).toHaveFocus());
  });

  it("stays with Escape, is saved on leaving, and goes when it is empty", async () => {
    await start();
    fireEvent.change(field(), { target: { value: "Other" } });
    await key(field(), "Escape");
    expect(host.designStory).not.toHaveBeenCalled();
    expect(screen.getByText(STORY)).toBeInTheDocument();
    await click(screen.getByRole("button", { name: "Change the Story" }));
    fireEvent.change(field(), { target: { value: "" } });
    await act(async () => fireEvent.blur(field()));
    expect(host.designStory).toHaveBeenCalledExactlyOnceWith("pay", "");
    expect(screen.getByRole("button", { name: "Say who wants this and why" })).toBeInTheDocument();
  });
});

describe("the box", () => {
  const ask = async (id: string) => {
    await toFeature(id);
    await click(head().getByRole("button", { name: "Approve" }));
  };
  const approve = () => click(inBox().getByRole("button", { name: "Approve" }));

  it("approves a feature as one story, without what is unticked", async () => {
    await ask("pay");
    expect(inBox().getByRole("button", { name: "Approve" })).toHaveFocus();
    expect(inBox().getByText(STORY)).toBeInTheDocument();
    expect(inBox().getByText("One story on the board, to be picked up.")).toBeInTheDocument();
    await click(inBox().getByRole("checkbox", { name: "Tip at checkout" }));
    await approve();
    expect(asked()).toEqual([{ groups: ["pay"], pages: [], each: false, leaveOut: ["tip"], size: null, again: false }]);
    expect(screen.queryByRole("dialog", { name: "Approve" })).toBeNull();
    expect(told()).toMatchObject({ title: "The pay", body: "#952 is on the board." });
    expect(told().actions?.map((a) => a.label)).toEqual(["Open the Board"]);
  });

  it("makes one story for each design", async () => {
    await ask("pay");
    await click(inBox().getByRole("radio", { name: "One for Each Design" }));
    expect(inBox().getByText("2 stories, in the order of the list.")).toBeInTheDocument();
    await approve();
    expect(asked()[0]).toMatchObject({ each: true });
  });

  it("lists what is left out, and its step closes the box and goes there", async () => {
    await ask("staff");
    const left = within(inBox().getByRole("region", { name: "Left out" }));
    expect(left.getByText("Left out · 1")).toBeInTheDocument();
    expect(left.getByRole("listitem")).toHaveTextContent("Staff viewChoose an option first");
    await click(left.getByRole("button", { name: "Choose" }));
    expect(screen.queryByRole("dialog", { name: "Approve" })).toBeNull();
    expect(useDesign.getState().page).toBe("view");
  });

  it("folds a big feature by its parts, one sub-task for each", async () => {
    book = large();
    await ask("whole");
    expect(inBox().getByText("One story with 3 sub-tasks, each looked at by itself.")).toBeInTheDocument();
    expect(inBox().queryByRole("combobox", { name: "Size" })).toBeNull();
    expect(inBox().getAllByRole("checkbox")).toHaveLength(3);
    await click(inBox().getByRole("button", { name: "Look" }));
    await click(inBox().getByRole("checkbox", { name: "Design 0" }));
    expect(inBox().getByRole("checkbox", { name: "Look" })).toHaveAttribute("aria-checked", "mixed");
  });

  it("has no segments for one design, and is named by it", async () => {
    await show();
    act(() => openPage("tip"));
    await click(head().getByRole("button", { name: "Approve This Design" }));
    expect(inBox().getByRole("heading")).toHaveTextContent("Tip at checkout");
    expect(inBox().queryByRole("radio")).toBeNull();
    await approve();
    expect(asked()[0]).toMatchObject({ groups: [], pages: ["tip"] });
  });

  it("says that the approval is kept while there is no factory", async () => {
    useFactory.setState({ factory: null });
    host.designApprove.mockResolvedValue({
      stories: [{ approval: "a", title: "The pay", number: null, designs: [] }],
      leftOut: [],
      kept: true,
    });
    await ask("pay");
    expect(
      inBox().getByText("The approval is kept. The story goes to the board when the factory starts."),
    ).toBeInTheDocument();
    await approve();
    expect(told().body).toBe("Approved. Its story goes to the board when the factory starts.");
  });

  it("offers the field without a story, and Enter there only saves it", async () => {
    await ask("staff");
    const field = inBox().getByRole("textbox", { name: "Story of The staff" });
    expect(field).toHaveAttribute("placeholder", "As a guest, I want…, so that…");
    expect(inBox().getByRole("button", { name: "Approve" })).toHaveFocus();
    fireEvent.change(field, { target: { value: "As a waiter" } });
    await key(field, "Enter");
    expect(host.designStory).toHaveBeenCalledWith("staff", "As a waiter");
    expect(asked()).toEqual([]);
  });

  it("approves nothing when nothing is ticked", async () => {
    await ask("pay");
    for (const name of ["Where Pay goes", "Tip at checkout"])
      // oxlint-disable-next-line no-await-in-loop
      await click(inBox().getByRole("checkbox", { name }));
    expect(inBox().getByRole("status")).toHaveTextContent("Tick at least one design.");
    expect(inBox().getByRole("button", { name: "Approve" })).toBeDisabled();
  });

  it("stays open with what the host refuses", async () => {
    host.designApprove.mockRejectedValueOnce(new Error("The factory is stopped"));
    await ask("pay");
    await approve();
    expect(inBox().getByRole("alert")).toHaveTextContent("The factory is stopped");
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("the answers", () => {
  it("say why the only design is blocked, with its step", async () => {
    await show();
    act(() => openPage("view"));
    await click(head().getByRole("button", { name: "Approve This Design" }));
    expect(screen.queryByRole("dialog", { name: "Approve" })).toBeNull();
    expect(told()).toMatchObject({ title: "Staff view", body: "Choose an option first." });
    expect(told().actions?.map((a) => a.label)).toEqual(["Choose"]);
  });

  const approved = (over: Partial<DesignApproval> = {}) => {
    book = bookOf({
      pay: ["where", "tip"].map((id) => at(id, id, "task", { approval: approval(952, over) })),
    });
  };

  it("take the whole story back once, and approve it again without the box", async () => {
    approved();
    await toFeature("pay");
    expect(head().getByText("Waits to be picked up")).toBeInTheDocument();
    await click(head().getByRole("button", { name: "Take Back the Approval" }));
    expect(host.designTakeBack.mock.calls).toEqual([["approval-952"]]);
    expect(told()).toMatchObject({ title: "The pay", body: "The approval is taken back." });
    const [again] = told().actions!;
    expect(told().actions!.map((a) => a.label)).toEqual(["Approve Again", "Go There"]);
    await act(async () => again!.run());
    await waitFor(() => expect(asked()).toEqual([{ groups: ["pay"] }]));
    expect(screen.queryByRole("dialog", { name: "Approve" })).toBeNull();
  });

  it("say that work has begun in the same moment", async () => {
    approved();
    host.designTakeBack.mockRejectedValue(new Error("Work has begun on #952."));
    await toFeature("pay");
    await click(head().getByRole("button", { name: "Take Back the Approval" }));
    expect(told()).toMatchObject({ title: "The pay", body: "Work has begun on #952." });
  });

  it("name the Builder, and open the story", async () => {
    const opened = vi.fn();
    const done = registerAction({ id: "factory.task.open", title: "Open", run: ({ arg }) => opened(arg) });
    const picked = approval(952, { canTakeBack: false, pickedUp: { by: "Builder-2", atMs: 1 } });
    book = bookOf({
      pay: [at("where", "Where", "built", { approval: picked }), at("tip", "Tip", "building", { approval: picked })],
    });
    await toFeature("pay");
    expect(head().getByText("1 of 2 built")).toBeInTheDocument();
    expect(head().getByText("Picked up by Builder 2")).toBeInTheDocument();
    expect(head().queryByRole("button", { name: "Take Back the Approval" })).toBeNull();
    await click(head().getByRole("button", { name: "Open the Story" }));
    expect(opened).toHaveBeenCalledWith({ task: 952 });
    done();
  });

  it("compare the first design that was built differently", async () => {
    book = bookOf({
      pay: [
        at("where", "Where", "built", { approval: approval(952) }),
        at("tip", "Tip", "built", { approval: approval(952), differences: 2 }),
      ],
    });
    await toFeature("pay");
    await click(head().getByRole("button", { name: "Compare" }));
    expect(useDesign.getState()).toMatchObject({ page: "tip", compare: { of: "built", id: "tip/one/usual" } });
  });
});

it("approves what the head shows with the shortcut's action, not while something is typed", async () => {
  await toFeature("pay");
  act(() => canvas("The pay").focus());
  await act(() => executeAction("factory.design.makeTask"));
  expect(box()).toBeInTheDocument();
  await click(inBox().getByRole("button", { name: "Cancel" }));
  act(() => openShelf());
  await act(async () => void executeAction("factory.design.makeTask"));
  expect(screen.queryByRole("dialog", { name: "Approve" })).toBeNull();
});
