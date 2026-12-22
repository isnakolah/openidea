/** The list of the Checks view: each check with its tests, as rows of the test tree. */
import clsx from "clsx";
import { useMemo, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { CheckState, TaskDetail } from "@/platform/ipc";
import { Icon, Spinner, Tree } from "@/ui";
import { clock, whenShort } from "../shared/format";
import { RoleFace } from "../shared/RoleFace";
import { personLabel } from "../shared/ui";
import { openPlace } from "./checksActions";
import { countOf, firstFailed, leavesOf, placeOf, type Files, type Row } from "./checksModel";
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

export const stateOf = (row: Row): keyof typeof STATE =>
  row.kind === "check" ? row.state : (row.test.status ?? "notRun");

export function StateIcon({ state }: { state: keyof typeof STATE }) {
  const tx = useTx();
  const { icon, label } = STATE[state];
  return state === "running" ? (
    <Spinner size={16} variant="spokes" />
  ) : (
    <Icon name={icon} size={16} label={tx(label)} />
  );
}

const nameOf = (row: Row) => (row.kind === "check" ? row.check.text : row.test.name);

/** A check is two lines: what it says, then its test and who ran it. */
const CHECK_HEIGHT = 42;
const heightOf = (row: Row, height: number) => (row.kind === "check" ? CHECK_HEIGHT : height);

/** Where Jump to Source goes from a row: the place it failed at, else its test. */
function sourceOf(row: Row) {
  const tests = row.kind === "check" ? row.children.map((c) => c.test) : [row.test];
  const test = firstFailed(tests) ?? leavesOf(tests)[0];
  const place = test && placeOf(test);
  return test && place && row.run ? { test, place, run: row.run } : null;
}

/** How a group went, or how long a test took. */
function Side({ row }: { row: Row }) {
  const tx = useTx();
  if (row.kind === "test" && !row.children.length)
    return <span className={styles.side}>{row.test.durationMs === undefined ? "" : took(row.test.durationMs)}</span>;
  const { passed, failed, total } = countOf([row]);
  if (!total) return null;
  return (
    <span className={styles.side}>
      {failed ? tx`${passed} passed, ${failed} failed` : total === 1 ? tx("1 test") : tx`${total} tests`}
    </span>
  );
}

function CheckLines({ row, detail }: { row: Extract<Row, { kind: "check" }>; detail: TaskDetail }) {
  const tx = useTx();
  const { check, state } = row;
  const by = state === "notRun" ? null : check.by;
  const member = by ? detail.people.find((p) => p.name === by) : undefined;
  return (
    <span className={styles.lines}>
      <span className={styles.first}>
        <span className={clsx(styles.name, state === "failed" && styles.bad)}>{check.text}</span>
        <Side row={row} />
      </span>
      <span className={styles.second}>
        <span className={clsx(styles.name, check.test && styles.mono)}>
          {check.test ?? (check.untested ? tx`No test: ${check.untested}` : tx("No test is named for it yet"))}
        </span>
        {by && (
          <span className={styles.who}>
            {member && <RoleFace role={member.role} size={14} />}
            {personLabel(by, member)}
            {check.atMs ? ` ${clock(check.atMs)}` : ""}
          </span>
        )}
      </span>
    </span>
  );
}

export function TestsTree({
  detail,
  rows,
  selected,
  files,
  onPick,
}: {
  detail: TaskDetail;
  rows: readonly Row[];
  selected: string | null;
  files: Files;
  onPick: (row: Row) => void;
}) {
  const tx = useTx();
  /** The rows the person opened or closed; the others are open where something failed. */
  const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(new Map());
  const expanded = useMemo(() => {
    const open = new Set<string>();
    const visit = (row: Row) => {
      if (!row.children.length) return;
      if (turned.get(row.key) ?? stateOf(row) === "failed") open.add(row.key);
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
        getRowHeight={heightOf}
        getTooltip={(row) =>
          row.kind === "check" && row.check.atMs && row.state !== "notRun"
            ? `${row.check.text}\n${whenShort(row.check.atMs)}`
            : nameOf(row)
        }
        expanded={expanded}
        onExpandedChange={(_, row, open) => setTurned((was) => new Map(was).set(row.key, open))}
        selected={new Set(selected === null ? [] : [selected])}
        onSelectionChange={(_, row) => row && onPick(row)}
        onActivate={(row) => jump(row, files)}
        onJumpToSource={(row) => jump(row, files)}
        renderNode={(row) => (
          <span className={styles.row} data-state={stateOf(row)}>
            <StateIcon state={stateOf(row)} />
            {row.kind === "check" ? (
              <CheckLines row={row} detail={detail} />
            ) : (
              <>
                <span className={clsx(styles.name, styles.mono, stateOf(row) === "failed" && styles.bad)}>
                  {row.test.name}
                </span>
                <Side row={row} />
              </>
            )}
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
  void openPlace(files, source.place, source.run.dir);
  return true;
}
