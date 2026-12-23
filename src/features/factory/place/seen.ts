/** What each page shows right now, in words: a page says it, and the Lead's message box repeats it. */
import { useEffect } from "react";
import { create } from "zustand";
import type { TaskSubView } from "../task/taskViews";
import type { WorkView } from "../board/workViews";

type Place = `task:${number}:${TaskSubView}` | `work:${WorkView}` | `ticket:${string}`;

export const useSeen = create<{ words: Readonly<Record<string, string>> }>(() => ({ words: {} }));

/** Says what the page at `place` shows ("Changes, OrderService.cs") for as long as it is there. */
export function useSaySeen(place: Place, words: string | null): void {
  useEffect(() => {
    if (words === null) return;
    useSeen.setState((s) => ({ words: { ...s.words, [place]: words } }));
    return () => useSeen.setState(({ words: { [place]: was, ...rest } }) => (was === words ? { words: rest } : {}));
  }, [place, words]);
}
