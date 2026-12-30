/** Which designs wait for the person, and what was found between two pictures, in words. */
import { tx } from "@/platform/i18n";
import type { DesignDifference, DesignPage } from "@/platform/ipc";
import { isToChoose } from "./model";

/** Options that nobody has answered; a mix is with the Designer. */
export const waits = (page: DesignPage) => isToChoose(page) && page.choice?.mix == null;

/** Two pictures have no elements to compare: how much of them differs, or that they have another size. */
export function pictureSaid({ was, now }: DesignDifference): string {
  const text = now ?? was ?? "";
  const share = /^([\d.]+)% of the picture$/.exec(text)?.[1];
  if (share) return tx`${share}% of the picture differs`;
  const [, designed, built] = /^another size, (.+) → (.+)$/.exec(text) ?? [];
  return designed && built ? tx`Another size: ${designed} → ${built}` : text;
}
