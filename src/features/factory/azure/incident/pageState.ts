/**
 * What a person typed into a page's filter, or chose to show, kept for the session by page: coming
 * back to the page finds it as it was left.
 */
import { useCallback } from "react";
import { create } from "zustand";
import { tx } from "@/platform/i18n";

const usePageState = create<{ values: Readonly<Record<string, unknown>> }>(() => ({ values: {} }));

/** A value of the page `key`, `initial` until it was set. */
export function usePageValue<T>(key: string, initial: T): [T, (value: T) => void] {
  const value = usePageState((s) => (key in s.values ? (s.values[key] as T) : initial));
  const setValue = useCallback(
    (next: T) => usePageState.setState((s) => ({ values: { ...s.values, [key]: next } })),
    [key],
  );
  return [value, setValue];
}

/** How many rows a long list shows at first, and adds each time Show more is pressed. */
export const PAGE_ROWS = 50;

/** "Show 50 more": the button under a long list. */
export const showMore = (n: number): string => tx`Show ${n} more`;
