/** Over and beside the canvas: what is wrong with the book's files, and the box of an approval. */
import { useMemo, useRef } from "react";
import { useTx } from "@/platform/i18n";
import type { DesignBook } from "@/platform/ipc";
import { Button, Icon, IconButton, tooltipAttrs } from "@/ui";
import { worded } from "../shared/hostWords";
import { MakeTask } from "./MakeTask";
import { openBookFile } from "./Picture";
import { openPage, settleCopy, useDesign } from "./state";
import styles from "./Design.module.css";

/** Marks the steps: what is approved from a menu has its box at the last one. */
export const STEPS = "data-page-steps";

/** The box of an approval, at the button that asked for it. */
export function Making({ book }: { book: DesignBook }) {
  const making = useDesign((s) => s.making);
  const root = useRef<HTMLSpanElement>(null);
  const anchor = useMemo(
    () => ({
      // Looked up when it is placed: what asked may be gone by then.
      get current(): HTMLElement | null {
        if (making?.anchor?.isConnected) return making.anchor;
        const view = root.current?.closest<HTMLElement>(`.${styles.design}`);
        const row = document.querySelector<HTMLElement>(`.${styles.tree} [role="treeitem"][aria-selected="true"]`);
        const step = view?.querySelector<HTMLElement>(`[${STEPS}] button:last-child`);
        return (making?.toList ? (row ?? step) : (step ?? row)) ?? view ?? null;
      },
    }),
    [making],
  );
  return (
    <>
      <span ref={root} hidden />
      {making && (
        <MakeTask
          book={book}
          wanted={making}
          anchor={anchor}
          onClose={() =>
            useDesign.setState((s) => ({
              making: null,
              // A button of the list goes with the pointer; the list itself takes the keyboard.
              toList: s.toList + (making.toList || making.anchor?.closest("[role=tree]") ? 1 : 0),
            }))
          }
        />
      )}
    </>
  );
}

/** What is wrong with the files, and which pages are there twice. */
export function Notices({ book }: { book: DesignBook }) {
  const tx = useTx();
  const copies = book.pages.flatMap((page) => {
    const other = page.copyOf === null ? undefined : book.pages.find((p) => p.id === page.copyOf);
    return other ? [{ page, other }] : [];
  });
  // A page that can't be read says so in its own place on the canvas.
  const trouble = book.trouble.filter((t) => !book.pages.some((p) => p.id === t.page && p.problem !== null));
  return (
    <>
      {copies.map(({ page, other }) => (
        <div key={page.id} className={styles.notice} role="status">
          <Icon name="warning" size={14} />
          <span>{tx("This page was changed here and on disk. Both are kept.")}</span>
          {[other, page].map((p) => (
            <button key={p.id} type="button" className={styles.link} onClick={() => openPage(p.id)}>
              {p.title}
            </button>
          ))}
          <span className={styles.grow} />
          <IconButton size="small" icon="check" title="Keep Both" onClick={() => void settleCopy(page.id)} />
        </div>
      ))}
      {trouble.slice(0, 3).map((t) => (
        <div key={`${t.path}:${t.text}`} className={styles.notice} role="status">
          <Icon name="warning" size={14} />
          <span>{worded(t.text)}</span>
          <span className={styles.path} {...tooltipAttrs(t.path, undefined, true)}>
            {t.path.slice(t.path.lastIndexOf("/") + 1)}
          </span>
          <Button size="small" variant="ghost" onClick={() => openBookFile(t.path)}>
            Open File
          </Button>
        </div>
      ))}
    </>
  );
}
