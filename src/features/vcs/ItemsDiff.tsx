/** The diff viewer in a page of another feature: several files, one at a time (`DiffViewer.Items`). */
import { useMemo } from "react";
import type { DiffData, ItemsDiffProps } from "@/workbench/contributions";
import { DiffEditor } from "./DiffEditor";
import { diffInput, diffInputAtCaret, withChain } from "./diffInput";
import { loadDiffOptions } from "./diffOptions";

export function ItemsDiff({ items, index, onShow, line, reveal, back, narrow, ...said }: ItemsDiffProps) {
  const input = useMemo(() => {
    const data = {
      ...withChain(items, index),
      // The choice of two panes is kept for when they fit.
      mode: narrow ? "unified" : loadDiffOptions().mode,
    } satisfies DiffData;
    if (back) return diffInputAtCaret(diffInput(data));
    // `reveal` beside a line also puts the keyboard there.
    return diffInput(line === undefined ? { ...data, reveal } : { ...data, line, reveal: "first" });
  }, [items, index, reveal, line, back, narrow]);
  return (
    <DiffEditor
      input={input}
      // A file that was only renamed, or that is no text, is a part of the change too.
      skipUnchangedFiles={false}
      onNeighbour={(next) => {
        const to = diffInput(next).key;
        onShow(
          items.findIndex((d) => diffInput(d).key === to),
          next.reveal,
        );
      }}
      {...said}
    />
  );
}
