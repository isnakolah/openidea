/** Over every page of a task: the way back, where it stands, its name, its views and where its files are. */
import clsx from "clsx";
import type { KeyboardEvent } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Button, Icon, IconButton, tooltipAttrs } from "@/ui";
import { isOpenHere } from "@/workbench/switchCheckout";
import { TaskTools } from "../place/TaskTools";
import { StatusChip, StatusGlyph } from "../shared/StatusChip";
import { copyMenu } from "./menu";
import { usePlace } from "./open";
import { currentCandidate, type TaskView } from "./places";
import { isStuck, stageOf, worksOf, type Trouble } from "./standing";
import { openTaskSubView, subViewTitle, useTaskSubViews } from "./taskViews";
import { useReadWork, useWork } from "./workSoFar";
import styles from "./TaskHeader.module.css";

/** The arrows go along the views, as in any row of tabs. */
function alongViews(e: KeyboardEvent<HTMLElement>) {
  const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
  if (!step || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
  const at = all.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  e.preventDefault();
  all[(at + step + all.length) % all.length]!.focus();
}

function Worktree({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const from = usePlace((s) => s.from);
  // Read again when the window moves to another checkout.
  useProject((s) => s.project?.root);
  const { workspace, card } = detail;
  if (workspace.state !== "ready" || !workspace.path || card.state === "planned" || card.state === "done") return null;
  const { path } = workspace;
  const name = path.split(/[\\/]/).findLast(Boolean)!;
  const branch = card.pullRequest?.source ?? workspace.branch;
  const tip = branch
    ? tx`The task works in its own worktree, ${path}, on ${branch}.`
    : tx`The task works in its own worktree, ${path}.`;
  return (
    <>
      <button
        type="button"
        className={styles.tree}
        aria-haspopup="menu"
        onClick={(e) => {
          const { left, bottom } = e.currentTarget.getBoundingClientRect();
          copyMenu(card.id, { clientX: left, clientY: bottom });
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          copyMenu(card.id, e);
        }}
        {...tooltipAttrs(tip, undefined, true)}
      >
        <Icon name="branch" size={14} />
        <span>{name}</span>
      </button>
      {from && isOpenHere(path) && (
        <Button size="small" variant="ghost" onClick={() => void executeAction("factory.task.back", { files: true })}>
          Back to Your Files
        </Button>
      )}
    </>
  );
}

export function TaskHeader({
  detail,
  factory,
  view,
  trouble,
  asks,
}: {
  detail: TaskDetail;
  factory: FactorySnapshot;
  view: TaskView;
  trouble: Trouble | null;
  asks: boolean;
}) {
  const tx = useTx();
  const views = useTaskSubViews();
  const { card } = detail;
  const stage = stageOf(detail);
  useReadWork(detail);
  // The number beside "Changes" follows it.
  useWork(detail);
  // A view that has nothing to show yet has no tab, but for the one that is open.
  const tried = !!currentCandidate(detail) && worksOf(detail).some((w) => w.state !== "notRun");
  const shown = views.flatMap((v) => {
    const count = v.count?.(detail, factory) ?? null;
    return v.id === view || (count !== null && (v.id !== "checks" || tried)) ? [{ ...v, count }] : [];
  });
  return (
    <header className={styles.header}>
      <IconButton
        icon="chevron-left"
        action="factory.task.back"
        title={view === "place" ? undefined : tx`Back to #${card.id}`}
      />
      {isStuck(trouble) && !asks ? (
        <span className={styles.stuck} {...tooltipAttrs(tx("Nobody goes on with it"))}>
          <StatusGlyph state={stage} stands />
          {tx("Stuck")}
        </span>
      ) : (
        <StatusChip state={stage} needsYou={asks} failed={worksOf(detail).some((w) => w.state === "failed")} />
      )}
      <span className={styles.id}>#{card.id}</span>
      <h1>{card.title}</h1>
      {shown.length > 0 && (
        <nav className={styles.views} aria-label={tx("Views of the task")} onKeyDown={alongViews}>
          {shown.map((v) => {
            const on = v.id === view;
            const title = subViewTitle(v.id);
            return (
              <button
                key={v.id}
                type="button"
                aria-pressed={on}
                onClick={() => void openTaskSubView(card.id, on ? null : v.id)}
                {...tooltipAttrs(on ? tx("Back to the task") : tx`Open ${title}`, undefined, true)}
              >
                {title}
                {v.count !== null && <small className={clsx(v.failed?.(detail) && styles.failed)}>{v.count}</small>}
              </button>
            );
          })}
        </nav>
      )}
      <Worktree detail={detail} />
      <TaskTools task={card.id} size="normal" />
    </header>
  );
}
