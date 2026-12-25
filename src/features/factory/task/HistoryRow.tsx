/** One line of a task's history: what happened, who did it and when. */
import clsx from "clsx";
import { memo, useId, useState } from "react";
import { Fold, Icon, tooltipAttrs } from "@/ui";
import { isFollowable } from "../follow/rows";
import { FollowButton } from "../shared/FollowButton";
import { clock } from "../shared/format";
import { useFactory } from "../store";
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

/** Where the task changed hands: it went on, or it was sent back. */
const isHandOver = ({ id, kind }: HistoryLine) => kind === "status" || id.startsWith("back:");

/** The work as it was when the task changed hands. */
function FollowThen({ task, line }: { task: number; line: HistoryLine }) {
  const followable = useFactory(({ factory }) => {
    const card = factory?.cards.find((c) => c.id === task);
    return !!factory && !!card && isFollowable(factory, card);
  });
  if (!followable) return null;
  return (
    <FollowButton
      to={{ task, atMs: line.atMs }}
      called={line.text.replaceAll(/[*`]/g, "")}
      iconSize={14}
      className={clsx(styles.again, styles.then)}
    />
  );
}

export const HistoryRow = memo(function HistoryRow({
  line,
  task,
}: {
  line: HistoryLine;
  /** The team's task it is about; a ticket of its own has none. */
  task?: number | undefined;
}) {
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
      {task !== undefined && isHandOver(line) && <FollowThen task={task} line={line} />}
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
