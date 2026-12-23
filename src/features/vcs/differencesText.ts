import { tx } from "@/platform/i18n";

/** The count beside a diff: "2 of 5 differences", or "5 differences" while none is picked (`at` below 0). */
export function differencesText(at: number, count: number): string {
  if (count === 1) return at >= 0 ? tx`${at + 1} of ${count} difference` : tx`${count} difference`;
  return at >= 0 ? tx`${at + 1} of ${count} differences` : tx`${count} differences`;
}
