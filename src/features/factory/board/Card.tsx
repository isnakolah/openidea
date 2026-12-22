import clsx from "clsx";
import { memo, type MouseEvent, type PointerEvent } from "react";
import { useTx } from "@/platform/i18n";
import type { TaskCard } from "@/platform/ipc";
import { Icon, IconButton } from "@/ui";
import { duration, money, whenShort } from "../shared/format";
import { pullRequestLine } from "../shared/pullRequest";
import { CheckBar, CodeText, PriorityTag, SizeTag, Tag } from "../shared/ui";
import { isHeld } from "./model";
import styles from "./board.module.css";

export interface CardProps {
  card: TaskCard;
  /** The present, for how long it has been going. */
  now: number;
  selected?: boolean;
  /** Tab reaches this card; the arrows go on from it. */
  tabbable?: boolean;
  /** The copy is old: no times that would still be running. */
  stale?: boolean;
  /** Another tool's board: it has no size to tell. */
  unsized?: boolean;
  /** It came into this column while the person was looking. */
  arrived?: boolean;
  onOpen?: (card: TaskCard) => void;
  onSelect?: (card: TaskCard) => void;
  onMenu?: (card: TaskCard, at: { x: number; y: number }) => void;
  onGrab?: (card: TaskCard, e: PointerEvent<HTMLElement>) => void;
}

/** What a card says besides its title; the same card everywhere the factory shows one. */
export const Card = memo(function Card(props: CardProps) {
  const { card, now, selected, tabbable, stale, unsized, arrived, onOpen, onSelect, onMenu, onGrab } = props;
  const tx = useTx();
  const done = card.state === "done";
  const { mirror } = card;
  const asks = card.state === "needsYou" && !mirror;
  const held = !done && isHeld(card);
  const edge = mirror
    ? styles.mirror
    : done
      ? undefined
      : asks
        ? styles.asks
        : card.checksFailed > 0
          ? styles.failing
          : card.returns > 0
            ? styles.returned
            : undefined;
  const age = duration(now - card.sinceMs);
  // A result to look at is not waiting on an answer the way a question is.
  const since =
    stale || done || mirror || card.state === "planned"
      ? null
      : asks && card.costUsd === null
        ? tx`waiting ${age}`
        : age;
  const cost = done || asks ? money(card.costUsd) : "";
  const { external } = card;
  // The number stands above already when the board takes it from there.
  const outside = mirror
    ? []
    : card.pullRequest
      ? [pullRequestLine(card.pullRequest, tx)]
      : external
        ? [external.label === `#${card.id}` ? null : external.label, external.state, external.pending].filter(Boolean)
        : [];
  const footer = since !== null || cost !== "";
  return (
    <div
      className={clsx(styles.card, edge, selected && styles.selected, arrived && styles.arrived)}
      data-card={card.id}
      data-mirror={mirror ? mirror.kind : undefined}
      onPointerDown={onGrab && !mirror ? (e) => onGrab(card, e) : undefined}
      onContextMenu={
        onMenu
          ? (e: MouseEvent) => {
              e.preventDefault();
              onMenu(card, { x: e.clientX, y: e.clientY });
            }
          : undefined
      }
    >
      <button
        type="button"
        className={styles.open}
        tabIndex={tabbable ? 0 : -1}
        aria-current={selected ? "true" : undefined}
        onClick={onOpen ? () => onOpen(card) : undefined}
        onFocus={onSelect ? () => onSelect(card) : undefined}
      >
        <span className={styles.top}>
          <span className={styles.number}>#{card.id}</span>
          {mirror ? (
            <>
              <Tag tone="quiet" tooltip={tx("A Jira ticket. The team leaves it until you hand it over.")}>
                {mirror.key}
              </Tag>
              {mirror.kind === "following" && <Tag tone="quiet">{tx("Following")}</Tag>}
            </>
          ) : (
            card.ticket && <Tag tone="quiet">{card.ticket}</Tag>
          )}
          {!unsized && !mirror && <SizeTag size={card.size} />}
          {card.next && !held && <Tag>{tx("Next")}</Tag>}
          {held && (
            <Tag tone="warning" tooltip={card.hold!.text}>
              {tx("Held")}
            </Tag>
          )}
          {!done && card.returns > 0 && (
            <Tag
              tone="warning"
              tooltip={tx("It did not work yet when it was tried")}
            >{tx`Sent back ${card.returns}×`}</Tag>
          )}
          {done && card.fresh && <Tag tone="accent">{tx("New")}</Tag>}
          {card.model && !done && (
            <Tag tone="quiet" tooltip={tx("Another model than usual, for this task only")}>
              {card.model}
            </Tag>
          )}
          <span className={styles.grow} />
          {!done && !mirror && <PriorityTag priority={card.priority} />}
        </span>
        <span className={styles.title}>{card.title}</span>
        <span className={styles.line}>
          {done && card.version !== null ? (
            `${tx`Version ${card.version}`} · ${whenShort(card.sinceMs)}`
          ) : (
            <CodeText>{card.line}</CodeText>
          )}
        </span>
        {!done && !mirror && (
          <CheckBar
            total={card.checksTotal}
            passed={card.checksPassed}
            failed={card.checksFailed}
            running={
              !stale && card.state === "testing" && card.checksPassed + card.checksFailed < card.checksTotal ? 1 : 0
            }
          />
        )}
        {outside.length > 0 && (
          <span className={styles.outside}>
            <Icon name={card.pullRequest ? "toolwindow-pull-requests" : "external-link"} size={12} />
            {outside.join(" · ")}
          </span>
        )}
        {footer && (
          <span className={styles.foot}>
            {since && <span>{since}</span>}
            <span className={styles.grow} />
            {cost && <span className={styles.cost}>{cost}</span>}
          </span>
        )}
      </button>
      {onMenu && (
        <IconButton
          icon="more"
          size="small"
          className={styles.more}
          title={tx`Actions for #${card.id}`}
          tabIndex={-1}
          aria-haspopup="menu"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            onMenu(card, { x: r.left, y: r.bottom + 2 });
          }}
        />
      )}
    </div>
  );
});
