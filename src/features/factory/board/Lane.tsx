import clsx from "clsx";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { Decision, TaskCard } from "@/platform/ipc";
import { Icon, registerDropTarget, StatusMark, tooltipAttrs } from "@/ui";
import { CountText, mo } from "@/ui/motion";
import { DoneRailNews, useDoneNews } from "../azure/band/DoneRailNews";
import type { CardMark } from "../setup/plan/foundCard";
import { kindOf } from "../shared/TaskStatus";
import { Card } from "./Card";
import { dropIndex, isMovable, isNewlyDone, type Holder, type Lane as LaneModel } from "./model";
import { keepScroll, keptScroll } from "./view";
import styles from "./board.module.css";

export const CARD_DRAG = "application/x-openidea-factory-card";

/** Cards drawn at first and added each time the end comes near; a long column stays quick. */
const STEP = 40;

export interface LaneProps {
  project: string;
  lane: LaneModel;
  title: string;
  /** Beside the name; not while the cards are still to come. */
  count: number | null;
  /** At the right of the head: "in the Lead's order". */
  note?: string | null;
  /** Said in place of cards. */
  empty?: ReactNode;
  /** Cards that are still being read, drawn as empty shapes. */
  ghosts?: number;
  now: number;
  selected: number | null;
  tabbable: number | null;
  stale: boolean;
  unsized: boolean;
  still: boolean;
  holders: ReadonlyMap<number, Holder | null>;
  asks: ReadonlyMap<number, Decision>;
  stuck: ReadonlySet<number>;
  /** What cards say before the factory has started, by their number. */
  marks?: ReadonlyMap<number, CardMark>;
  headerAction?: ReactNode;
  footer?: ReactNode;
  onOpen: (card: TaskCard) => void;
  onSelect: (card: TaskCard) => void;
  onMenu: (card: TaskCard, at: { x: number; y: number }) => void;
  onGrab?: (card: TaskCard, e: PointerEvent<HTMLElement>) => void;
  onHand?: (card: TaskCard) => void;
  /** A card was dropped before the movable card at `index`. */
  onDrop?: (id: number, index: number) => void;
}

interface Anchor {
  id: string;
  top: number;
}

/** The first card in view and where it stands; nothing to hold on to at the very top. */
function anchorOf(el: HTMLElement): Anchor | null {
  if (el.scrollTop <= 0) return null;
  for (const slot of el.querySelectorAll<HTMLElement>("[data-card-slot]")) {
    const top = slot.offsetTop - el.scrollTop;
    if (top + slot.offsetHeight > 0) return { id: slot.dataset.cardSlot!, top };
  }
  return null;
}

export function Lane(props: LaneProps) {
  const { project, lane, title, count, note, empty, ghosts = 0, now, selected, tabbable, footer, headerAction } = props;
  const { stale, unsized, still, holders, asks, stuck, marks } = props;
  const { onOpen, onSelect, onMenu, onGrab, onHand, onDrop } = props;
  const tx = useTx();
  const { cards, state, limit } = lane;
  const list = useRef<HTMLDivElement>(null);
  const anchor = useRef<Anchor | null>(null);
  const [grown, setGrown] = useState(STEP);
  const drawn = Math.max(grown, cards.findIndex((c) => c.id === selected) + 10);
  const [dropAt, setDropAt] = useState<number | null>(null);
  /** The cards with a place in the order: a question above them and the Jira tickets below have none. */
  const movable = cards.slice(0, drawn).filter(isMovable);

  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = keptScroll(project, state);
  }, [project, state]);
  // The cards in view stay where they are when others come or go above them.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const was = anchor.current;
    const slot = was && el.querySelector<HTMLElement>(`[data-card-slot="${was.id}"]`);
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
        [...el.querySelectorAll("[data-moves] > [data-card]")].map((c) => c.getBoundingClientRect()),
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
    <section className={styles.lane} aria-labelledby={heading} data-lane={state} tabIndex={-1}>
      <header className={styles.laneHead}>
        <StatusMark kind={kindOf(state)} />
        <h2 id={heading}>{title}</h2>
        {count !== null && (
          <span
            className={styles.count}
            {...tooltipAttrs(limit === null ? undefined : tx`${lane.total} of ${limit} places used`, undefined, true)}
          >
            <CountText value={count} />
          </span>
        )}
        <span className={styles.laneNote}>{note}</span>
        {headerAction}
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
        {cards.slice(0, drawn).map((card) => (
          <div
            key={card.id}
            data-card-slot={card.id}
            data-moves={isMovable(card) ? "" : undefined}
            className={clsx(
              styles.slot,
              dropAt !== null && card.id === movable[dropAt]?.id && styles.dropBefore,
              dropAt !== null && dropAt >= movable.length && card === movable.at(-1) && styles.dropAfter,
            )}
          >
            <Card
              card={card}
              now={now}
              who={holders.get(card.id)}
              ask={asks.get(card.id)}
              selected={card.id === selected}
              tabbable={card.id === tabbable}
              stale={stale}
              unsized={unsized}
              still={still}
              stuck={stuck.has(card.id)}
              mark={marks?.get(card.id)}
              onOpen={onOpen}
              onSelect={onSelect}
              onMenu={onMenu}
              onGrab={isMovable(card) ? onGrab : undefined}
              onHand={onHand}
            />
          </div>
        ))}
        {dropAt !== null && movable.length === 0 && <i className={styles.dropEnd} aria-hidden="true" />}
        {Array.from({ length: ghosts }, (_, i) => (
          <div key={i} className={styles.ghost} aria-hidden="true">
            <i />
            <i />
          </div>
        ))}
        {cards.length === 0 && empty}
        {footer}
      </div>
    </section>
  );
}

/** Done while it is closed: a strip with its count. */
export function DoneRail({
  cards,
  title,
  counted,
  onOpen,
  onBack,
}: {
  cards: readonly TaskCard[];
  title: string;
  /** Says how many; not while the cards are still to come. */
  counted: boolean;
  onOpen: () => void;
  /** The left arrow goes back to the cards. */
  onBack: () => void;
}) {
  const tx = useTx();
  const { length } = cards;
  const news = cards.some(isNewlyDone);
  const azure = useDoneNews(cards);
  const shown = !counted ? tx("Show Done") : length === 1 ? tx("Show Done, 1 task") : tx`Show Done, ${length} tasks`;
  return (
    <button
      type="button"
      className={styles.rail}
      data-lane="done"
      aria-expanded="false"
      aria-label={azure.text ? `${shown}. ${azure.text}` : shown}
      aria-description={news ? tx("Something was finished since you last looked") : undefined}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" || e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        e.stopPropagation();
        onBack();
      }}
      {...tooltipAttrs(azure.text ? `${tx("Show Done")} · ${azure.text}` : "Show Done", undefined, !!azure.text)}
    >
      <Icon name="chevron-left" size={16} />
      {counted && (
        // A card that is finished goes in here while the column is closed.
        <span className={styles.count} {...mo("done", undefined, { value: length })}>
          {length}
        </span>
      )}
      {news && (
        <i
          aria-hidden="true"
          className={styles.news}
          {...tooltipAttrs("Something was finished since you last looked")}
        />
      )}
      <DoneRailNews news={azure} />
      <span className={styles.railName}>{title}</span>
    </button>
  );
}
