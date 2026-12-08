/**
 * Numbered choices an agent offers, laid out and keyed like the agent's permission prompts and
 * questions: one row per choice with its number, 1–9 picks a choice while the list has the
 * focus, ↑ / ↓ move between rows. Once picked, the choice stays marked and the rows are off.
 */
import { useRef, type KeyboardEvent } from "react";
import clsx from "clsx";
import styles from "./NumberedChoices.module.css";

export interface NumberedChoicesProps {
  choices: readonly string[];
  /** The picked choice's index, when one was picked. */
  chosen?: number;
  onChoose: (index: number) => void;
  /** Accessible name of the group (the question). */
  label: string;
  disabled?: boolean;
  className?: string;
}

export function NumberedChoices({ choices, chosen, onChoose, label, disabled, className }: NumberedChoicesProps) {
  const list = useRef<HTMLDivElement>(null);
  const done = chosen !== undefined;
  const off = disabled || done;
  const move = (e: KeyboardEvent<HTMLDivElement>, dir: 1 | -1) => {
    const rows = [...(list.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const i = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = rows[(i + dir + rows.length) % rows.length];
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
      {choices.map((choice, i) => (
        <button
          // oxlint-disable-next-line react/no-array-index-key -- choices can repeat; the number is their identity
          key={i}
          type="button"
          role="radio"
          aria-checked={chosen === i}
          disabled={off}
          className={clsx(styles.choice, chosen === i && styles.chosen)}
          onClick={() => onChoose(i)}
        >
          <kbd className={styles.key}>{i + 1}</kbd>
          <span className={styles.label}>{choice}</span>
        </button>
      ))}
    </div>
  );
}
