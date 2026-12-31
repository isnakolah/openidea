/**
 * The top row of the message box: how far the agent's plan is, what it changed, and Review. The
 * plan and the files open under it. Review goes through the files one by one; with more than one,
 * those already opened are checked off. Files the agent edited that no longer show as changes
 * (committed, or their checkpoint expired) have an item and a list of their own.
 */
import type { AgentChange, AgentCommit, AgentEntry, AgentRecordedChange, AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { basename, useProject } from "@/platform/project";
import { fileIconName, Icon, IconButton } from "@/ui";
import { editorService } from "@/workbench/contributions";
import clsx from "clsx";
import { useMemo, useState } from "react";
import { acceptTaskFile, openChangeDiff, openRecordedChangeDiff, rollbackTaskFile } from "./ChangesTab";
import { ReviewCount } from "../review/ReviewCount";
import { PlanBars, PlanSteps } from "./PlanSteps";
import { changeSignature, editCounts, markReviewed, useReviewed } from "./reviewed";
import styles from "./Shelf.module.css";
import { isReadOnlyChange } from "../worktreePath";

const NONE: ReadonlyMap<string, string> = new Map();
const NO_RECORDED: readonly AgentRecordedChange[] = [];

export function Shelf({
  task,
  entries,
  changes,
  recorded = NO_RECORDED,
  commits,
  onOpenChanges,
}: {
  task: AgentTask;
  entries: AgentEntry[] | null;
  changes: readonly AgentChange[];
  /** Edits of the task's history that `changes` and `commits` don't list. */
  recorded?: readonly AgentRecordedChange[];
  commits: readonly AgentCommit[];
  onOpenChanges: () => void;
}) {
  const tx = useTx();
  const projectRoot = useProject((s) => s.project?.root ?? null);
  const [drawer, setDrawer] = useState<"plan" | "files" | "recorded" | null>(null);
  const reviewed = useReviewed((s) => s.byTask.get(task.id) ?? NONE);
  const edits = useMemo(() => editCounts(entries), [entries]);
  const paths = useMemo(() => new Set([...changes, ...recorded].map((c) => c.path)), [changes, recorded]);
  const plan = entries?.findLast((e): e is Extract<AgentEntry, { type: "plan" }> => e.type === "plan");
  const steps = plan?.items ?? [];
  const done = steps.filter((i) => i.status === "completed").length;
  const planned = steps.length > 0 && done < steps.length;
  if (!planned && !changes.length && !commits.length && !recorded.length) return null;

  const step = Math.min(done + 1, steps.length);
  const now = steps.find((i) => i.status === "in_progress")?.content;
  const added = changes.reduce((n, c) => n + c.added, 0);
  const removed = changes.reduce((n, c) => n + c.removed, 0);
  const seen = (c: AgentChange) => reviewed.get(c.path) === changeSignature(c, edits);
  const left = changes.filter((c) => !seen(c));
  const total = changes.length;
  const seenCount = total - left.length;
  const tracked = total > 1;
  const open =
    (drawer === "plan" && planned) ||
    (drawer === "files" && changes.length > 0) ||
    (drawer === "recorded" && recorded.length > 0)
      ? drawer
      : null;
  const recordedAdded = recorded.reduce((n, c) => n + c.added, 0);
  const recordedRemoved = recorded.reduce((n, c) => n + c.removed, 0);
  const openFile = (c: AgentChange) => {
    markReviewed(task.id, c.path, changeSignature(c, edits));
    void openChangeDiff(task, c.path);
  };
  const review = () => {
    const next = left[0] ?? changes[0];
    if (next) openFile(next);
    else onOpenChanges();
  };
  const started = tracked && left.length > 0 && left.length < changes.length;
  const filesLabel =
    changes.length === 1
      ? tx("1 changed file")
      : tx("{count} changed files").replace("{count}", String(changes.length));
  return (
    <div className={styles.shelf}>
      <div className={styles.row}>
        {planned && (
          <button
            type="button"
            className={clsx(styles.item, styles.plan)}
            aria-expanded={open === "plan"}
            title={now ?? tx("Plan")}
            onClick={() => setDrawer(open === "plan" ? null : "plan")}
          >
            <PlanBars items={steps} />
            <span className={styles.label}>{tx`Step ${step} of ${steps.length}`}</span>
            <span className={styles.short} aria-hidden="true">
              {step}/{steps.length}
            </span>
          </button>
        )}
        <span className={styles.spacer} />
        {commits.length > 0 && (
          <button type="button" className={styles.item} onClick={onOpenChanges}>
            <Icon name="commit" size={12} />
            {commits.length === 1 ? tx("1 commit") : tx("{count} commits").replace("{count}", String(commits.length))}
          </button>
        )}
        {changes.length > 0 && (
          <button
            type="button"
            className={styles.item}
            aria-expanded={open === "files"}
            aria-label={filesLabel}
            title={filesLabel}
            onClick={() => setDrawer(open === "files" ? null : "files")}
          >
            {changes.length === 1 ? tx("1 file") : tx`${changes.length} files`}
            <span className={styles.counts}>
              {added > 0 && <span className={styles.added}>+{added}</span>}
              {removed > 0 && <span className={styles.removed}>−{removed}</span>}
            </span>
          </button>
        )}
        {recorded.length > 0 && (
          <button
            type="button"
            className={styles.item}
            aria-expanded={open === "recorded"}
            onClick={() => setDrawer(open === "recorded" ? null : "recorded")}
          >
            {recorded.length === 1
              ? tx("1 edited file")
              : tx("{count} edited files").replace("{count}", String(recorded.length))}
            <span className={styles.counts}>
              {recordedAdded > 0 && <span className={styles.added}>+{recordedAdded}</span>}
              {recordedRemoved > 0 && <span className={styles.removed}>−{recordedRemoved}</span>}
            </span>
          </button>
        )}
        {recorded.length > 0 && !changes.length && !commits.length && task.expiredCheckpoints?.baseline && (
          <IconButton
            size="small"
            icon="revert"
            title="File rollback is unavailable because this checkpoint expired."
            disabled
          />
        )}
        <ReviewCount paths={paths} className={styles.item} />
        {(changes.length > 0 || commits.length > 0 || recorded.length > 0) && (
          <button type="button" className={clsx(styles.item, styles.review)} onClick={review}>
            {started ? tx("Next File") : tx("Review")}
          </button>
        )}
      </div>
      {open === "plan" && (
        <div className={styles.drawer}>
          <PlanSteps items={steps} />
        </div>
      )}
      {open === "recorded" && (
        <div className={styles.drawer}>
          {recorded.map((c) => {
            const rel = c.relPath || c.path;
            const name = basename(rel);
            const dir = rel.slice(0, Math.max(0, rel.length - name.length - 1));
            const openFile = () => void editorService().openFile(c.path, { focus: true });
            const openBefore = () => void openRecordedChangeDiff(task, c.path);
            return (
              <div key={c.path} className={styles.file}>
                <button
                  type="button"
                  className={styles.fileMain}
                  title={rel}
                  onClick={c.hasBefore ? openBefore : openFile}
                >
                  <Icon name={fileIconName(name, c.path)} size={13} />
                  <span className={styles.name}>{name}</span>
                  <span className={styles.dir}>{dir}</span>
                  <span className={styles.counts}>
                    {c.added > 0 && <span className={styles.added}>+{c.added}</span>}
                    {c.removed > 0 && <span className={styles.removed}>−{c.removed}</span>}
                  </span>
                </button>
                <span className={styles.fileActions}>
                  {c.hasBefore ? (
                    <IconButton size="small" icon="history" title="View Before Task" onClick={openBefore} />
                  ) : (
                    <IconButton size="small" icon="file" title="Open File" onClick={openFile} />
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {open === "files" && (
        <div className={styles.drawer}>
          {changes.map((c) => {
            const rel = c.relPath || c.path;
            const name = basename(rel);
            const dir = rel.slice(0, Math.max(0, rel.length - name.length - 1));
            return (
              <div key={c.path} className={styles.file}>
                <button type="button" className={styles.fileMain} title={rel} onClick={() => openFile(c)}>
                  {tracked && seen(c) ? (
                    <span className={styles.seen} role="img" aria-label={tx("Reviewed")}>
                      <Icon name="check" size={13} />
                    </span>
                  ) : (
                    <Icon name={fileIconName(name, c.path)} size={13} />
                  )}
                  <span className={styles.name}>{name}</span>
                  <span className={styles.dir}>{dir}</span>
                  <span className={styles.counts}>
                    {c.added > 0 && <span className={styles.added}>+{c.added}</span>}
                    {c.removed > 0 && <span className={styles.removed}>−{c.removed}</span>}
                  </span>
                </button>
                <span className={styles.fileActions}>
                  {task.isolation === "worktree" && (
                    <IconButton
                      size="small"
                      icon="check"
                      title="Accept Changes"
                      onClick={() => void acceptTaskFile(task, c.relPath)}
                    />
                  )}
                  {!isReadOnlyChange(task, c, projectRoot) && (
                    <IconButton
                      size="small"
                      icon="revert"
                      title={
                        task.expiredCheckpoints?.baseline
                          ? "File rollback is unavailable because this checkpoint expired."
                          : "Rollback Changes"
                      }
                      disabled={task.expiredCheckpoints?.baseline}
                      onClick={() => void rollbackTaskFile(task, c.relPath)}
                    />
                  )}
                </span>
              </div>
            );
          })}
          <div className={styles.foot}>
            <span>{tracked && tx`${seenCount} of ${total} reviewed`}</span>
            <button type="button" className={styles.link} onClick={onOpenChanges}>
              {tx("All changes")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
