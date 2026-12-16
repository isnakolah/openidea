/**
 * Numbered choices an agent offers, laid out and keyed like the agent's permission prompts and
 * questions: one row per choice with its number, 1–9 picks a choice while the list has the
 * focus, ↑ / ↓ move between rows. Once picked, the choice stays marked and the rows are off; with
 * `selected` picking only marks a choice, which something else then confirms.
 */
import { useRef, type KeyboardEvent } from "react";
import clsx from "clsx";
import styles from "./NumberedChoices.module.css";

export interface NumberedChoice {
  label: string;
  /** Under the label. */
  detail?: string;
  /** After the label: "Recommended". */
  badge?: string;
}

export interface NumberedChoicesProps {
  choices: readonly (string | NumberedChoice)[];
  /** The picked choice's index, when one was picked. */
  chosen?: number;
  /** The marked choice when another can still be picked; null for none yet. */
  selected?: number | null;
  onChoose: (index: number) => void;
  /** Accessible name of the group (the question). */
  label: string;
  disabled?: boolean;
  className?: string;
}

export function NumberedChoices({
  choices,
  chosen,
  selected,
  onChoose,
  label,
  disabled,
  className,
}: NumberedChoicesProps) {
  const list = useRef<HTMLDivElement>(null);
  const done = chosen !== undefined;
  const off = disabled || done;
  const marked = chosen ?? selected ?? null;
  const rows = choices.map((c) => (typeof c === "string" ? { label: c } : c));
  const move = (e: KeyboardEvent<HTMLDivElement>, dir: 1 | -1) => {
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = buttons[(i + dir + buttons.length) % buttons.length];
    if (!next) return;
    e.preventDefault();
    next.focus();
  };
  return (
    <div
      ref={list}
      role="radiogroup"
      aria-label={label}
      aria-disabled={off || undefined}
      className={clsx(styles.choices, className)}
      onKeyDown={(e) => {
        if (off || e.ctrlKey || e.metaKey || e.altKey) return;
        if (/^[1-9]$/.test(e.key)) {
          const index = Number(e.key) - 1;
          if (index < choices.length) {
            e.preventDefault();
            e.stopPropagation();
            onChoose(index);
          }
        } else if (e.key === "ArrowDown") move(e, 1);
        else if (e.key === "ArrowUp") move(e, -1);
      }}
    >
      {rows.map((choice: NumberedChoice, i) => (
        <button
          // oxlint-disable-next-line react/no-array-index-key -- choices can repeat; the number is their identity
          key={i}
          type="button"
          role="radio"
          aria-checked={marked === i}
          disabled={off}
          className={clsx(styles.choice, marked === i && styles.chosen)}
          onClick={() => onChoose(i)}
        >
          <kbd className={styles.key}>{i + 1}</kbd>
          <span className={styles.label}>
            {choice.label}
            {choice.badge && <span className={styles.badge}>{choice.badge}</span>}
            {choice.detail && <span className={styles.detail}>{choice.detail}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
