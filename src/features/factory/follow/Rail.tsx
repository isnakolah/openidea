/** Everything that was done, in one list: the steps by who did them, and between them what was decided and said. */
import { useVirtualizer } from "@tanstack/react-virtual";
import clsx from "clsx";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useT, useTx } from "@/platform/i18n";
import type { FactorySnapshot, LeadChange, Message, TaskDetail } from "@/platform/ipc";
import { Icon, IconButton, tooltipAttrs } from "@/ui";
import { decisionText, decisionWords } from "../shared/decisionWords";
import { clock } from "../shared/format";
import { calledIn } from "../shared/mentions";
import { RoleFace } from "../shared/RoleFace";
import { act } from "../store";
import styles from "./follow.module.css";
import { did, said } from "./sentences";
import { StepIcon } from "./Stage";
import { isRead } from "./stepIn";
import { loadEarlier, showStep } from "./store";
import type { WorkStep } from "./types";

type Item =
  | { is: "head"; key: string; step: WorkStep }
  | { is: "step"; key: string; step: WorkStep }
  | { is: "decided"; key: string; atMs: number; change: LeadChange }
  | { is: "sorted"; key: string; atMs: number; undo: string }
  | { is: "said"; key: string; atMs: number; message: Message };

type Beside = Extract<Item, { atMs: number }>;

const isMine = ({ author, kind, change, text }: Message) =>
  author === "You" && kind === "text" && change === null && !text.startsWith("Undone: ");

/** What is told between the steps: it has a time and no number. */
function besideOf(detail: TaskDetail | undefined): Beside[] {
  if (!detail) return [];
  const { changes, messages, sheet } = detail;
  const beside: Beside[] = [
    ...changes.map((change): Beside => ({ is: "decided", key: `d:${change.id}`, atMs: change.atMs, change })),
    ...messages.filter(isMine).map((message): Beside => ({
      is: "said",
      key: `m:${message.id}`,
      atMs: message.atMs,
      message,
    })),
  ];
  if (sheet?.undo && !sheet.pushed) beside.push({ is: "sorted", key: "sheet", atMs: sheet.atMs, undo: sheet.undo });
  return beside.sort((a, b) => a.atMs - b.atMs);
}

/** What lies before the first known step is left to the activity. */
export function railItems(steps: readonly WorkStep[], detail: TaskDetail | undefined): Item[] {
  const items: Item[] = [];
  const first = steps[0];
  if (!first) return items;
  const beside = besideOf(detail).filter((b) => b.atMs >= first.startedMs);
  let next = 0;
  let member = "";
  for (const step of steps) {
    while (beside[next] && beside[next]!.atMs < step.startedMs) items.push(beside[next++]!);
    if (step.member !== member) items.push({ is: "head", key: `h:${step.id}`, step });
    ({ member } = step);
    items.push({ is: "step", key: `s:${step.id}`, step });
  }
  return [...items, ...beside.slice(next)];
}

const HEIGHTS: Record<Item["is"], number> = { head: 28, step: 26, decided: 24, sorted: 24, said: 40 };
/** Above so many rows only those in view are drawn. */
const VIRTUAL_FROM = 200;
const NEAR_END = 24;

interface StepRowProps {
  step: WorkStep;
  isCurrent: boolean;
  isNew: boolean;
  isNow: boolean;
  isTabStop: boolean;
}

function StepRow({ step, isCurrent, isNew, isNow, isTabStop }: StepRowProps) {
  const tx = useTx();
  const t = useT();
  const text = isNow ? said(step, tx) : did(step, tx);
  return (
    <button
      type="button"
      className={clsx(styles.step, isNew && styles.fresh)}
      data-follow-step={step.id}
      aria-current={isCurrent ? "step" : undefined}
      tabIndex={isTabStop ? 0 : -1}
      onClick={() => showStep(step.id)}
      {...tooltipAttrs(text, undefined, true)}
    >
      <StepIcon step={step} />
      <span className={styles.stepText}>{text}</span>
      {isNew && <i className={styles.newDot} role="img" aria-label={tx("New since you looked")} />}
      <span className={styles.stepTime}>{isNow ? t("factory.follow.now") : clock(step.startedMs)}</span>
    </button>
  );
}

function Undoable({ text, tip, undo }: { text: string; tip: string; undo: (() => Promise<unknown>) | null }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className={styles.decided}>
      <span {...tooltipAttrs(tip, undefined, true)}>{text}</span>
      {undo && (
        <IconButton
          icon="undo"
          iconSize={12}
          size="small"
          title="Undo This Decision"
          aria-disabled={busy || undefined}
          onClick={() => {
            if (busy) return;
            setBusy(true);
            void undo().finally(() => setBusy(false));
          }}
        />
      )}
    </div>
  );
}

function Decided({ change, fixed }: { change: LeadChange; fixed: boolean }) {
  const tx = useTx();
  const words = decisionWords({ what: change.what, change, message: null }, tx);
  const text = decisionText(words);
  const why = [text, words.reason, ...words.more].filter(Boolean).join("\n");
  const canUndo = change.undoable && !change.undone && !fixed;
  return (
    <Undoable
      text={change.undone ? tx`Undone: ${text}` : text}
      tip={why.replace(/\*\*|`/g, "")}
      undo={canUndo ? () => act({ type: "undoChange", change: change.id }) : null}
    />
  );
}

function Said({ message }: { message: Message }) {
  const tx = useTx();
  const t = useT();
  const read = isRead(message);
  // The name in front only says whom it was for.
  const text = message.text.replace(/^@[\w-]+\s+/, "");
  const state =
    read === null ? clock(message.atMs) : read ? t("factory.follow.read") : tx("Goes with the next step");
  return (
    <div className={styles.said} data-follow-said={message.id}>
      <Icon name="toolwindow-comments" size={14} />
      <div>
        <p>{text}</p>
        <span>{state}</span>
      </div>
    </div>
  );
}

interface RailProps {
  factory: FactorySnapshot;
  steps: readonly WorkStep[];
  detail: TaskDetail | undefined;
  /** The step in the picture. */
  shown: number | null;
  /** Live: the list goes along at its end. */
  live: boolean;
  seen: number;
  /** The newest step is going on, and nothing keeps it. */
  isGoing: boolean;
  more: boolean;
  open: boolean;
  fixed: boolean;
}

export function Rail({ factory, steps, detail, shown, live, seen, isGoing, more, open, fixed }: RailProps) {
  const tx = useTx();
  const box = useRef<HTMLDivElement>(null);
  const items = useMemo(() => railItems(steps, detail), [steps, detail]);
  const isVirtual = items.length > VIRTUAL_FROM;
  const newest = steps.at(-1)?.id ?? null;
  const virtual = useVirtualizer({
    count: items.length,
    enabled: isVirtual,
    getScrollElement: () => box.current,
    estimateSize: (i) => HEIGHTS[items[i]!.is],
    getItemKey: (i) => items[i]!.key,
    overscan: 10,
    // Until it was measured, and where nothing can be.
    initialRect: { width: 264, height: 600 },
  });

  // Live, it stays at its end when the reader left it there. A step the person went to is brought into view.
  const wasAtEnd = useRef(true);
  const at = items.findIndex((i) => i.is === "step" && i.step.id === shown);
  const reveal = useCallback(() => {
    const el = box.current;
    if (!el) return;
    if (live) {
      if (wasAtEnd.current) el.scrollTop = el.scrollHeight;
      return;
    }
    if (at < 0) return;
    if (isVirtual) return virtual.scrollToIndex(at);
    const row = el.querySelector<HTMLElement>(`[data-follow-step="${shown}"]`);
    if (!row) return;
    const [top, bottom] = [row.offsetTop, row.offsetTop + row.offsetHeight];
    if (top < el.scrollTop) el.scrollTop = top;
    else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight;
  }, [live, at, isVirtual, shown, virtual]);
  // Only when another step is shown, or the list opens: a step that came while one reads moves nothing.
  const last = useRef("");
  useLayoutEffect(() => {
    const now = `${live} ${shown} ${open} ${live ? items.length : ""}`;
    if (last.current === now) return;
    last.current = now;
    reveal();
  }, [live, shown, open, items.length, reveal]);

  // Earlier steps come in above: what is being read stays where it is.
  const before = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || before.current === null) return;
    el.scrollTop = el.scrollHeight - before.current;
    before.current = null;
  }, [items]);
  const earlier = () => {
    const el = box.current;
    const height = el ? el.scrollHeight - el.scrollTop : 0;
    void loadEarlier().then((came) => {
      if (came) before.current = height;
    });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-follow-step]")];
    const from = rows.indexOf(document.activeElement as HTMLElement);
    if (from < 0) return;
    e.preventDefault();
    rows[from + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
  };

  const draw = (item: Item) => {
    switch (item.is) {
      case "head": {
        const who = calledIn(item.step.member, factory.members);
        return (
          <div className={styles.memberHead}>
            <RoleFace role={item.step.role} size={16} title={who} />
            <span>{who}</span>
          </div>
        );
      }
      case "step":
        return (
          <StepRow
            step={item.step}
            isCurrent={item.step.id === shown}
            isNew={!live && item.step.id > seen}
            isNow={isGoing && item.step.id === newest && item.step.endedMs === null}
            isTabStop={item.step.id === (shown ?? newest)}
          />
        );
      case "decided":
        return <Decided change={item.change} fixed={fixed} />;
      case "sorted": {
        const undo = () => act({ type: "commitUndo", task: detail!.card.id, undo: item.undo });
        const text = tx("You changed what goes in");
        return <Undoable text={text} tip={text} undo={fixed ? null : undo} />;
      }
      case "said":
        return <Said message={item.message} />;
    }
  };

  return (
    <aside className={clsx(styles.rail, open && styles.railOpen)} aria-label={tx("Steps")} data-follow-rail="">
      <div
        ref={box}
        className={styles.railBox}
        onKeyDown={onKeyDown}
        onScroll={(e) => {
          const el = e.currentTarget;
          wasAtEnd.current = el.scrollHeight - el.clientHeight - el.scrollTop < NEAR_END;
        }}
      >
        {more && (
          <button type="button" className={styles.earlier} onClick={earlier}>
            {tx("Earlier Steps")}
          </button>
        )}
        {isVirtual ? (
          <div className={styles.virtual} style={{ height: virtual.getTotalSize() }}>
            {virtual.getVirtualItems().map((v) => (
              <div
                key={v.key}
                ref={virtual.measureElement}
                data-index={v.index}
                style={{ transform: `translateY(${v.start}px)` }}
              >
                {draw(items[v.index]!)}
              </div>
            ))}
          </div>
        ) : (
          items.map((item) => <div key={item.key}>{draw(item)}</div>)
        )}
      </div>
    </aside>
  );
}
