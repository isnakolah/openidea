/**
 * Where a comment card opens next to its anchor. Every card is one width; it opens to the
 * right of the anchor, flips to the left when it would cross the right edge, and stays inside
 * the top and bottom edges. Run again whenever the card's height changes (a streaming reply).
 */

export const CARD_WIDTH = 320;
/** Space between the anchor and the card. */
export const CARD_GAP = 22;
/** Space kept between the card and the area's edges. */
export const CARD_EDGE = 12;
/** The card's top sits this far above the anchor point, so its first line is level with it. */
const LIFT = 20;

export interface Placement {
  left: number;
  top: number;
  side: "right" | "left";
}

/**
 * `x` / `y`: the anchor point in the area's coordinates (the right end of a selection, a pin).
 * A card taller than the area keeps to the top edge and scrolls inside.
 */
export function placeCard(
  x: number,
  y: number,
  area: { width: number; height: number },
  cardHeight: number,
  width = CARD_WIDTH,
): Placement {
  const fitsRight = x + CARD_GAP + width <= area.width - CARD_EDGE;
  const left = Math.max(CARD_EDGE, fitsRight ? x + CARD_GAP : x - CARD_GAP - width);
  const top = Math.max(CARD_EDGE, Math.min(Math.max(CARD_EDGE, y - LIFT), area.height - cardHeight - CARD_EDGE));
  return { left, top, side: fitsRight ? "right" : "left" };
}
