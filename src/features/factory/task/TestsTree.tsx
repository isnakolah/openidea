/** The list of the Checks view: the tests of the task's runs as the Run tool window has them. */
import clsx from "clsx";
import { useMemo, useState } from "react";
import { tx, useTx } from "@/platform/i18n";
import type { CheckState } from "@/platform/ipc";
import { Icon, mo, Spinner, Tree } from "@/ui";
import { withNames } from "../shared/names";
import { openPlace } from "./checksActions";
import { countOf, failedRow, leafRows, matters, placeOf, type Files, type MoreRow, type Row } from "./checksModel";
import { took } from "./took";
import styles from "./checks.module.css";

const STATE: Record<CheckState | "skipped", { icon: string; label: string }> = {
  passed: { icon: "test-passed", label: "Passed" },
  failed: { icon: "test-failed", label: "Failed" },
  running: { icon: "", label: "Running" },
  notRun: { icon: "test-pending", label: "Not run" },
  noRunner: { icon: "test-pending", label: "cannot run here" },
  skipped: { icon: "test-ignored", label: "Ignored" },
};

export const stateOf = (row: Row): keyof typeof STATE => (row.kind === "check" ? row.state : (row.status ?? "notRun"));

/** `of` names the row it is about: where that turns to passed on the page, the check is drawn. */
export function StateIcon({ state, of }: { state: keyof typeof STATE; of: string }) {
  const tx = useTx();
  const { icon, label } = STATE[state];
  return (
    <span className={styles.state} {...mo(`checks:${of}`, undefined, { value: String(state === "passed") })}>
      {state === "running" ? <Spinner size={16} variant="spokes" /> : <Icon name={icon} size={16} label={tx(label)} />}
    </span>
  );
}

/** Where Jump to Source goes from a row: the place it failed at, else its test. */
function sourceOf(row: Row) {
  const test = failedRow([row]) ?? leafRows(row)[0];
  const place = test && placeOf(test.test);
  return test && place ? { place, dir: test.run.dir } : null;
}

/** How a group went, or how long a test took. */
function Side({ row }: { row: Row }) {
  const tx = useTx();
  if (row.kind === "check" || (row.kind === "more" && row.of === "tests")) return null;
  if (row.kind === "test" && !row.children.length)
    return <span className={styles.side}>{row.test.durationMs === undefined ? "" : took(row.test.durationMs)}</span>;
  const { passed, failed, total } = countOf([row]);
  return (
    <span className={styles.side}>
      {failed ? tx`${passed} passed, ${failed} failed` : total === 1 ? tx("1 test") : tx`${total} tests`}
    </span>
  );
}

const moreOf = ({ count, count: n, of }: MoreRow): string =>
  of === "classes" ? tx`${count} more classes` : of === "files" ? tx`${count} more files` : tx`${n} more`;

const nameOf = (row: Row) =>
  row.kind === "more" ? moreOf(row) : row.kind === "check" ? withNames(row.name) : row.name;

export function TestsTree({
  rows,
  selected,
  files,
  onPick,
}: {
  rows: readonly Row[];
  selected: string | null;
  files: Files;
  onPick: (row: Row) => void;
}) {
  const tx = useTx();
  /** The rows the person opened or closed; the others are open where there is something about the task. */
  const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(new Map());
  const turn = (row: Row, open: boolean) => setTurned((was) => new Map(was).set(row.key, open));
  const expanded = useMemo(() => {
    const open = new Set<string>();
    const visit = (row: Row) => {
      if (!row.children.length) return;
      if (turned.get(row.key) ?? matters(row)) open.add(row.key);
      row.children.forEach(visit);
    };
    rows.forEach(visit);
    return open;
  }, [rows, turned]);
  return (
    <div className={styles.list}>
      <Tree<Row>
        roots={rows}
        aria-label={tx("Tests")}
        getKey={(row) => row.key}
        getLabel={nameOf}
        getChildren={(row) => row.children}
        isExpandable={(row) => row.children.length > 0}
        isOccurrence={(row) => stateOf(row) === "failed" && !row.children.length}
        getTooltip={(row) => (row.kind === "test" ? row.test.name : nameOf(row))}
        expanded={expanded}
        onExpandedChange={(_, row, open) => turn(row, open)}
        selected={new Set(selected === null ? [] : [selected])}
        onSelectionChange={(_, row) => row && onPick(row)}
        onActivate={(row) => jump(row, files)}
        onJumpToSource={(row) => jump(row, files)}
        renderNode={(row) => (
          <span className={styles.row} data-state={stateOf(row)}>
            <StateIcon state={stateOf(row)} of={`row:${row.key}`} />
            {row.kind === "more" ? (
              // The keyboard opens the row itself.
              <button
                type="button"
                tabIndex={-1}
                className={clsx(styles.name, styles.mono, styles.more)}
                onClick={() => turn(row, !expanded.has(row.key))}
              >
                {nameOf(row)}
              </button>
            ) : (
              <span
                className={clsx(
                  styles.name,
                  row.kind === "test" && styles.mono,
                  stateOf(row) === "failed" && !row.children.length && styles.bad,
                )}
              >
                {nameOf(row)}
              </span>
            )}
            {row.kind === "test" && row.added && <span className={styles.new}>{tx("new")}</span>}
            <Side row={row} />
          </span>
        )}
        empty={<p className={styles.empty}>{tx("Everything passed. Show Passed lists it.")}</p>}
      />
    </div>
  );
}

function jump(row: Row, files: Files): boolean {
  const source = sourceOf(row);
  if (!source) return false;
  void openPlace(files, source.place, source.dir);
  return true;
}
