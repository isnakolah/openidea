/**
 * Tool windows come from behind the edge they stand at and go back there. Everything else about them is as it
 * is without that: a window that opens is in its place, with the keyboard, at once, and one that closes is
 * hidden at once. Only a picture of it leaves.
 */
import { Component, type RefObject } from "react";
import { calm } from "@/ui/motion";
import { ghost, lookOf, type Box, type Ghost, type Look, type Place } from "@/ui/motion/ghost";
import { EASE, EASE_LEAVE, TIME } from "@/ui/motion/names";
import { handBusy, watchHand } from "@/ui/motion/quiet";
import type { ToolWindowAnchor } from "../contributions";
import { SLOTS, slotAnchor, type SlotRecord, type ToolWindowSlot } from "./store";

/** A window with more in it than this goes without a picture: copying it would hold up the click. */
const MOST = 5_000;
/** The shadow of a window that lies over the editor reaches this far. */
const SHADOW = "-30px";

/** Behind the edge, cut off there so that it covers neither the stripe nor the status bar. */
const BEHIND: Record<ToolWindowAnchor, Keyframe> = {
  left: { transform: "translateX(-100%)", clipPath: `inset(${SHADOW} ${SHADOW} ${SHADOW} 100%)` },
  right: { transform: "translateX(100%)", clipPath: `inset(${SHADOW} 100% ${SHADOW} ${SHADOW})` },
  bottom: { transform: "translateY(100%)", clipPath: `inset(${SHADOW} ${SHADOW} 100% ${SHADOW})` },
};
const IN_PLACE: Record<ToolWindowAnchor, Keyframe> = {
  left: { transform: "none", clipPath: `inset(${SHADOW} ${SHADOW} ${SHADOW} 0)` },
  right: { transform: "none", clipPath: `inset(${SHADOW} 0 ${SHADOW} ${SHADOW})` },
  bottom: { transform: "none", clipPath: `inset(${SHADOW} ${SHADOW} 0 ${SHADOW})` },
};

interface AreaMotionProps {
  grid: RefObject<HTMLElement | null>;
  /** What each area shows. */
  shown: SlotRecord;
  /**
   * What was opened there. A window that is only looked at has its own way to come, and one that makes room for
   * a maximized window, or was registered late, was neither opened nor closed.
   */
  opened: SlotRecord;
  /** Another number: another layout was loaded, and nobody opened or closed anything. */
  loads: number;
}

interface Leaving {
  slot: ToolWindowSlot;
  look: Look;
  place: Place;
  rect: Box;
  clip: Box;
}

const areaOf = (grid: HTMLElement, slot: ToolWindowSlot) =>
  grid.querySelector<HTMLElement>(`:scope > [data-anchor] > [data-slot="${slot}"]`);

/** Whether the person opened or closed `slot` between the two. */
function turned(slot: ToolWindowSlot, before: AreaMotionProps, now: AreaMotionProps): "opened" | "closed" | null {
  const [was, is] = [before.shown[slot], now.shown[slot]];
  if (!was === !is || before.opened[slot] === now.opened[slot]) return null;
  return is ? "opened" : "closed";
}

function pictureOf(el: HTMLElement): Look | null {
  const all = el.getElementsByTagName("*");
  if (all.length > MOST) return null;
  const scrolled: [number, number, number][] = [];
  for (let i = 0; i < all.length; i++) {
    const { scrollTop, scrollLeft } = all[i]!;
    if (scrollTop || scrollLeft) scrolled.push([i, scrollTop, scrollLeft]);
  }
  const look = lookOf(el, scrolled);
  // A copied canvas is empty.
  const drawn = el.querySelectorAll("canvas");
  look.el.querySelectorAll("canvas").forEach((copy, i) => {
    const from = drawn[i];
    if (from?.width && from.height) copy.getContext("2d")?.drawImage(from, 0, 0);
  });
  return look;
}

/** Stands in the grid of the tool windows and draws nothing itself. */
export class AreaMotion extends Component<AreaMotionProps> {
  private readonly leaving = new Map<ToolWindowSlot, Ghost>();

  private isQuiet(before: AreaMotionProps) {
    const grid = this.props.grid.current;
    return (
      !grid ||
      typeof grid.animate !== "function" ||
      before.loads !== this.props.loads ||
      grid.ownerDocument.hidden ||
      handBusy()
    );
  }

  componentDidMount() {
    watchHand(window);
  }

  componentWillUnmount() {
    for (const picture of this.leaving.values()) picture.end();
  }

  /** The windows that close are still there now. */
  getSnapshotBeforeUpdate(before: AreaMotionProps): Leaving[] | null {
    const grid = this.props.grid.current;
    const closed = SLOTS.filter((slot) => turned(slot, before, this.props) === "closed");
    if (!closed.length || !grid || this.isQuiet(before) || calm()) return null;
    const clip = grid.getBoundingClientRect();
    return closed.flatMap((slot) => {
      const el = areaOf(grid, slot);
      const rect = el?.getBoundingClientRect();
      if (!el || !rect?.width || !rect.height) return [];
      const look = pictureOf(el);
      const place = { parent: el.parentElement, prev: el.previousElementSibling, next: el.nextElementSibling };
      return look ? [{ slot, look, place, rect, clip }] : [];
    });
  }

  componentDidUpdate(before: AreaMotionProps, _state: unknown, closed: Leaving[] | null) {
    const { grid } = this.props;
    for (const slot of SLOTS) {
      if (turned(slot, before, this.props) !== "opened") continue;
      this.leaving.get(slot)?.end();
      this.leaving.delete(slot);
      if (this.isQuiet(before)) continue;
      const anchor = slotAnchor(slot);
      const [frames, duration] = calm()
        ? [[{ opacity: 0 }, { opacity: 1 }], TIME.fast]
        : [[BEHIND[anchor], IN_PLACE[anchor]], TIME.slow];
      areaOf(grid.current!, slot)?.animate(frames, { duration, easing: EASE });
    }
    for (const { slot, look, place, rect, clip } of closed ?? []) {
      const picture = ghost(look, place, rect, clip, false);
      const anchor = slotAnchor(slot);
      const end = () => {
        picture.end();
        if (this.leaving.get(slot) === picture) this.leaving.delete(slot);
      };
      this.leaving.get(slot)?.end();
      this.leaving.set(slot, picture);
      const way = picture.mover.animate([IN_PLACE[anchor], BEHIND[anchor]], {
        duration: TIME.base,
        easing: EASE_LEAVE,
        fill: "forwards",
      });
      way.onfinish = end;
      way.oncancel = end;
    }
  }

  render() {
    return null;
  }
}
