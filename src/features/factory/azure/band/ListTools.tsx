/**
 * What every long list of the band and the System page has: a filter box whose text stays per list
 * for the session, and the first rows with "Show N more", so a list never draws thousands of rows.
 */
import { useState } from "react";
import { create } from "zustand";
import { useTx } from "@/platform/i18n";
import { Button, Input } from "@/ui";
import styles from "./sections.module.css";

const useFilters = create<{ byList: Readonly<Record<string, string>> }>(() => ({ byList: {} }));

/** The filter text of list `key`, kept while the IDE runs. */
export function useListFilter(key: string): [string, (text: string) => void] {
  const text = useFilters((s) => s.byList[key] ?? "");
  const set = (value: string) => useFilters.setState((s) => ({ byList: { ...s.byList, [key]: value } }));
  return [text, set];
}

/** Rows that have every word of `filter` in what `textOf` says of them, case aside. */
export function filtered<T>(rows: readonly T[], filter: string, textOf: (row: T) => string): T[] {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...rows];
  return rows.filter((r) => {
    const text = textOf(r).toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** A list passes this many rows: it gets a filter box. */
export const FILTER_FROM = 20;

export function FilterBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <Input
      className={styles.filter}
      type="search"
      value={value}
      placeholder={label}
      aria-label={label}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** How many of a list show, growing by `step`; starts again when `reset` changes. */
export function usePaged(step: number, reset: string): [number, () => void] {
  const [state, setState] = useState({ reset, shown: step });
  const shown = state.reset === reset ? state.shown : step;
  return [shown, () => setState({ reset, shown: shown + step })];
}

/** "Show 25 more", with how many are left. */
export function ShowMore({ left, step, onMore }: { left: number; step: number; onMore: () => void }) {
  const tx = useTx();
  if (left <= 0) return null;
  const next = Math.min(step, left);
  return (
    <div className={styles.more}>
      <Button size="small" variant="ghost" onClick={onMore}>
        {tx`Show ${next} more`}
      </Button>
      <span className={styles.moreLeft}>{tx`${left} not shown`}</span>
    </div>
  );
}
