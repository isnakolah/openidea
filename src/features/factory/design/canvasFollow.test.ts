import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DesignBook } from "@/platform/ipc";
import { useFollow } from "../follow/store";
import { tableDesign } from "../sample/design";
import { lead, member } from "../sample/people";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import type { CanvasFollow } from "./canvasApi";
import { drawnStates, followFor, openDrawn, spotOfStep, startCanvasFollow, type Watched } from "./canvasFollow";
import { placeBook } from "./place";
import { useDesign } from "./state";

const canvas = vi.hoisted(() => ({ followOnCanvas: vi.fn(), openLargeCanvas: vi.fn(), placementNow: vi.fn() }));
vi.mock("./canvasApi", async (real) => ({ ...(await real<object>()), ...canvas }));

const TIP = "checkout-tip/checkout";
const designer = member("designer", null, { state: "working" });
const second = member("designer", 2, { state: "working", task: 47 });
const team = { members: [lead, designer, second] };
const on = (who: string, frame: string | null, x = 32, y = 110) => ({
  member: who,
  page: frame?.split("/")[0] ?? "email",
  frame,
  x,
  y,
});
const bookWith = (...present: DesignBook["present"]) => tableDesign({ present });
/** The same book with another drawing of some states of a frame. */
const redrawn = (book: DesignBook, frame: string, ...states: string[]): DesignBook => ({
  ...book,
  frames: book.frames.map((f) =>
    f.id === frame
      ? { ...f, states: f.states.map((s) => (states.includes(s.id) ? { ...s, digest: `${s.digest}-new` } : s)) }
      : f,
  ),
});

const watch = (over: Partial<Watched> = {}): Watched => {
  const book = over.book ?? bookWith(on("Designer", TIP), on("Designer-2", "email/no-table"));
  return {
    on: true,
    target: { type: "lead" },
    left: false,
    book,
    placement: placeBook(book),
    factory: team,
    drawn: new Map(),
    ...over,
  };
};
const frames = (watched: Watched) => followFor(watched)?.agents.map((a) => a.frame);

describe("what the canvas is told", () => {
  it("is nothing while Follow is off", () => {
    expect(followFor(watch({ on: false }))).toBeNull();
    expect(followFor(watch({ target: null }))).toBeNull();
  });

  it("is each agent on its frame, whoever did something last first", () => {
    expect(followFor(watch())).toEqual({
      agents: [
        { name: "Designer 2", frame: "email/no-table/usual" },
        { name: "Designer", frame: `${TIP}/usual` },
      ],
      goAlong: true,
    });
  });

  it("is the state that is drawn", () => {
    expect(frames(watch({ drawn: new Map([[TIP, "declined"]]) }))).toContain(`${TIP}/declined`);
  });

  it("has the place of a comment, and not that of a frame on its page", () => {
    const at = (x: number, y: number) => followFor(watch({ book: bookWith(on("Designer", TIP, x, y)) }))?.agents[0]?.at;
    expect(at(0.6, 0.42)).toEqual({ x: 0.6, y: 0.42 });
    expect(at(32, 110)).toBeUndefined();
    expect(at(0, 0)).toBeUndefined();
  });

  it("leaves out who is on no frame, is not at work or is not in the team", () => {
    const book = bookWith(on("Designer", null), on("Designer-2", TIP), on("Designer-3", TIP));
    const factory = { members: [designer, { ...second, state: "idle" as const }] };
    expect(frames(watch({ book, factory }))).toEqual([]);
  });

  it("puts the agents of a followed task first, and goes along with nobody else", () => {
    const task = (id: number) =>
      followFor(
        watch({
          target: { type: "task", task: id },
          book: bookWith(on("Designer-2", "email/no-table"), on("Designer", TIP)),
        }),
      );
    expect(task(47)).toMatchObject({ agents: [{ name: "Designer 2" }, { name: "Designer" }], goAlong: true });
    expect(task(52)).toMatchObject({ agents: [{ name: "Designer" }, { name: "Designer 2" }], goAlong: false });
  });

  it("still shows the agents after the person moved, and goes along no more", () => {
    const follow = followFor(watch({ left: true }));
    expect(follow?.agents).toHaveLength(2);
    expect(follow?.goAlong).toBe(false);
  });
});

describe("the state that is drawn", () => {
  const book = bookWith(on("Designer", TIP));

  it("is the one whose drawing changed", () => {
    expect(drawnStates(undefined, book, new Map())).toEqual(new Map());
    expect(drawnStates(book, redrawn(book, TIP, "declined"), new Map())).toEqual(new Map([[TIP, "declined"]]));
  });

  it("stays when all of them change at once, or none", () => {
    const known = new Map([[TIP, "declined"]]);
    expect(drawnStates(book, redrawn(book, TIP, "usual", "declined"), known)).toEqual(known);
    expect(drawnStates(book, { ...book }, known)).toEqual(known);
  });

  it("is forgotten when nobody is on the frame", () => {
    expect(drawnStates(book, bookWith(), new Map([[TIP, "declined"]]))).toEqual(new Map());
  });
});

describe("the switch", () => {
  const last = () => canvas.followOnCanvas.mock.lastCall?.[0] as CanvasFollow | null | undefined;
  const following = useFollow.getInitialState();
  let stop = () => {};
  const draw = (book: DesignBook) => useDesign.setState({ book });

  beforeEach(() => {
    vi.clearAllMocks();
    canvas.placementNow.mockImplementation(() => {
      const { book } = useDesign.getState();
      return book ? placeBook(book) : null;
    });
    useFollow.setState(following, true);
    useFactory.setState({ factory: tableForTwo(team) });
    draw(bookWith(on("Designer", TIP)));
    stop = startCanvasFollow();
  });
  afterEach(() => {
    stop();
    useFollow.setState(following, true);
    useDesign.setState({ book: undefined });
    useFactory.setState({ factory: undefined });
  });

  it("off tells the canvas nothing, whatever is drawn", () => {
    draw(redrawn(useDesign.getState().book!, TIP, "declined"));
    expect(canvas.followOnCanvas).not.toHaveBeenCalled();
  });

  it("on tells it each change once, and off that it is over", () => {
    useFollow.setState({ target: { type: "lead" } });
    expect(last()).toMatchObject({ agents: [{ frame: `${TIP}/usual` }], goAlong: true });
    draw(redrawn(useDesign.getState().book!, TIP, "declined"));
    expect(last()).toMatchObject({ agents: [{ frame: `${TIP}/declined` }] });
    draw({ ...useDesign.getState().book! });
    expect(canvas.followOnCanvas).toHaveBeenCalledTimes(2);
    useFollow.setState({ target: null });
    expect(last()).toBeNull();
  });

  it("leaves the person alone after they moved, until it is turned off and on", () => {
    useFollow.setState({ target: { type: "lead" } });
    last()!.onLeft();
    expect(last()?.goAlong).toBe(false);
    draw(bookWith(on("Designer", "email/header")));
    expect(last()).toMatchObject({ agents: [{ frame: "email/header/usual" }], goAlong: false });
    useFollow.setState({ target: null });
    useFollow.setState({ target: { type: "lead" } });
    expect(last()?.goAlong).toBe(true);
  });

  it("goes along again with somebody the person picks, not when a task is done by itself", () => {
    useFollow.setState({ target: { type: "lead" } });
    last()!.onLeft();
    useFollow.setState({ target: { type: "everyone" } });
    expect(last()?.goAlong).toBe(true);
    useFollow.setState({ target: { type: "task", task: 47 } });
    last()!.onLeft();
    useFollow.setState({ target: { type: "lead" } });
    expect(last()?.goAlong).toBe(false);
  });
});

describe("a step that draws", () => {
  const book = bookWith(on("Designer", TIP));
  const spot = (who: string, object: string | null) => spotOfStep(book, { member: who, object });

  it("is found by the frame or the state it names, first where its member is", () => {
    expect(spot("Designer", "checkout")).toBe(TIP);
    expect(spot("Designer", "Card declined")).toBe(`${TIP}/declined`);
    expect(spot("Designer", "no table")).toBe("email/no-table");
    expect(spot("Designer", "Email header")).toBe("email/header");
  });

  it("is where its member is when it names no frame, and nowhere when nobody knows", () => {
    expect(spot("Designer", "the design")).toBe(TIP);
    expect(spot("Designer-2", "the design")).toBeNull();
    expect(spot("Designer-2", "checkout")).toBeNull();
  });

  it("opens the canvas there", async () => {
    useDesign.setState({ book });
    await openDrawn({ member: "Designer", object: "the design" });
    expect(canvas.openLargeCanvas).toHaveBeenCalledWith({ at: "spot", spot: TIP }, { choose: true, focus: true });
    useDesign.setState({ book: undefined });
  });
});
