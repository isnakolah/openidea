/** The placement of a book, worked out once for each book that was read. */
import type { DesignBook } from "@/platform/ipc";
import { placeBook, type Placement } from "./place";

const placements = new WeakMap<DesignBook, Placement>();

export function placementOf(book: DesignBook): Placement {
  let placement = placements.get(book);
  if (!placement) placements.set(book, (placement = placeBook(book)));
  return placement;
}
