/** One line of a task's history: what happened, who did it and when. */
import clsx from "clsx";
import { memo, useId, useState } from "react";
import { Fold, Icon, tooltipAttrs } from "@/ui";
import { clock } from "../shared/format";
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
          {p.who && <span className={styles.by}>{p.who}</span>}
          <time>{clock(p.atMs)}</time>
        </li>
      ))}
    </ul>
  );
}

export const HistoryRow = memo(function HistoryRow({ line }: { line: HistoryLine }) {
  const [unfolded, setUnfolded] = useState(false);
  const parts = useId();
  const words = <HistoryWords line={line} />;
  const own = (
    <div className={styles.history} data-kind={line.kind}>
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
