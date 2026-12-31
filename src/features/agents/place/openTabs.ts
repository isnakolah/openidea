/**
 * The conversations open as tabs over the Agents window's conversation (MERGE-DESIGN M11-A1): in
 * the order they were opened, for as long as their row is listed.
 */

/** `tabs` with `shown` added at the end when it is new, and without rows no longer listed. */
export function withShown(tabs: readonly string[], shown: string | null, listed: (key: string) => boolean): string[] {
  const kept = tabs.filter((key) => key === shown || listed(key));
  return shown === null || kept.includes(shown) ? kept : [...kept, shown];
}

/** What closing tab `key` leaves, and the tab to show next when `key` was the one shown. */
export function closeTab(
  tabs: readonly string[],
  key: string,
  shown: string | null,
): { tabs: string[]; next: string | null } {
  const at = tabs.indexOf(key);
  const rest = tabs.filter((k) => k !== key);
  if (at < 0 || key !== shown) return { tabs: rest, next: null };
  return { tabs: rest, next: rest[Math.min(at, rest.length - 1)] ?? null };
}
