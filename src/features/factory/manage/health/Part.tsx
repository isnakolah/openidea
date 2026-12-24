/** A part of the Health page: its heading, one fact about it, and at the right what can be done to all of it. */
import type { ReactNode, Ref } from "react";
import { useTx } from "@/platform/i18n";
import styles from "./rules.module.css";

export function Part({
  title,
  fact,
  actions,
  children,
  ref,
}: {
  title: string;
  /** Already translated. */
  fact?: string;
  actions?: ReactNode;
  children: ReactNode;
  ref?: Ref<HTMLElement>;
}) {
  const tx = useTx();
  return (
    <section ref={ref} aria-label={tx(title)}>
      <header className={styles.head}>
        {/* The focus lands here when the last row is gone. */}
        <h2 tabIndex={-1}>{tx(title)}</h2>
        {fact && <span className={styles.fact}>{fact}</span>}
        <span className={styles.headActions}>{actions}</span>
      </header>
      {children}
    </section>
  );
}
