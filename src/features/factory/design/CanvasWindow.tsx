/** A small window onto the design canvas, in a page, a message or a box. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { DesignBook } from "@/platform/ipc";
import { Button, Spinner } from "@/ui";
import { DesignCanvas } from "./Canvas";
import type { CanvasPlace, DesignWindowProps } from "./canvasApi";
import { targetOf } from "./canvasRules";
import { placementOf } from "./placement";
import { loadBook, useDesign, wantBook } from "./state";
import styles from "./Canvas.module.css";

/** Where a window starts: at the built screen when its design was built since; `null` when it is gone. */
export function startIn(book: DesignBook, start: CanvasPlace): { place: CanvasPlace; since: string | null } | null {
  const placement = placementOf(book);
  if (targetOf(placement, start)) return { place: start, since: null };
  const page = start.at === "design" ? start.design : start.at === "spot" ? start.spot.split("/")[0] : null;
  const left = book.left.find((l) => l.page === page);
  const spot = left?.became.find((name) => targetOf(placement, { at: "spot", spot: name }));
  return left && spot !== undefined ? { place: { at: "spot", spot }, since: left.title } : null;
}

/** Whether an element is in view, or almost; always where that can't be known. */
function useIsNear() {
  const [isNear, setNear] = useState(typeof IntersectionObserver === "undefined");
  // A window whose design is gone has no element, until the design is there again.
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => setNear(entries.some((e) => e.isIntersecting)), {
      rootMargin: "200px",
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, isNear] as const;
}

export function CanvasWindow({ id, start, height, label, marked, faded, still, bar, notes }: DesignWindowProps) {
  const tx = useTx();
  const book = useDesign((s) => s.book);
  const error = useDesign((s) => s.error);
  const isRead = useDesign((s) => s.stamp !== null);
  useEffect(wantBook, []);
  // Where it starts is read when it appears.
  const [from] = useState(start);
  const [ref, isNear] = useIsNear();
  const found = useMemo(() => (book ? startIn(book, from) : null), [book, from]);
  const target = book && found ? targetOf(placementOf(book), found.place) : null;
  const design = target?.frame?.design;
  const since = found?.since ?? null;
  const said =
    since === null || design === undefined || notes?.has(design)
      ? notes
      : new Map(notes).set(design, tx`${since}, built since`);
  // It was there when the window appeared, so the person may be elsewhere on the canvas by now.
  const [wasThere, setWasThere] = useState(false);
  if (found && !wasThere) setWasThere(true);
  if (!book && error !== null)
    return (
      <p className={styles.unread} data-design-window={id}>
        <span>{tx("The design book could not be read")}</span>
        <span className={styles.reason}>{error}</span>
        <Button size="small" onClick={() => void loadBook()}>
          Try Again
        </Button>
      </p>
    );
  if (isRead && !found && !wasThere)
    return (
      <p className={styles.gone} data-design-window={id}>
        {tx("This design is not in the book any more")}
      </p>
    );
  return (
    <div ref={ref} className={styles.frameless} style={{ height }} data-design-window={id}>
      {!book ? (
        <span className={styles.reading}>
          <Spinner size={14} />
        </span>
      ) : (
        isNear && (
          <DesignCanvas
            id={id}
            book={book}
            label={label}
            start={found?.place}
            marked={marked}
            faded={faded}
            still={still}
            notes={said}
            corner={bar}
          />
        )
      )}
    </div>
  );
}
