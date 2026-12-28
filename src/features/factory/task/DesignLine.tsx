/** One acceptance line of a story: a design that has to look as drawn. Opens it, or what was built beside it. */
import clsx from "clsx";
import { useEffect, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { CheckState, DesignBook, StoryDesign } from "@/platform/ipc";
import { mo, tooltipAttrs } from "@/ui";
import { atSpot } from "../design/model";
import { FrameTop } from "../design/Picture";
import { useDesign, wantBook } from "../design/state";
import styles from "./checkList.module.css";

const PICTURE = { width: 44, height: 52 };

/** Stands for the name in its sentence, which every language orders in its own way. */
const NAME = "\u2063";

/** The built screen a design became once it left Coming Next. */
const becameOf = (book: DesignBook | null | undefined, page: string) =>
  book?.left.find((l) => l.page === page)?.became[0] ?? null;

interface Place {
  tip: string;
  open: () => void;
}

/** Where the line leads; `null` when the design is in the book no more. */
function placeOf(design: StoryDesign, state: CheckState, book: DesignBook | null | undefined): Place | null {
  const { page } = design;
  const open = (id: string): Place => ({
    tip: "Open",
    open: () => void executeAction("factory.design.open", { page: id }),
  });
  // Until the book is read it is taken to be there.
  if (book && !book.pages.some((p) => p.id === page && p.shelf === "next")) {
    const built = becameOf(book, page)?.split("/")[0] ?? page;
    return book.pages.some((p) => p.id === built) ? open(built) : null;
  }
  const isCompared = state === "passed" || state === "failed" || design.differences > 0;
  return isCompared
    ? {
        tip: "Compare with What Was Built",
        open: () => void executeAction("factory.design.decide", { page, step: "built" }),
      }
    : open(page);
}

export function DesignLine({ design, state, mark }: { design: StoryDesign; state: CheckState; mark: ReactNode }) {
  const tx = useTx();
  const book = useDesign((s) => s.book);
  useEffect(wantBook, []);
  const { page, title, screens, picture } = design;
  const place = placeOf(design, state, book);
  const spot = picture ?? becameOf(book, page);
  const frame = book && spot !== null ? atSpot(book, spot)?.frame : undefined;
  const count = screens;
  const name = NAME;
  const [before, after] = tx`${name} looks as drawn`.split(NAME);
  return (
    <li data-check={state} data-design={page} {...mo(`criterion:${design.check}`, "row", { trace: true })}>
      <button
        type="button"
        className={clsx(styles.row, styles.design)}
        aria-disabled={!place || undefined}
        onClick={() => place?.open()}
        {...tooltipAttrs(place ? tx(place.tip) : undefined, undefined, true)}
      >
        <span className={styles.mark} {...mo(`criterion:mark:${design.check}`, undefined, { value: state })}>
          {mark}
        </span>
        <span className={styles.picture} aria-hidden="true">
          {frame && <FrameTop frame={frame} box={PICTURE} />}
        </span>
        <span className={styles.text}>
          {before}
          <b className={place ? styles.name : undefined}>{title}</b>
          {after}
        </span>
        <span className={styles.screens}>{count === 1 ? tx`${count} screen` : tx`${screens} screens`}</span>
      </button>
    </li>
  );
}
