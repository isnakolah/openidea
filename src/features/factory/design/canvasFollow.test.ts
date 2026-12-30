import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DesignBook } from "@/platform/ipc";
import { useFollow } from "../follow/store";
import { tableDesign } from "../sample/design";
import { lead, member } from "../sample/people";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import type { CanvasFollow } from "./canvasApi";
import { followFor, lastMoved, openDrawn, spotOfStep, startCanvasFollow, type Watched } from "./canvasFollow";
import { placeBook } from "./place";
import { useDesign } from "./state";

const canvas = vi.hoisted(() => ({ followOnCanvas: vi.fn(), openLargeCanvas: vi.fn(), placementNow: vi.fn() }));
vi.mock("./canvasApi", async (real) => ({ ...(await real<object>()), ...canvas }));

const TIP = "checkout-tip/checkout";
const MIDDLE = { x: 0.5, y: 0.5 };
const designer = member("designer", null, { state: "working" });
const second = member("designer", 2, { state: "working", task: 47 });
const team = { members: [lead, designer, second] };
type Presence = DesignBook["present"][number];
const on = (who: string, frame: string | null, over: Partial<Presence> = {}): Presence => ({
  member: who,
  page: frame?.split("/")[0] ?? "email",
  frame,
  state: null,
  doing: "draws",
  x: 0.5,
  y: 0.5,
  ...over,
});
const bookWith = (...present: DesignBook["present"]) => tableDesign({ present });
const watch = (over: Partial<Watched> = {}): Watched => {
  const book = over.book ?? bookWith(on("Designer", TIP), on("Designer-2", "email/no-table"));
  return {
    on: true,
    target: { type: "lead" },
    left: false,
    book,
    placement: placeBook(book),
    factory: team,
    order: lastMoved(undefined, book, []),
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
        { name: "Designer 2", frame: "email/no-table/usual", at: MIDDLE },
        { name: "Designer", frame: `${TIP}/usual`, at: MIDDLE },
      ],
      goAlong: true,
    });
  });

  it.each(["reads", "draws"] as const)("is the state somebody %s, else the first one", (doing) => {
    const at = (state: string | null) => frames(watch({ book: bookWith(on("Designer", TIP, { state, doing })) }));
    expect(at("declined")).toEqual([`${TIP}/declined`]);
    expect(at(null)).toEqual([`${TIP}/usual`]);
    expect(at("gone")).toEqual([`${TIP}/usual`]);
  });

  it("has the place in the frame, and not one on the page from an earlier version", () => {
    const at = (x: number, y: number) =>
      followFor(watch({ book: bookWith(on("Designer", TIP, { x, y })) }))?.agents[0]?.at;
    expect(at(0.6, 0.42)).toEqual({ x: 0.6, y: 0.42 });
    expect(at(32, 110)).toBeUndefined();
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

it("puts whoever went somewhere last first, though the book keeps their order", () => {
  const before = bookWith(on("Designer", TIP), on("Designer-2", "email/no-table"));
  const after = bookWith(on("Designer", "email/header"), on("Designer-2", "email/no-table"));
  expect(lastMoved(before, after, ["Designer-2", "Designer"])).toEqual(["Designer", "Designer-2"]);
  expect(lastMoved(after, { ...after }, ["Designer", "Designer-2"])).toEqual(["Designer", "Designer-2"]);
  expect(lastMoved(after, bookWith(on("Designer-2", "email/no-table")), ["Designer", "Designer-2"])).toEqual([
    "Designer-2",
  ]);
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
    draw(bookWith(on("Designer", TIP, { state: "declined" })));
    expect(canvas.followOnCanvas).not.toHaveBeenCalled();
  });

  it("on tells it each change once, and off that it is over", () => {
    useFollow.setState({ target: { type: "lead" } });
    expect(last()).toMatchObject({ agents: [{ frame: `${TIP}/usual` }], goAlong: true });
    draw(bookWith(on("Designer", TIP, { state: "declined" })));
    expect(last()).toMatchObject({ agents: [{ frame: `${TIP}/declined` }] });
    draw({ ...useDesign.getState().book! });
    expect(canvas.followOnCanvas).toHaveBeenCalledTimes(2);
    draw(bookWith());
    expect(last()?.agents).toEqual([]);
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
    expect(spot("Designer-3", "the design")).toBeNull();
    expect(spot("Designer-3", "checkout")).toBeNull();
  });

  it("is the state that is drawn, not what is read, and the frame that is held once the turn is over", () => {
    const now = (over: Partial<Presence>) =>
      spotOfStep(bookWith(on("Designer", TIP, over)), { member: "Designer", object: "the design" });
    expect(now({ state: "declined" })).toBe(`${TIP}/declined`);
    expect(now({ state: "gone" })).toBe(TIP);
    expect(now({ doing: "reads" })).toBe("email/header");
    expect(spot("Designer-2", "the design")).toBe("email/no-table");
  });

  it("opens the canvas there", async () => {
    useDesign.setState({ book });
    await openDrawn({ member: "Designer", object: "the design" });
    expect(canvas.openLargeCanvas).toHaveBeenCalledWith({ at: "spot", spot: TIP }, { choose: true, focus: true });
    useDesign.setState({ book: undefined });
  });
});
