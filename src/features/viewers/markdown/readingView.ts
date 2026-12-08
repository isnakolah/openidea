/**
 * What a Read view shares with its toolbar and the status bar: how many Contents entries its
 * document has, and whether a Read view is the active editor.
 */
import { useLayoutEffect } from "react";
import { create } from "zustand";
import { setContext } from "@/platform/context";
import {
  CONTENTS_MIN_HEADINGS,
  readingAppliesTo,
  readingSettingsOf,
  showsContents,
  updateReadingSettings,
} from "@/platform/readingSettings";
import { useProject } from "@/platform/project";

/** Settings › Editor › Reading's page id. */
export const READING_SETTINGS_PAGE = "editor.reading";

export const useReadingView = create<{ entries: Record<string, number> }>(() => ({ entries: {} }));

export function publishContentsEntries(tabId: string, count: number | null): void {
  useReadingView.setState((s) => {
    if ((s.entries[tabId] ?? null) === count) return s;
    const entries = { ...s.entries };
    if (count === null) delete entries[tabId];
    else entries[tabId] = count;
    return { entries };
  });
}

/** Whether the Read view of `tabId` shows its Contents sidebar now. */
export function useContentsShown(tabId: string): boolean {
  const count = useReadingView((s) => s.entries[tabId] ?? 0);
  const contents = useProject((s) => readingSettingsOf(s.settings).contents);
  return showsContents(contents, count);
}

/**
 * Shows or hides the Contents sidebar from the Read view: hiding it sets Contents to Never;
 * showing it sets "Show with 3+ headings", or Always when this document has fewer.
 */
export function toggleContents(tabId: string): Promise<void> {
  const count = useReadingView.getState().entries[tabId] ?? 0;
  const { contents } = readingSettingsOf(useProject.getState().settings);
  if (showsContents(contents, count)) return updateReadingSettings({ contents: "never" });
  return updateReadingSettings({
    contents: count >= CONTENTS_MIN_HEADINGS ? "auto" : "always",
  });
}

/** Context key: the active editor is a Read view (the status bar shows the reading type). */
export const READING_CONTEXT = "markdownReading";

/** Sets {@link READING_CONTEXT} while `on` (the Read view is shown and active) and reading mode applies to the file at `path`. */
export function useMarkdownReadingContext(on: boolean, path: string): void {
  const enabled = useProject((s) => readingAppliesTo(readingSettingsOf(s.settings), path));
  useLayoutEffect(() => {
    if (!on || !enabled) return;
    setContext(READING_CONTEXT, true);
    return () => setContext(READING_CONTEXT, false);
  }, [on, enabled]);
}
