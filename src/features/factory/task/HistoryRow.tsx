/** One line of a task's history: what happened, who did it and when. */
import clsx from "clsx";
import { memo, useId, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { LeadChange } from "@/platform/ipc";
import { Fold, Icon, tooltipAttrs } from "@/ui";
import { clock } from "../shared/format";
import { act } from "../store";
import styles from "./Activity.module.css";
import type { HistoryKind, HistoryLine, HistoryPart } from "./historyLines";
import { HistoryWords, Marked } from "./HistoryWords";

/** For a line that brings no sign of its own. */
const SIGN: Record<HistoryKind, string> = {
  status: "arrow-right",
  jira: "ticket",
  pullRequest: "toolwindow-pull-requests",
  code: "branch",
  decision: "check",
};

/** "Linked CRT-733 (named in its title)": taking it back is called what it does. */
const LINKED = /^Linked [A-Z][A-Z0-9]*-\d/;

/** Each of the things a line counts, under it. */
function Parts({ parts }: { parts: readonly HistoryPart[] }) {
  return (
    <ul className={styles.parts}>
      {parts.map((p) => (
        <li key={p.id}>
          {p.open ? (
            <button type="button" className={styles.what} onClick={p.open} {...tooltipAttrs(p.detail, undefined, true)}>
              <Marked text={p.text} />
            </button>
          ) : (
            <span className={styles.what} {...tooltipAttrs(p.detail, undefined, true)}>
              <Marked text={p.text} />
            </span>
          )}
          <time>{clock(p.atMs)}</time>
        </li>
      ))}
    </ul>
  );
}

/** `undo`: what the line tells can still be taken back. */
export const HistoryRow = memo(function HistoryRow({ line, undo }: { line: HistoryLine; undo?: LeadChange }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const takeBack = async ({ id }: LeadChange) => {
    setBusy(true);
    const undone = await act({ type: "undoChange", change: id });
    setBusy(false);
    // The button is gone with what it took back.
    if (undone) row.current?.focus({ preventScroll: true });
  };
  const [unfolded, setUnfolded] = useState(false);
  const parts = useId();
  const words = <HistoryWords line={line} />;
  const own = (
    <div ref={row} tabIndex={-1} className={styles.history} data-kind={line.kind}>
      <span className={styles.sign} aria-hidden="true">
        {line.icon ?? <Icon name={SIGN[line.kind]} size={14} />}
      </span>
      {line.parts ? (
        <button
          type="button"
          className={clsx(styles.what, styles.counts)}
          aria-expanded={unfolded}
          aria-controls={parts}
          onClick={() => setUnfolded(!unfolded)}
        >
          {words}
          <Icon name="chevron-right" size={12} />
        </button>
      ) : line.open ? (
        <button
          type="button"
          className={styles.what}
          onClick={line.open}
          {...tooltipAttrs(line.detail, undefined, true)}
        >
          {words}
        </button>
      ) : (
        <span className={styles.what} {...tooltipAttrs(line.detail, undefined, true)}>
          {words}
        </span>
      )}
      {undo && (
        <button type="button" className={styles.link} disabled={busy} onClick={() => void takeBack(undo)}>
          {LINKED.test(undo.what) ? tx("Unlink") : tx("Undo")}
        </button>
      )}
      {line.who && <span className={styles.by}>{line.who}</span>}
      <time>{clock(line.atMs)}</time>
    </div>
  );
  if (!line.parts) return own;
  return (
    <>
      {own}
      <Fold open={unfolded} id={parts}>
        <Parts parts={line.parts} />
      </Fold>
    </>
  );
});
