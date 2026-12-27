/**
 * What a page shows of a reading before and around its value, the same way on every page: that it
 * is read, that it could not be read (and Try Again), or that there is nothing in it.
 */
import type { ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import { Spinner } from "@/ui";
import { Problem } from "../parts/Problem";
import type { Reading } from "../store";
import styles from "./sections.module.css";

interface ReadStateProps<T> {
  reading: Reading<T>;
  /** Reads it again. */
  retry: () => void;
  /** True when the value has nothing to show. */
  isEmpty?: (value: T) => boolean;
  /** What to say then. */
  empty?: string;
  children: (value: T) => ReactNode;
}

export function ReadState<T>({ reading, retry, isEmpty, empty, children }: ReadStateProps<T>) {
  const tx = useTx();
  const { value, error, busy } = reading;
  if (value === null) {
    if (error) return <Problem error={error} onRetry={retry} busy={busy} />;
    return <ReadingNow />;
  }
  return (
    <>
      {isEmpty?.(value) ? <p className={styles.empty}>{empty}</p> : children(value)}
      {error && <p className={styles.stale}>{tx`Shown as last read; reading it again failed: ${error}`}</p>}
    </>
  );
}

/** A reading is on its way. */
export function ReadingNow({ text }: { text?: string }) {
  const tx = useTx();
  return (
    <div className={styles.state} role="status">
      <Spinner size={12} />
      <span>{text ?? tx("Reading…")}</span>
    </div>
  );
}
