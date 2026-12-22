import type { ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import { useSetup } from "./store";
import styles from "./setup.module.css";

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const tx = useTx();
  return (
    <section className={styles.section} aria-label={tx(title)}>
      <header>
        <h2>{tx(title)}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

export function LinkButton({ label, children, onClick }: { label?: string; children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className={styles.link} aria-label={label} onClick={onClick}>
      {children}
    </button>
  );
}

export function Head({ title, text, end }: { title: string; text: string; end?: ReactNode }) {
  return (
    <div className={styles.head}>
      <div>
        <h1>{title}</h1>
        <p className={styles.muted}>{text}</p>
      </div>
      {end}
    </div>
  );
}

/** The bar that closes each step; a refusal takes the place of its text. */
export function Foot({ children, buttons }: { children: ReactNode; buttons: ReactNode }) {
  const error = useSetup((s) => s.error);
  return (
    <div className={styles.foot}>
      <div className={styles.muted}>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : (
          children
        )}
      </div>
      <div className={styles.buttons}>{buttons}</div>
    </div>
  );
}

export function Facts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  const tx = useTx();
  return (
    <dl className={styles.facts}>
      {rows.map(([name, value]) => (
        <div key={name} style={{ display: "contents" }}>
          <dt>{tx(name)}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
