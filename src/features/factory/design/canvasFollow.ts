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

/** The state of a frame, `page/frame`, that was drawn last while somebody was on it. */
type Drawn = ReadonlyMap<string, string>;

/** The book says which frame somebody is on; which of its states is drawn shows in the drawing that changed. */
export function drawnStates(before: DesignBook | undefined, book: DesignBook, known: Drawn): Drawn {
  const drawn = new Map<string, string>();
  for (const { frame: id } of book.present) {
    const frame = book.frames.find((f) => f.id === id);
    if (!frame) continue;
    const was = before?.frames.find((f) => f.id === id);
    const anew = before
      ? frame.states.filter((s) => s.digest !== null && s.digest !== was?.states.find((old) => old.id === s.id)?.digest)
      : [];
    const last = known.get(frame.id);
    // The styles of a page change all its states at once: then it is still the one from before.
    const state = anew.some((s) => s.id === last) ? last : (anew[0]?.id ?? last);
    if (state !== undefined) drawn.set(frame.id, state);
  }
  return drawn;
}

function placedOf(placement: Placement, { page, frame }: DesignPresence, drawn: Drawn): PlacedFrame | null {
  // On a page without a frame nobody knows which one it is about.
  if (frame === null) return null;
  if (page === WHOLE_BOOK) {
    const [first] = placement.designByKey.get(`entry:${frame}`)?.frames ?? [];
    return first === undefined ? null : (placement.frameByKey.get(first) ?? null);
  }
  const state = drawn.get(frame);
  return (
    (state === undefined ? undefined : placement.frameBySpot.get(`${frame}/${state}`)) ?? frameAt(placement, frame)
  );
}

/** Whoever comments is at a share of the frame. Whoever draws it has the place of the frame on its page there. */
function shareOf({ x, y }: DesignPresence): Point | undefined {
  const isShare = (n: number) => n >= 0 && n <= 1;
  return isShare(x) && isShare(y) && (x !== 0 || y !== 0) ? { x, y } : undefined;
}

const isThere = (m: Member) => m.state !== "gone" && m.state !== "idle";

export interface Watched {
  /** The switch. */
  on: boolean;
  target: Target | null;
  /** The person moved the canvas since the switch was turned on. */
  left: boolean;
  book: DesignBook | undefined;
  placement: Placement | null;
  factory: Pick<FactorySnapshot, "members"> | null | undefined;
  drawn: Drawn;
}

/**
 * What the canvas is told: nothing while Follow is off. The agents of a followed task stand first, then whoever did
 * something last; for a task the canvas goes along with nobody else.
 */
export function followFor(watched: Watched): Omit<CanvasFollow, "onLeft"> | null {
  const { on, target, left, book, placement, factory, drawn } = watched;
  if (!on || !target) return null;
  if (!book || !placement || !factory) return { agents: [], goAlong: !left };
  const isFollowed = (m: Member) => target.type !== "task" || (m.task === target.task && m.role !== "lead");
  const first: AgentOnCanvas[] = [];
  const others: AgentOnCanvas[] = [];
  // The book has the newest last.
  for (const presence of [...book.present].reverse()) {
    const member = factory.members.find((m) => m.name === presence.member);
    const frame = member && isThere(member) ? placedOf(placement, presence, drawn) : null;
    if (!member || !frame) continue;
    const at = shareOf(presence);
    const agent = { name: calledIn(member.name, factory.members), frame: frame.key, ...(at && { at }) };
    (isFollowed(member) ? first : others).push(agent);
  }
  return { agents: [...first, ...others], goAlong: !left && (first.length > 0 || others.length === 0) };
}

/** Tells the canvas at each change of the book, the team or the switch. */
export function startCanvasFollow(): () => void {
  let left = false;
  let drawn: Drawn = new Map();
  let told = "null";
  const tell = () => {
    const { target } = useFollow.getState();
    const { book } = useDesign.getState();
    const { factory } = useFactory.getState();
    const on = isOn();
    if (!on) left = false;
    const placement = on ? placementNow() : null;
    const follow = followFor({ on, target, left, book, placement, factory, drawn });
    const now = JSON.stringify(follow);
    if (now === told) return;
    told = now;
    followOnCanvas(follow && { ...follow, onLeft });
  };
  const onLeft = () => {
    left = true;
    tell();
  };
  const offs = [
    useDesign.subscribe((s, before) => {
      if (s.book === before.book) return;
      drawn = s.book ? drawnStates(before.book, s.book, drawn) : new Map();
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

/** The spot a step drew: the frame it names, the one its member is on when several are called so; `null` without any. */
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
  return found?.spot ?? here?.frame ?? here?.page ?? null;
}

/** Opens the canvas at what a step drew; where nobody knows that any more, as it stands. */
export async function openDrawn(step: Pick<WorkStep, "member" | "object">): Promise<void> {
  if (!useDesign.getState().book) await loadBook();
  const { book } = useDesign.getState();
  const spot = book ? spotOfStep(book, step) : null;
  if (spot === null) await executeAction("factory.design.open");
  else await openLargeCanvas({ at: "spot", spot }, { choose: true, focus: true });
}
