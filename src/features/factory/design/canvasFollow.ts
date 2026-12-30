/**
 * Follow on the design canvas: where the agents are on it, and whether it goes along with them. Everything here comes
 * from the book, the team and the switch, which this window has anyway; nothing is asked of an agent or of the host.
 */
import { executeAction } from "@/platform/actions";
import type { DesignBook, DesignPresence, FactorySnapshot, Member } from "@/platform/ipc";
import type { Target } from "../follow/kind";
import { isOn, useFollow } from "../follow/store";
import type { WorkStep } from "../follow/types";
import { calledIn } from "../shared/mentions";
import { useFactory } from "../store";
import { followOnCanvas, openLargeCanvas, placementNow, type AgentOnCanvas, type CanvasFollow } from "./canvasApi";
import { WHOLE_BOOK } from "./model";
import { frameAt, type PlacedFrame, type Placement } from "./place";
import { loadBook, useDesign } from "./state";
import type { Point } from "./viewport";

/** The state somebody reads or draws; the first one of the frame when none is named, or when it is gone. */
function placedOf(placement: Placement, { page, frame, state }: DesignPresence): PlacedFrame | null {
  // On a page without a frame nobody knows which one it is about.
  if (frame === null) return null;
  if (page === WHOLE_BOOK) {
    const [first] = placement.designByKey.get(`entry:${frame}`)?.frames ?? [];
    return first === undefined ? null : (placement.frameByKey.get(first) ?? null);
  }
  return (state == null ? undefined : placement.frameBySpot.get(`${frame}/${state}`)) ?? frameAt(placement, frame);
}

/** Shares of the frame. A record from before can have the frame's place on its page there. */
function shareOf({ x, y }: DesignPresence): Point | undefined {
  const isShare = (n: number) => n >= 0 && n <= 1;
  return isShare(x) && isShare(y) ? { x, y } : undefined;
}

const isThere = (m: Member) => m.state !== "gone" && m.state !== "idle";

/** Who went somewhere last, first. The book keeps its members in one order wherever they go. */
export function lastMoved(before: DesignBook | undefined, book: DesignBook, order: readonly string[]): string[] {
  const placeIn = (b: DesignBook | undefined, name: string) =>
    JSON.stringify(b?.present.find((p) => p.member === name));
  const names = book.present.map((p) => p.member);
  const moved = names.filter((name) => placeIn(before, name) !== placeIn(book, name)).reverse();
  return [...new Set([...moved, ...order.filter((name) => names.includes(name)), ...names])];
}

export interface Watched {
  /** The switch. */
  on: boolean;
  target: Target | null;
  /** The person moved the canvas since the switch was turned on. */
  left: boolean;
  book: DesignBook | undefined;
  placement: Placement | null;
  factory: Pick<FactorySnapshot, "members"> | null | undefined;
  /** Members by name, as `lastMoved` has them. */
  order: readonly string[];
}

/**
 * What the canvas is told: nothing while Follow is off. The agents of a followed task stand first, then whoever did
 * something last; for a task the canvas goes along with nobody else.
 */
export function followFor(watched: Watched): Omit<CanvasFollow, "onLeft"> | null {
  const { on, target, left, book, placement, factory, order } = watched;
  if (!on || !target) return null;
  if (!book || !placement || !factory) return { agents: [], goAlong: !left };
  const isFollowed = (m: Member) => target.type !== "task" || (m.task === target.task && m.role !== "lead");
  const first: AgentOnCanvas[] = [];
  const others: AgentOnCanvas[] = [];
  for (const name of order) {
    const presence = book.present.find((p) => p.member === name);
    const member = factory.members.find((m) => m.name === name);
    const frame = presence && member && isThere(member) ? placedOf(placement, presence) : null;
    if (!presence || !member || !frame) continue;
    const at = shareOf(presence);
    const agent = { name: calledIn(member.name, factory.members), frame: frame.key, ...(at && { at }) };
    (isFollowed(member) ? first : others).push(agent);
  }
  return { agents: [...first, ...others], goAlong: !left && (first.length > 0 || others.length === 0) };
}

/** Tells the canvas at each change of the book, the team or the switch. */
export function startCanvasFollow(): () => void {
  let left = false;
  let told = "null";
  const now = useDesign.getState().book;
  let order = now ? lastMoved(undefined, now, []) : [];
  const tell = () => {
    const { target } = useFollow.getState();
    const { book } = useDesign.getState();
    const { factory } = useFactory.getState();
    const on = isOn();
    if (!on) left = false;
    const placement = on ? placementNow() : null;
    const follow = followFor({ on, target, left, book, placement, factory, order });
    const text = JSON.stringify(follow);
    if (text === told) return;
    told = text;
    followOnCanvas(follow && { ...follow, onLeft });
  };
  const onLeft = () => {
    left = true;
    tell();
  };
  const offs = [
    useDesign.subscribe((s, before) => {
      if (s.book === before.book) return;
      order = s.book ? lastMoved(before.book, s.book, order) : [];
      tell();
    }),
    useFollow.subscribe((s, before) => {
      if (s.target === before.target) return;
      // From a task it also goes on by itself, when that is done: then the person is still left alone.
      if (before.target?.type !== "task") left = false;
      tell();
    }),
    useFactory.subscribe((s, before) => {
      if (s.factory !== before.factory) tell();
    }),
  ];
  tell();
  return () => {
    offs.forEach((off) => off());
    if (told !== "null") followOnCanvas(null);
  };
}

// ---------------------------------------------------------------------------
// From a step in Follow

/** What the host calls the design when a step names no frame. */
const DESIGN = "the design";

/** Only the tools of the design book make such steps. */
export const isDrawingStep = ({ kind, verb, object }: Pick<WorkStep, "kind" | "verb" | "object">): boolean =>
  kind === "other" && (verb === "edit" || verb === "write") && object !== null;

/** `order-bar` as the host says it in a step. */
const wordOf = (frame: string) =>
  (frame.split("/")[1] ?? "")
    .split(/[-_.:]/)
    .filter(Boolean)
    .join(" ");

/**
 * The spot a step drew: the frame it names, the one its member is on when several are called so. When it names none,
 * the one its member draws, or holds since its turn ended. `null`: nobody knows.
 */
export function spotOfStep(book: DesignBook, { member, object }: Pick<WorkStep, "member" | "object">): string | null {
  const here = book.present.find((p) => p.member === member && p.page !== WHOLE_BOOK);
  const named =
    object === null || object === DESIGN
      ? []
      : book.frames.flatMap((frame) => {
          const state = frame.states.find((s) => s.title === object);
          if (wordOf(frame.id) === object || frame.title === object) return [{ frame, spot: frame.id }];
          return state ? [{ frame, spot: `${frame.id}/${state.id}` }] : [];
        });
  const found =
    named.find(({ frame }) => frame.id === here?.frame) ??
    named.find(({ frame }) => frame.holder === member) ??
    named.find(({ frame }) => frame.page === here?.page) ??
    (named.length === 1 ? named[0] : undefined);
  if (found) return found.spot;
  const held = book.frames.filter((f) => f.holder === member);
  if (here?.doing === "reads" || !here) return held.length === 1 ? held[0]!.id : (here?.frame ?? here?.page ?? null);
  const drawn = book.frames.find((f) => f.id === here.frame);
  const hasState = drawn?.states.some((s) => s.id === here.state);
  return hasState ? `${here.frame}/${here.state}` : (here.frame ?? here.page);
}

/** Opens the canvas at what a step drew; where nobody knows that any more, as it stands. */
export async function openDrawn(step: Pick<WorkStep, "member" | "object">): Promise<void> {
  if (!useDesign.getState().book) await loadBook();
  const { book } = useDesign.getState();
  const spot = book ? spotOfStep(book, step) : null;
  if (spot === null) await executeAction("factory.design.open");
  else await openLargeCanvas({ at: "spot", spot }, { choose: true, focus: true });
}
