/** Hands a drop to the book and reads what `openidea-design take` answers. */

export interface Told {
  good: boolean;
  said: string;
}

export interface Refusal {
  /** `page/frame`; null for a sheet, an icon or anything else that is no screen. */
  screen: string | null;
  /** The place and the finding, as the book says them. */
  why: string;
}

/** What was kept out. `take` ends with 1 for that although the rest went in, and also when it could not begin. */
export function refusals({ good, said }: Told): Refusal[] {
  const refused = said.split("\n").flatMap((line): Refusal[] => {
    const why = /^Not taken: (.*)$/.exec(line)?.[1];
    if (!why) return [];
    const place = /^(?:drawings\/)?([a-z0-9-]+\/[a-z0-9-]+)(?:\.[a-z0-9-]+\.html)?(?::\d+)? {2}/.exec(why);
    return [{ screen: place?.[1] ?? null, why }];
  });
  if (!good && !refused.length) throw new Error(`the book took nothing: ${said}`);
  return refused;
}

/**
 * A run that is not full takes nothing away. So a full one goes in like that first, and only when all of it was
 * taken does a second call remove what has left the product.
 */
export function takeIn(
  take: (only: readonly string[] | null) => Told,
  screens: readonly string[],
  full: boolean,
): Refusal[] {
  if (!screens.length) return [];
  const refused = refusals(take(screens));
  return full && !refused.length ? refusals(take(null)) : refused;
}
