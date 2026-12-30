import clsx from "clsx";
import type { CSSProperties, ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import { Icon } from "@/ui";
import { worded } from "../shared/hostWords";
import { withNames } from "../shared/names";
import page from "./FactoryView.module.css";
import styles from "./manage.module.css";

/** The head of a section: its name, one fact about it, and at the right what can be done to all of it. */
export function PageHead({ title, fact, children }: { title: string; fact?: ReactNode; children?: ReactNode }) {
  const tx = useTx();
  return (
    <header className={page.head}>
      {/* The focus lands here when what had it is gone. */}
      <h1 tabIndex={-1}>{tx(title)}</h1>
      {fact != null && fact !== false && (
        <span className={page.fact}>{typeof fact === "string" ? tx(fact) : fact}</span>
      )}
      <span className={page.actions}>{children}</span>
    </header>
  );
}

/**
 * A table as one grid for its head and rows, so that the columns always line up. `columns` is a
 * `grid-template-columns`; a narrow page gives up columns with `--columns` in the CSS of `className`. The rows
 * are the caller's: `role="row"` with a `role="cell"` for each column. `data-end` sets a cell, or what is in a
 * head, to the right. `names` says what the CSS calls each column (`data-col`, which the cells have too): a rule for
 * one column names it, as a count goes wrong once a hidden cell is left out.
 */
export function GridTable({
  label,
  columns,
  head,
  names,
  children,
  className,
}: {
  label: string;
  columns: string;
  head: ReactNode[];
  names?: readonly string[];
  children: ReactNode;
  className?: string;
}) {
  const tx = useTx();
  return (
    <div
      role="table"
      aria-label={tx(label)}
      className={clsx(page.table, className)}
      style={{ "--own-columns": columns } as CSSProperties}
    >
      <div role="row" className={page.tableHead}>
        {head.map((name, i) => (
          // oxlint-disable-next-line react/no-array-index-key -- the columns of a table keep their places
          <span key={i} role="columnheader" data-col={names?.[i]}>
            {typeof name === "string" ? tx(name) : name}
          </span>
        ))}
      </div>
      {children}
    </div>
  );
}

export function Section({
  title,
  note,
  action,
  children,
}: {
  title: string;
  note?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const tx = useTx();
  return (
    <section className={styles.section} aria-label={tx(title)}>
      <header>
        <h3>{tx(title)}</h3>
        {note && <span className={styles.muted}>{note}</span>}
        <span className={styles.grow} />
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

/** A list of short lines behind one icon. */
export function Lines({ icon, items }: { icon: string; items: readonly ReactNode[] }) {
  return (
    <ul className={styles.lines}>
      {items.map((item, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- lines can repeat
        <li key={i}>
          <Icon name={icon} size={14} />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

interface DiffLine {
  sign: "+" | "-" | " ";
  number: number;
  text: string;
}
interface DiffFile {
  path: string;
  /** It did not exist before. */
  created: boolean;
  added: number;
  removed: number;
  /** `null` stands for lines left out. */
  lines: (DiffLine | null)[];
}

const fresh = (path: string, created = false): DiffFile => ({ path, created, added: 0, removed: 0, lines: [] });

/** A unified diff by file, each line with its number in the file it stands in. */
export function filesOf(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | undefined;
  let before = 0;
  let after = 0;
  // Lines the open part still has: a removed "-- x" is no header.
  let left = [0, 0];
  for (const line of diff.split("\n")) {
    if (file && (left[0]! > 0 || left[1]! > 0)) {
      const sign = line[0] === "+" || line[0] === "-" ? line[0] : " ";
      if (line[0] === "\\") continue;
      if (sign !== "+") left[0]!--;
      if (sign !== "-") left[1]!--;
      if (sign === "+") file.added++;
      if (sign === "-") file.removed++;
      file.lines.push({ sign, number: sign === "-" ? before : after, text: line.slice(1) });
      if (sign !== "+") before++;
      if (sign !== "-") after++;
      continue;
    }
    const part = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (line.startsWith("--- ")) {
      file = fresh(line.slice(4).replace(/^a\//, ""), line === "--- /dev/null");
      files.push(file);
    } else if (line.startsWith("+++ ") && file && !line.endsWith("/dev/null"))
      file.path = line.slice(4).replace(/^b\//, "");
    else if (part) {
      // A diff of one file may come without its names.
      if (!file) files.push((file = fresh("")));
      if (file.lines.length) file.lines.push(null);
      [before, after] = [Number(part[1]), Number(part[3])];
      left = [Number(part[2] ?? 1), Number(part[4] ?? 1)];
    }
  }
  return files;
}

/** The changed lines of a unified diff, file by file. */
export function DiffText({ text, label, onOpen }: { text: string; label: string; onOpen?: (path: string) => void }) {
  const files = filesOf(text);
  // The host says in words why there is no diff.
  if (files.length === 0) return <p className={styles.muted}>{text}</p>;
  return (
    <div className={styles.diff} role="group" aria-label={label} tabIndex={0}>
      {files.map((f) => (
        <section key={f.path} aria-label={f.path}>
          <header>
            {onOpen ? <LinkButton onClick={() => onOpen(f.path)}>{f.path}</LinkButton> : <span>{f.path}</span>}
            <span className={styles.muted}>{`+${f.added} −${f.removed}`}</span>
          </header>
          <div>
            {f.lines.map((l, i) => (
              // oxlint-disable-next-line react/no-array-index-key -- lines of a diff repeat; the text never changes
              <div key={i} className={l?.sign === "+" ? styles.added : l?.sign === "-" ? styles.removed : undefined}>
                <i>{l ? l.number : "…"}</i>
                <i>{l?.sign === "-" ? "−" : l?.sign}</i>
                <code>{l?.text}</code>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function Problem({ children }: { children: ReactNode }) {
  return (
    <p className={styles.error} role="alert">
      {typeof children === "string" ? withNames(worded(children)) : children}
    </p>
  );
}
