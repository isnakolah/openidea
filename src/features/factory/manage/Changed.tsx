/** Over the fields: what somebody else changed there meanwhile, and whose value stays. Nothing is saved before. */
import { useRef } from "react";
import { useTx } from "@/platform/i18n";
import { Button, Icon } from "@/ui";
import styles from "./manage.module.css";

interface ChangedProps {
  /** Whole sentences, translated. */
  said: readonly string[];
  onMine: () => void;
  onTheirs: () => void;
}

export function Changed({ said, onMine, onTheirs }: ChangedProps) {
  const tx = useTx();
  const box = useRef<HTMLDivElement>(null);
  const settle = (run: () => void) => () => {
    const save = box.current?.closest("[data-fields]")?.querySelector<HTMLElement>("[data-save]");
    run();
    // The buttons go with the question.
    setTimeout(() => document.activeElement === document.body && save?.focus({ preventScroll: true }));
  };
  return (
    <div ref={box} className={styles.changed} role="group" aria-label={tx("Changed meanwhile")} data-both="">
      <Icon name="warning" size={14} />
      <p role="status">
        {tx("Changed meanwhile, while you were changing it too:")} {[...new Set(said)].join(" ")}
      </p>
      <span className={styles.answers}>
        <Button size="small" onClick={settle(onMine)}>
          Keep Mine
        </Button>
        <Button size="small" onClick={settle(onTheirs)}>
          Take the New Values
        </Button>
      </span>
    </div>
  );
}

/** Where a save that can't be goes: to what is not decided, else to the first field that is wrong. */
export const toProblem = (page: HTMLElement | null): void =>
  page?.querySelector<HTMLElement>('[data-both] button, [aria-invalid="true"]')?.focus();
