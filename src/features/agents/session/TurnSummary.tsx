import { useTx } from "@/platform/i18n";
import { basename } from "@/platform/project";
import { Button, Icon, IconButton } from "@/ui";
import clsx from "clsx";
import { formatDuration } from "../conversation";
import type { FileChange, TurnReport } from "../timeline";
import { openChangeDiff, openTaskChanges } from "./ChangesTab";
import { commandTitle, type RowTask } from "./shared";
import styles from "./TurnSummary.module.css";

/** Files listed on the card; the rest are a click away in the task's changes. */
const SHOWN_FILES = 3;

const CHANGE_LABEL: Record<FileChange, string> = {
  added: "Added",
  modified: "Modified",
  deleted: "Deleted",
};

/** A path relative to the task's folder, split so the folder gives way before the file name. */
function pathParts(cwd: string, path: string): { dir: string; name: string } {
  const rel = path.startsWith(`${cwd}/`) ? path.slice(cwd.length + 1) : path;
  const name = basename(rel);
  return { dir: rel.slice(0, rel.length - name.length), name };
}

/**
 * The end of the latest finished turn: how long it took, the files it changed, the builds and
 * tests it ran, and what to do next (review, roll back, fork).
 */
export function TurnSummary({
  task,
  report,
  turn,
  canRollBack,
  canFork,
}: {
  task: RowTask;
  report: TurnReport;
  /** The turn's number, for rolling it back and forking after it. */
  turn: number;
  canRollBack: boolean;
  canFork: boolean;
}) {
  const tx = useTx();
  const { files, checks } = report;
  const shown = files.slice(0, SHOWN_FILES);
  const more = files.length - shown.length;
  const tested = checks.some((c) => c.kind === "test");
  return (
    // `Stream` fades the card in when the turn finishes while it shows.
    <div className={styles.row} data-turn-summary="">
      <section className={styles.card} aria-label={tx("Turn summary")}>
        <div className={styles.head}>
          <Icon name="check" size={14} className={styles.done} />
          <span className={styles.title}>
            {report.tookMs != null ? tx`Finished in ${formatDuration(report.tookMs)}` : tx("Finished")}
          </span>
          {files.length > 0 && (
            <span className={styles.totals}>
              {files.length === 1 ? tx("1 file") : tx`${files.length} files`}{" "}
              <span className={styles.added}>+{report.added}</span>{" "}
              <span className={styles.removed}>−{report.removed}</span>
            </span>
          )}
        </div>
        {files.length > 0 && (
          <div className={styles.files}>
            {shown.map((f) => {
              const { dir, name } = pathParts(task.cwd, f.path);
              return (
                <button
                  key={f.path}
                  type="button"
                  className={styles.file}
                  title={f.path}
                  onClick={() => void openChangeDiff(task, f.path, "turn")}
                >
                  <span
                    className={clsx(styles.dot, styles[f.change])}
                    role="img"
                    aria-label={tx(CHANGE_LABEL[f.change])}
                  />
                  <span className={styles.path}>
                    {dir && <span className={styles.dir}>{dir}</span>}
                    <span className={styles.name}>{name}</span>
                  </span>
                  <span className={styles.counts}>
                    {f.added > 0 && <span className={styles.added}>+{f.added}</span>}
                    {f.removed > 0 && <span className={styles.removed}>−{f.removed}</span>}
                  </span>
                </button>
              );
            })}
            {more > 0 && (
              <button type="button" className={clsx(styles.file, styles.more)} onClick={() => openTaskChanges(task.id)}>
                {more === 1 ? tx("1 more file") : tx`${more} more files`}
              </button>
            )}
          </div>
        )}
        {(checks.length > 0 || (files.length > 0 && !tested)) && (
          <ul className={styles.checks} aria-label={tx("Checks")}>
            {checks.map((c) => (
              <li key={c.command} className={styles.check}>
                <Icon
                  name={c.passed ? "check" : "error"}
                  size={12}
                  className={c.passed ? styles.done : styles.failed}
                />
                <code className={styles.command} title={c.command}>
                  {commandTitle(task, c.command).title}
                </code>
                <span className={styles.result}>{c.passed ? tx("passed") : tx("failed")}</span>
              </li>
            ))}
            {files.length > 0 && !tested && (
              <li className={styles.check}>
                <Icon name="info" size={12} className={styles.muted} />
                <span className={styles.result}>{tx("No tests were run")}</span>
              </li>
            )}
          </ul>
        )}
        {(files.length > 0 || canRollBack || canFork) && (
          <div className={styles.actions}>
            {files.length > 0 && (
              <Button variant="primary" onClick={() => openTaskChanges(task.id)}>
                Review Changes
              </Button>
            )}
            <span className={styles.spacer} />
            {canRollBack && (
              <IconButton
                icon="diff-revert"
                iconSize={14}
                title="Roll Back This Turn"
                action="agents.rollBackToMessage"
                actionArg={{ task: task.id, turn }}
              />
            )}
            {canFork && (
              <IconButton
                icon="branch"
                iconSize={14}
                title="Fork"
                action="agents.forkReply"
                actionArg={{ task: task.id, turn }}
              />
            )}
          </div>
        )}
      </section>
    </div>
  );
}
