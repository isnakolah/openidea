/** The popover of a card or a fact: a sentence, a field, what it rests on, and what can be done about it. */
import clsx from "clsx";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon, IconButton, Input, Popup, type IconName } from "@/ui";
import styles from "./plan.module.css";

/** Its width with the gap to the card and to the edge of the window. */
const ROOM_BESIDE = 392 + 4 + 6;

export interface PlanRow {
  id: string;
  icon: IconName;
  text: string;
  /** A path, a branch, the name of a test. */
  code?: boolean;
  meta?: string | null;
  tone?: "ok" | "bad" | "warn";
  url?: string | null;
  /** Takes the row away, or what its `icon` says. */
  off?: { tip: string; icon?: IconName; run: () => void };
}

export interface PlanAct {
  label: string;
  /** Not the one to press by default. */
  plain?: boolean;
  disabled?: boolean;
  run: () => void;
}

interface Field {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Enter in the field. */
  onEnter: () => void;
}

interface PlanPopoverProps {
  title: string;
  anchor: HTMLElement;
  /** Beside its anchor where there is room, as for a card; else under it. */
  beside?: boolean;
  say?: string | null;
  field?: Field | null;
  rows?: readonly PlanRow[];
  acts?: readonly PlanAct[];
  /** The end of what a command printed. */
  log?: string | null;
  onClose: () => void;
}

export function PlanPopover(props: PlanPopoverProps) {
  const { title, anchor, beside, say, field, rows = [], acts = [], log, onClose } = props;
  const tx = useTx();
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const inside = useRef(false);
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const { current } = list;
    // oxlint-disable-next-line react/set-state-in-effect -- known only once the rows are laid out
    setScrolls(!!current && current.scrollHeight > current.clientHeight);
  }, [rows.length]);
  const [placement] = useState<"right-start" | "bottom-start">(() =>
    beside && anchor.getBoundingClientRect().right + ROOM_BESIDE <= window.innerWidth ? "right-start" : "bottom-start",
  );
  // The row whose button was pressed is gone, and the focus with it.
  useLayoutEffect(() => {
    if (!inside.current || document.activeElement !== document.body) return;
    const next = panel.current?.querySelector<HTMLElement>("input, [data-acts] button:enabled, button");
    next?.focus({ preventScroll: true });
  }, [rows.length, acts.length]);
  return (
    <Popup
      open
      anchor={anchor}
      placement={placement}
      trapFocus
      aria-label={title}
      className={styles.popover}
      onClose={onClose}
    >
      <div
        ref={panel}
        className={styles.panel}
        onFocus={() => (inside.current = true)}
        onBlur={(e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) inside.current = false;
        }}
      >
        <header className={styles.head}>
          <h3>{title}</h3>
          <IconButton icon="close" size="small" title="Close" onClick={onClose} />
        </header>
        {say && <p className={styles.say}>{say}</p>}
        {field && (
          <Input
            mono
            data-autofocus=""
            className={styles.field}
            aria-label={field.label}
            placeholder={field.label}
            value={field.value}
            onChange={(e) => field.onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.metaKey || e.ctrlKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              field.onEnter();
            }}
          />
        )}
        {rows.length > 0 && (
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- where it scrolls, the keyboard has to reach it
          <ul ref={list} className={styles.rows} aria-label={title} tabIndex={scrolls ? 0 : undefined}>
            {rows.map((row) => (
              <Row key={row.id} row={row} />
            ))}
          </ul>
        )}
        {log && (
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- it scrolls, so the keyboard has to reach it
          <pre className={styles.log} tabIndex={0} aria-label={tx("The end of its output")}>
            {log}
          </pre>
        )}
        {acts.length > 0 && (
          <div className={styles.acts} data-acts="">
            {acts.map(({ label, plain, disabled, run }, i) => (
              <Button
                key={label}
                variant={i === 0 && !plain ? "primary" : "secondary"}
                size="small"
                disabled={disabled}
                data-autofocus={i === 0 && !field ? "" : undefined}
                onClick={run}
              >
                {label}
              </Button>
            ))}
          </div>
        )}
      </div>
    </Popup>
  );
}

function Row({ row }: { row: PlanRow }) {
  const { icon, text, code, meta, tone, url, off } = row;
  const words: ReactNode = url ? (
    <button type="button" className={styles.link} onClick={() => void openExternalUrl(url)}>
      {text}
    </button>
  ) : (
    text
  );
  return (
    <li className={styles.row}>
      <Icon name={icon} size={14} className={tone && styles[tone]} />
      <span className={clsx(styles.words, code && styles.code)}>{words}</span>
      {meta && <span className={clsx(styles.meta, tone === "bad" && styles.bad)}>{meta}</span>}
      {off && (
        <IconButton
          icon={off.icon ?? "close"}
          size="small"
          iconSize={off.icon ? 14 : 12}
          className={styles.off}
          title={off.tip}
          onClick={off.run}
        />
      )}
    </li>
  );
}
