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
import { StatusChip } from "../shared/StatusChip";
import { copyMenu } from "./menu";
import { usePlace } from "./open";
import type { TaskView } from "./places";
import { isStuck, stageOf, type Trouble } from "./standing";
import { openTaskSubView, SUB_VIEW_TITLES, useTaskSubViews } from "./taskViews";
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
        <Button size="small" variant="ghost" onClick={() => void executeAction("factory.task.back")}>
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
  // Before anything is made its views have nothing to show.
  const shown = card.state === "planned" && !detail.candidates.length && view === "place" ? [] : views;
  return (
    <header className={styles.header}>
      <IconButton icon="chevron-left" action="factory.task.back" />
      {isStuck(trouble) && !asks ? (
        <span className={styles.stuck}>
          <Icon name="warning" size={14} />
          {tx("Stuck")}
        </span>
      ) : (
        <StatusChip state={stageOf(detail)} needsYou={asks} />
      )}
      <span className={styles.id}>#{card.id}</span>
      <h1>{card.title}</h1>
      {shown.length > 0 && (
        <nav className={styles.views} aria-label={tx("Views of the task")} onKeyDown={alongViews}>
          {shown.map((v) => {
            const on = v.id === view;
            const title = tx(SUB_VIEW_TITLES[v.id]);
            const count = v.count?.(detail, factory) ?? null;
            return (
              <button
                key={v.id}
                type="button"
                aria-pressed={on}
                onClick={() => void openTaskSubView(card.id, on ? null : v.id)}
                {...tooltipAttrs(on ? tx("Back to the task") : tx`Open ${title}`, undefined, true)}
              >
                {title}
                {count !== null && <small className={clsx(v.failed?.(detail) && styles.failed)}>{count}</small>}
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
