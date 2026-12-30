/** What lies over the canvas at a frame: its toolbar, a card beside it, a comment's thread, and the pins. */
import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignComment } from "@/platform/ipc";
import { Icon, IconButton, Toolbar, tooltipAttrs } from "@/ui";
import { calledIn } from "../shared/mentions";
import { useMembers } from "../shared/people";
import type { Anchor } from "./anchor";
import type { BesideFrame } from "./canvasApi";
import { besidePlace, toolbarPlace, type Around } from "./canvasRules";
import { Composer } from "./Composer";
import { STEPS } from "./OverCanvas";
import { newCommentDraft, openComment, sendComment } from "./state";
import { PinMark, usePlace } from "./Thread";
import type { Point, Rect, Size } from "./viewport";
import styles from "./Canvas.module.css";

/** The size of an element, measured on every render and when what is in it grows without one. */
function useSize() {
  const el = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const measure = useCallback(() => {
    const [width, height] = [el.current?.offsetWidth ?? 0, el.current?.offsetHeight ?? 0];
    setSize((s) => (s.width === width && s.height === height ? s : { width, height }));
  }, []);
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- setting the same size again ends it
  useLayoutEffect(measure);
  const ref = useCallback(
    (now: HTMLDivElement | null) => {
      el.current = now;
      if (!now || typeof ResizeObserver === "undefined") return () => {};
      const observer = new ResizeObserver(measure);
      observer.observe(now);
      return () => {
        observer.disconnect();
        el.current = null;
      };
    },
    [measure],
  );
  return [ref, size] as const;
}

/** The steps of the chosen frames, over the last one. */
export function FrameToolbar({
  frame,
  screen,
  around,
  label = "This design",
  children,
}: {
  frame: Rect;
  screen: Size;
  around: Around;
  label?: string;
  children: ReactNode;
}) {
  const [ref, size] = useSize();
  const at = toolbarPlace(frame, size, screen, around);
  return (
    <div
      ref={ref}
      className={styles.acts}
      data-canvas-ui=""
      {...{ [STEPS]: "" }}
      style={at ? { left: at.x, top: at.y } : { visibility: "hidden" }}
    >
      <Toolbar aria-label={label}>{children}</Toolbar>
    </div>
  );
}

/** The least width of the words under a frame that is small on screen. */
const WORDS_WIDTH = 220;

/** Words about what is shown in a frame, in place of its caption. */
export function UnderFrame({ frame, children }: { frame: Rect; children: ReactNode }) {
  return (
    <p
      role="status"
      className={styles.under}
      style={{ left: frame.x, top: frame.y + frame.height + 3, width: Math.max(WORDS_WIDTH, frame.width) }}
    >
      {children}
    </p>
  );
}

const CARD_WIDTH = 270;
const LIST_WIDTH = 340;

/** A card at a pin that stays inside the canvas. */
export function PinCard({
  at,
  screen,
  label,
  children,
}: {
  at: Point | null;
  screen: Size;
  label: string;
  children: ReactNode;
}) {
  const [ref, { height }] = useSize();
  if (!at) return null;
  const left = Math.max(8, Math.min(at.x - 28, screen.width - CARD_WIDTH - 8));
  const below = at.y + 8;
  const top = below + height > screen.height - 8 ? Math.max(8, at.y - 32 - height) : below;
  return (
    <div
      ref={ref}
      data-canvas-ui="scrolls"
      role="dialog"
      aria-label={label}
      className={styles.card}
      style={{ left, top, width: CARD_WIDTH, maxHeight: Math.max(120, screen.height - 16) }}
    >
      {children}
    </div>
  );
}

/** What another part of the design shows beside a frame: at a place of it, or as a list as high as the view. */
export function BesideCard({
  card: { at, label, content },
  frame,
  screen,
  around,
  onClose,
}: {
  card: BesideFrame;
  frame: Rect;
  screen: Size;
  around: Around;
  onClose: () => void;
}) {
  const close = <IconButton size="small" icon="close" title="Close" onClick={onClose} />;
  if (at)
    return (
      <PinCard at={{ x: frame.x + at.x * frame.width, y: frame.y + at.y * frame.height }} screen={screen} label={label}>
        <span className={styles.cardClose}>{close}</span>
        {content}
      </PinCard>
    );
  return (
    <section
      data-canvas-ui="scrolls"
      aria-label={label}
      className={styles.list}
      style={{ ...besidePlace(frame, LIST_WIDTH, screen, around), width: LIST_WIDTH }}
    >
      <header>
        <b>{label}</b>
        {close}
      </header>
      <div>{content}</div>
    </section>
  );
}

export function Pin({ comment, at, open }: { comment: DesignComment; at: Point; open: boolean }) {
  const tx = useTx();
  const place = usePlace(comment);
  const first = comment.messages[0];
  const by = tx(calledIn(first?.by ?? "", useMembers()));
  return (
    <button
      type="button"
      data-canvas-ui=""
      className={styles.pin}
      style={{ left: at.x, top: at.y - 24, zIndex: open ? 1 : undefined }}
      tabIndex={-1}
      aria-expanded={open}
      aria-label={tx`Comment ${comment.number}, ${place}`}
      onClick={() => openComment(open ? null : comment.id)}
      {...tooltipAttrs(first && `${by}: ${first.text}`, undefined, true)}
    >
      <PinMark comment={comment} open={open} />
    </button>
  );
}

export const CURSOR_COLOURS = ["var(--accent)", "var(--success)", "var(--warning)", "var(--danger)"];

/** Where an agent is, with its name. */
export function Cursor({ at, name, color }: { at: Point; name: string; color: string }) {
  return (
    <span className={styles.cursor} style={{ left: at.x, top: at.y, "--cursor": color } as CSSProperties}>
      <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true">
        <path d="M1 1l12 6-5.5 1.5L5 14z" />
      </svg>
      <span>{name}</span>
    </span>
  );
}

export function NewComment({
  writing,
  at,
  screen,
  onClose,
}: {
  writing: Anchor & { page: string };
  at: Point | null;
  screen: Size;
  onClose: () => void;
}) {
  const tx = useTx();
  const place = usePlace(writing);
  if (!at) return null;
  return (
    <>
      <span className={clsx(styles.pin, styles.newPin)} style={{ left: at.x, top: at.y - 24 }} aria-hidden="true">
        <Icon name="plus" size={12} />
      </span>
      <PinCard at={at} screen={screen} label={tx`New comment on ${place}`}>
        <Composer
          compact
          autoFocus
          place={newCommentDraft(writing.page)}
          label={tx`Comment on ${place}`}
          placeholder={tx`Comment on ${place}`}
          onSend={sendComment}
          onCancel={onClose}
        />
      </PinCard>
    </>
  );
}
