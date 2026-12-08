import { describe, expect, it } from "vitest";
import { CARD_EDGE, CARD_GAP, CARD_WIDTH, placeCard } from "./placement";

const area = { width: 1000, height: 600 };

describe("placeCard", () => {
  it("opens 22px to the right of the anchor, its first line level with it", () => {
    expect(placeCard(300, 200, area, 120)).toEqual({ left: 300 + CARD_GAP, top: 180, side: "right" });
  });

  it("flips to the left when it would cross the right edge", () => {
    const x = area.width - CARD_EDGE - CARD_WIDTH - CARD_GAP + 1;
    expect(placeCard(x, 200, area, 120)).toEqual({ left: x - CARD_GAP - CARD_WIDTH, top: 180, side: "left" });
  });

  it("keeps 12px from the left edge when neither side fits", () => {
    expect(placeCard(200, 200, { width: 400, height: 600 }, 120).left).toBe(CARD_EDGE);
  });

  it("stays inside the top and bottom edges, and re-clamps when the card grows", () => {
    expect(placeCard(100, 5, area, 120).top).toBe(CARD_EDGE);
    expect(placeCard(100, 560, area, 120).top).toBe(area.height - 120 - CARD_EDGE);
    expect(placeCard(100, 560, area, 300).top).toBe(area.height - 300 - CARD_EDGE);
    // Taller than the area: keeps to the top.
    expect(placeCard(100, 300, area, 900).top).toBe(CARD_EDGE);
  });
});
