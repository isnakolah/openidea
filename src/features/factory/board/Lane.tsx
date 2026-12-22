import clsx from "clsx";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { TaskCard } from "@/platform/ipc";
import { registerDropTarget, tooltipAttrs } from "@/ui";
import { Card } from "./Card";
import { dropIndex, type Lane as LaneModel } from "./model";
import { keepScroll, keptScroll } from "./view";
import styles from "./board.module.css";

export const CARD_DRAG = "application/x-openidea-factory-card";

/** Cards drawn at first and added each time the end comes near; a long column stays quick. */
const STEP = 40;

export interface LaneProps {
  project: string;
  lane: LaneModel;
  title: string;
  /** Beside the name: "3 of 3", "6 versions". */
  note?: string | null;
  /** Said in place of cards. */
  empty: ReactNode;
  now: number;
  selected: number | null;
  tabbable: number | null;
  stale: boolean;
  unsized: boolean;
  arrived: ReadonlySet<number>;
  headerAction?: ReactNode;
  footer?: ReactNode;
  onOpen: (card: TaskCard) => void;
  onSelect: (card: TaskCard) => void;
  onMenu: (card: TaskCard, at: { x: number; y: number }) => void;
  onGrab?: (card: TaskCard, e: PointerEvent<HTMLElement>) => void;
  /** A card was dropped before the card at `index`. */
  onDrop?: (id: number, index: number) => void;
}

interface Anchor {
  id: string;
  top: number;
}

/** The first card in view and where it stands; nothing to hold on to at the very top. */
function anchorOf(el: HTMLElement): Anchor | null {
  if (el.scrollTop <= 0) return null;
  for (const slot of el.querySelectorAll<HTMLElement>("[data-slot]")) {
    const top = slot.offsetTop - el.scrollTop;
    if (top + slot.offsetHeight > 0) return { id: slot.dataset.slot!, top };
  }
  return null;
}

export function Lane(props: LaneProps) {
  const { project, lane, title, note, empty, now, selected, tabbable, stale, unsized, arrived, footer, headerAction } =
    props;
  const { onOpen, onSelect, onMenu, onGrab, onDrop } = props;
  const tx = useTx();
  const { cards, state, limit } = lane;
  const list = useRef<HTMLDivElement>(null);
  const anchor = useRef<Anchor | null>(null);
  const [grown, setGrown] = useState(STEP);
  const drawn = Math.max(grown, cards.findIndex((c) => c.id === selected) + 10);
  const [dropAt, setDropAt] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = keptScroll(project, state);
  }, [project, state]);
  // The cards in view stay where they are when others come or go above them.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const was = anchor.current;
    const slot = was && el.querySelector<HTMLElement>(`[data-slot="${was.id}"]`);
    if (was && slot) {
      const moved = slot.offsetTop - el.scrollTop - was.top;
      if (Math.abs(moved) >= 1) el.scrollTop += moved;
    }
    anchor.current = anchorOf(el);
  }, [cards]);

  const dropped = useRef(onDrop);
  useLayoutEffect(() => {
    dropped.current = onDrop;
  });
  const takesCards = onDrop !== undefined;
  useEffect(() => {
    const el = list.current;
    if (!takesCards || !el) return;
    const indexAt = (y: number) =>
      dropIndex(
        [...el.querySelectorAll("[data-card]")].map((c) => c.getBoundingClientRect()),
        y,
      );
    return registerDropTarget(el, {
      accepts: (type) => type === CARD_DRAG,
      over: (_, __, y) => {
        const box = el.getBoundingClientRect();
        if (y < box.top + 32) el.scrollTop -= 12;
        else if (y > box.bottom - 32) el.scrollTop += 12;
        setDropAt(indexAt(y));
      },
      leave: () => setDropAt(null),
      drop: (data, _, y) => {
        setDropAt(null);
        dropped.current?.(Number(data.payload), indexAt(y));
      },
    });
  }, [takesCards]);

  const heading = `factory-lane-${state}`;
  return (
    <section className={styles.lane} aria-labelledby={heading} data-lane={state}>
      <header className={styles.laneHead}>
        <h2 id={heading}>{title}</h2>
        {note && (
          <span className={styles.laneNote} {...tooltipAttrs(note, undefined, true)}>
            {note}
          </span>
        )}
        <span className={styles.grow} />
        {headerAction}
        {limit !== null && (
          <span
            className={styles.dots}
            role="img"
            aria-label={tx`${lane.total} of ${limit} places used`}
            {...tooltipAttrs(tx`${lane.total} of ${limit} places used`, undefined, true)}
          >
            {Array.from({ length: Math.min(limit, 8) }, (_, i) => (
              <i key={i} className={clsx(i < lane.total && styles.used)} />
            ))}
          </span>
        )}
      </header>
      <div
        ref={list}
        className={styles.cards}
        onScroll={(e) => {
          const el = e.currentTarget;
          keepScroll(project, state, el.scrollTop);
          anchor.current = anchorOf(el);
          if (drawn < cards.length && el.scrollHeight - el.scrollTop - el.clientHeight < 800) setGrown(drawn + STEP);
        }}
      >
        {cards.slice(0, drawn).map((card, i) => (
          <div key={card.id} data-slot={card.id} className={clsx(styles.slot, dropAt === i && styles.dropBefore)}>
            <Card
              card={card}
              now={now}
              selected={card.id === selected}
              tabbable={card.id === tabbable}
              stale={stale}
              unsized={unsized}
              arrived={arrived.has(card.id)}
              onOpen={onOpen}
              onSelect={onSelect}
              onMenu={onMenu}
              onGrab={onGrab}
            />
          </div>
        ))}
        {dropAt !== null && dropAt >= Math.min(drawn, cards.length) && (
          <i className={styles.dropEnd} aria-hidden="true" />
        )}
        {cards.length === 0 && empty}
        {footer}
      </div>
    </section>
  );
}
