/** What a card and a page say of the designs a task builds. */
import type { tx as Tx } from "@/platform/i18n";
import type { CardDesigns, FactorySnapshot, TaskCard } from "@/platform/ipc";

/** The designs a task builds; `null` for one that builds none. */
export const designsOf = ({ designs }: Pick<TaskCard, "designs">): CardDesigns | null =>
  designs && designs.total > 0 ? designs : null;

/** The number of the task a planned one comes after, the last one where they are several. */
export function comesAfter(card: TaskCard, { cards }: Pick<FactorySnapshot, "cards">): number | null {
  if (card.state !== "planned") return null;
  return card.after.findLast((id) => cards.some((c) => c.id === id && c.state !== "done")) ?? null;
}

export const lookAsDrawn = ({ built: done, total }: CardDesigns, tx: typeof Tx): string =>
  tx`${done} of ${total} designs look as drawn`;

/** The line of a card that builds designs; `null` where its own line says more. */
export function designsLine(card: TaskCard, after: number | null, tx: typeof Tx): string | null {
  const designs = designsOf(card);
  if (!designs || card.hold?.reason === "setAside") return null;
  if (card.state === "building") {
    const name = designs.now;
    return name ? tx`Building ${name}` : null;
  }
  if (card.state !== "planned" || (card.hold && card.hold.reason !== "dependency")) return null;
  if (after !== null) {
    const number = after;
    return tx`After #${number}`;
  }
  // Its ring and its sub-tasks say the rest; the first sub-task stands right behind its story.
  return card.parts || card.partOf != null ? "" : tx("Starts when a Builder is free");
}
