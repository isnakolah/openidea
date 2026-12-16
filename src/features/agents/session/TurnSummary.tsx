import { useTx } from "@/platform/i18n";
import { basename } from "@/platform/project";
import { executeAction } from "@/platform/actions";
import { Icon } from "@/ui";
import { ReportLine, TextButtons } from "@/workbench/ChatCard";
import clsx from "clsx";
import type { FileChange, TurnReport } from "../timeline";
import { openTurnDiffs } from "./ChangesTab";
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
 * The end of the latest finished turn, a line each: the builds and tests it ran (open when one
 * failed) and the files it changed, with what to do next inside (review, roll back). Its time and
 * Fork are on the reply's own line above. Review opens the listed files' diffs against the turn's start, whatever the Changes
 * tab shows.
 */
export function TurnSummary({
  task,
  report,
  turn,
  canRollBack,
}: {
  task: RowTask;
  report: TurnReport;
  /** The turn's number, for rolling it back and forking after it. */
  turn: number;
  canRollBack: boolean;
}) {
  const tx = useTx();
  const { files, checks } = report;
  const shown = files.slice(0, SHOWN_FILES);
  const more = files.length - shown.length;
  const tested = checks.some((c) => c.kind === "test");
  const failed = checks.filter((c) => !c.passed).length;
  const review = (at: number) =>
    void openTurnDiffs(
      task,
      files.map((f) => ({ path: f.path, kind: f.change })),
      at,
    );
  return (
    // `Stream` fades the lines in when the turn finishes while it shows.
    <div className={styles.row} data-turn-summary="">
      <section className={styles.lines} aria-label={tx("Turn summary")}>
        {checks.length > 0 && (
          <ReportLine
            title={
              failed
                ? tx`${failed} of ${checks.length} checks failed`
                : checks.length === 1
                  ? tx("1 check passed")
                  : tx`${checks.length} checks passed`
            }
            tone={failed ? "bad" : "good"}
            defaultOpen={failed > 0}
          >
            <ul className={styles.checkList} aria-label={tx("Checks")}>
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
            </ul>
          </ReportLine>
        )}
        {files.length > 0 && (
          <ReportLine
            title={files.length === 1 ? tx("Changed 1 file") : tx`Changed ${files.length} files`}
            icon="edit"
            figure={
              <>
                <span className={styles.added}>+{report.added}</span>{" "}
                <span className={styles.removed}>−{report.removed}</span>
              </>
            }
          >
            <div className={styles.files}>
              {shown.map((f, at) => {
                const { dir, name } = pathParts(task.cwd, f.path);
                return (
                  <button key={f.path} type="button" className={styles.file} title={f.path} onClick={() => review(at)}>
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
                <button type="button" className={clsx(styles.file, styles.more)} onClick={() => review(SHOWN_FILES)}>
                  {more === 1 ? tx("1 more file") : tx`${more} more files`}
                </button>
              )}
            </div>
            {!tested && <span className={styles.note}>{tx("No tests were run")}</span>}
            <TextButtons
              buttons={[
                {
                  id: "review",
                  label: tx("Review Changes"),
                  kind: "link",
                  run: () => review(0),
                },
                ...(canRollBack
                  ? [
                      {
                        id: "rollBack",
                        label: tx("Roll Back This Turn"),
                        kind: "link" as const,
                        run: () =>
                          void executeAction("agents.rollBackToMessage", {
                            task: task.id,
                            turn,
                          }),
                      },
                    ]
                  : []),
              ]}
            />
          </ReportLine>
        )}
      </section>
    </div>
  );
}
