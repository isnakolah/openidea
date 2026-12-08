/**
 * The Read view's Contents: the document's headings with the one being read highlighted,
 * "Section N of M" and a thin progress bar. Clicking a heading scrolls to it.
 */
import { useEffect, useState, type RefObject } from "react";
import clsx from "clsx";
import { T } from "@/ui";
import { tx } from "@/platform/i18n";
import { currentEntry, readingProgress, type ContentsEntry } from "./contents";
import styles from "./Reading.module.css";

/** How far below the top a heading still counts as the one being read (px). */
const READ_LINE = 48;

interface Position {
  current: number;
  progress: number;
}

function positionIn(root: HTMLElement, entries: readonly ContentsEntry[]): Position {
  const tops = entries.map((e) => root.querySelector<HTMLElement>(`[id="${CSS.escape(e.id)}"]`)?.offsetTop ?? 0);
  const atEnd = root.scrollTop + root.clientHeight >= root.scrollHeight - 1 && root.scrollTop > 0;
  return {
    current: currentEntry(tops, root.scrollTop, READ_LINE, atEnd),
    progress: readingProgress(root.scrollTop, root.scrollHeight, root.clientHeight),
  };
}

export function ContentsSidebar({
  root,
  entries,
}: {
  root: RefObject<HTMLDivElement | null>;
  entries: readonly ContentsEntry[];
}) {
  const [position, setPosition] = useState<{
    entries: readonly ContentsEntry[];
    at: Position;
  } | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let frame = 0;
    let scheduled = false;
    const onScroll = () => {
      if (scheduled) return;
      scheduled = true;
      frame = requestAnimationFrame(() => {
        scheduled = false;
        setPosition({ entries, at: positionIn(el, entries) });
      });
    };
    onScroll();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", onScroll);
    };
  }, [root, entries]);
  const at = position?.entries === entries ? position.at : { current: 0, progress: 0 };

  const go = (id: string) => {
    const el = root.current;
    const heading = el?.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`);
    if (!el || !heading) return;
    el.scrollTo({ top: Math.max(0, heading.offsetTop - READ_LINE / 2) });
    heading.focus?.({ preventScroll: true });
  };

  return (
    <nav className={styles.contents} aria-label={tx("Contents")}>
      <div className={styles.contentsTitle}>
        <T>Contents</T>
      </div>
      <ol className={styles.contentsList}>
        {entries.map((entry, i) => (
          <li key={entry.id}>
            <button
              type="button"
              className={clsx(styles.contentsEntry, i === at.current && styles.contentsCurrent)}
              style={{ paddingInlineStart: `${8 + entry.depth * 14}px` }}
              data-depth={entry.depth}
              aria-current={i === at.current ? "location" : undefined}
              onClick={() => go(entry.id)}
            >
              {entry.text}
            </button>
          </li>
        ))}
      </ol>
      <div
        className={styles.progress}
        role="progressbar"
        aria-label={tx("Reading progress")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(at.progress * 100)}
      >
        <div className={styles.progressBar} style={{ width: `${Math.round(at.progress * 100)}%` }} />
      </div>
      <div className={styles.contentsSection}>{tx`Section ${Math.max(1, at.current + 1)} of ${entries.length}`}</div>
    </nav>
  );
}
