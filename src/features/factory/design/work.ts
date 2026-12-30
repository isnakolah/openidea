/** What was found between two pictures, in words. */
import { tx } from "@/platform/i18n";
import type { DesignDifference } from "@/platform/ipc";

/** Two pictures have no elements to compare: how much of them differs, or that they have another size. */
export function pictureSaid({ was, now }: DesignDifference): string {
  const text = now ?? was ?? "";
  const share = /^([\d.]+)% of the picture$/.exec(text)?.[1];
  if (share) return tx`${share}% of the picture differs`;
  const [, designed, built] = /^another size, (.+) → (.+)$/.exec(text) ?? [];
  return designed && built ? tx`Another size: ${designed} → ${built}` : text;
}
