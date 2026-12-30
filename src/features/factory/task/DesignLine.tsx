/** The acceptance lines of a story that are designs, and the one small window over them. */
import clsx from "clsx";
import { useEffect, useState, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { CheckState, StoryDesign, TaskDetail } from "@/platform/ipc";
import { mo, tooltipAttrs } from "@/ui";
import { DesignWindow, flyTo, openLargeCanvas } from "../design/canvasApi";
import { useDesign, wantBook } from "../design/state";
import { shownOf, WINDOW_HEIGHT, type ShownDesign } from "../shared/designPlace";
import { BuiltSince, keyOfStart, useStart } from "../shared/DesignPeek";
import styles from "./checkList.module.css";

/** Stands for the name in its sentence, which every language orders in its own way. */
const NAME = "\u2063";

interface StoryWindow {
  shown: ReadonlyMap<string, ShownDesign>;
  /** The page of the line that was pressed last. */
  marked: string | null;
  /** The first press flies the window there, the second one opens the large canvas. */
  press: (page: string) => void;
  /** Stands over the lines; `null` for a task without designs of its own. */
  node: ReactNode;
}

const NO_DESIGNS: readonly StoryDesign[] = [];

/** The window of a story, or of a sub-task at its own designs. */
export function useStoryWindow({ card, story }: Pick<TaskDetail, "card" | "story">): StoryWindow {
  const tx = useTx();
  const book = useDesign((s) => s.book);
  const designs = story?.designs.filter((d) => d.task === card.id) ?? NO_DESIGNS;
  const has = designs.length > 0;
  useEffect(() => {
    if (has) wantBook();
  }, [has]);
  const [marked, setMarked] = useState<string | null>(null);
  const shown = new Map(designs.map((d) => [d.page, shownOf(book, d.page)]));
  const all = [...shown.values()];
  const start = useStart(all);
  const id = `story:${card.id}`;
  const at = marked === null ? undefined : shown.get(marked);
  const now = at ?? all.find((s) => !s.gone);
  const title = story?.feature?.title ?? designs[0]?.title ?? "";
  return {
    shown,
    marked,
    press: (page) => {
      const to = shown.get(page);
      if (!to || to.gone) return;
      if (page === marked) return void openLargeCanvas(to.start, { choose: true, focus: true });
      setMarked(page);
      flyTo(to.start, { canvas: id });
    },
    node: start && (
      <div className={styles.window} data-design-window={id}>
        <DesignWindow
          key={keyOfStart(start)}
          id={id}
          start={at?.start ?? start}
          height={WINDOW_HEIGHT}
          label={tx`Design canvas, ${title}`}
          marked={at && [at.design]}
        />
        {now?.since != null && <BuiltSince title={now.since} />}
      </div>
    ),
  };
}

interface DesignLineProps {
  design: StoryDesign;
  state: CheckState;
  mark: ReactNode;
  view: StoryWindow;
}

/** One design that has to look as drawn. */
export function DesignLine({ design, state, mark, view }: DesignLineProps) {
  const tx = useTx();
  const { page, title, screens } = design;
  const gone = view.shown.get(page)?.gone ?? false;
  const pressed = view.marked === page;
  const count = screens;
  const name = NAME;
  const [before, after] = tx`${name} looks as drawn`.split(NAME);
  return (
    <li data-check={state} data-design={page} {...mo(`criterion:${design.check}`, "row", { trace: true })}>
      <button
        type="button"
        className={clsx(styles.row, styles.design, pressed && styles.marked)}
        aria-pressed={pressed}
        aria-disabled={gone || undefined}
        onClick={() => view.press(page)}
        {...tooltipAttrs(gone ? undefined : pressed ? tx("Open on the Canvas") : tx("Show It Above"), undefined, true)}
      >
        <span className={styles.mark} {...mo(`criterion:mark:${design.check}`, undefined, { value: state })}>
          {mark}
        </span>
        <span className={styles.text}>
          {before}
          <b className={gone ? undefined : styles.name}>{title}</b>
          {after}
        </span>
        <span className={styles.screens}>{count === 1 ? tx`${count} screen` : tx`${screens} screens`}</span>
      </button>
    </li>
  );
}
