/**
 * The Agent panel's header while a conversation is docked: back to the Work view, the work
 * item and session title (opens Switch Work Item), New Task and Hide; under it the metrics
 * strip of the session shown (§19): time working, context, cost and changes.
 */
import { useMemo, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import clsx from "clsx";
import type { AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { useProject } from "@/platform/project";
import { Icon, IconButton, tooltipAttrs } from "@/ui";
import { editorService, toolWindowService } from "@/workbench/contributions";
import { costLabel, meterTone, usageLabel } from "./composerModel";
import { formatDuration } from "./conversation";
import { CHANGES_KIND, TOOL_WINDOW, changesKey } from "./model";
import { useNow } from "./session/shared";
import { showTaskList, useAgents } from "./store";
import { openSwitcher, useWorkItemUi, useWorkItems } from "./workItemState";
import { itemOfTask, sessionState } from "./workItems";
import { SessionStateMark } from "./WorkView";
import styles from "./PanelHeader.module.css";

const SWITCH_ACTION = "agents.switchWorkItem";

export function PanelHeader({
  task,
  onTitlePointerDown,
  children,
}: {
  task: AgentTask;
  /** Dragging the title moves the conversation to the editor. */
  onTitlePointerDown?: (e: ReactPointerEvent<HTMLElement>) => void;
  /** Extra buttons before New Task (session history). */
  children?: ReactNode;
}) {
  const tx = useTx();
  const items = useWorkItems();
  const item = itemOfTask(items, task.id);
  const tasks = useAgents((s) => s.tasks);
  const othersRunning = useMemo(
    () =>
      [...tasks.values()].filter((t) => t.id !== task.id && (t.status === "running" || t.status === "starting")).length,
    [tasks, task.id],
  );
  const switchRef = useRef<HTMLButtonElement>(null);
  const switcherOpen = useWorkItemUi((s) => s.switcher.open);
  const key = item?.key ?? "";
  const title = task.title;
  return (
    <div className={styles.header}>
      <IconButton icon="chevron-left" title="Back" onClick={showTaskList} />
      <button
        ref={switchRef}
        type="button"
        className={styles.switch}
        aria-haspopup="dialog"
        aria-expanded={switcherOpen}
        aria-label={key ? tx`Switch Work Item: ${key} ${title}` : tx`Switch Work Item: ${title}`}
        {...tooltipAttrs(tx("Switch Work Item"), shortcutLabel(SWITCH_ACTION))}
        onPointerDown={onTitlePointerDown}
        onClick={() => openSwitcher(switchRef.current)}
      >
        {key && <span className={styles.key}>{key}</span>}
        <span className={styles.title}>{title}</span>
        <Icon name="chevron-down" size={12} />
      </button>
      <SessionStateMark state={sessionState(task, item)} compact />
      <span className={styles.spacer} />
      {othersRunning > 0 && (
        <button type="button" className={styles.others} onClick={showTaskList}>
          {othersRunning === 1 ? tx("1 other running") : tx`${othersRunning} others running`}
        </button>
      )}
      {children}
      <IconButton icon="plus" action="agents.newTask" />
      <IconButton icon="minus" title="Hide" onClick={() => toolWindowService().hide(TOOL_WINDOW)} />
    </div>
  );
}

/** Time working, context, cost and changes of the session shown; each with its one threshold. */
export function MetricsStrip({ task }: { task: AgentTask }) {
  const tx = useTx();
  const show = useProject((s) => s.settings?.agents);
  const entries = useAgents((s) => s.entries.get(task.id));
  const changes = useAgents((s) => s.changes.get(task.id));
  const running = task.status === "running" || task.status === "starting";
  const turnStarted = useMemo(() => {
    if (!running || !entries) return null;
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i]!;
      if (e.type === "user") return e.sentMs != null && !e.doneMs ? e.sentMs : null;
    }
    return null;
  }, [entries, running]);
  const usage = show?.showContextUsage !== false && task.usage && task.usage.size > 0 ? task.usage : null;
  const context = usage ? usageLabel(usage) : null;
  const percent = context?.percent ?? 0;
  const tone = context ? meterTone(percent) : undefined;
  const cost = show?.showCost === true ? (task.usage?.cost ?? null) : null;
  const added = changes?.reduce((n, c) => n + c.added, 0) ?? 0;
  const removed = changes?.reduce((n, c) => n + c.removed, 0) ?? 0;
  const count = changes?.length ?? 0;
  const waiting = task.status === "needsInput";
  if (!waiting && turnStarted == null && !context && !cost && !changes?.length) return null;
  return (
    <div className={styles.metrics} role="group" aria-label={tx("Session metrics")}>
      {waiting && (
        <span className={clsx(styles.metric, styles.warning)}>
          <Icon name="warning" size={13} />
          {tx("Waiting for you")}
        </span>
      )}
      {turnStarted != null && <Elapsed since={turnStarted} />}
      {context && (
        <span
          className={clsx(styles.metric, tone === "danger" && styles.danger, tone === "warning" && styles.warning)}
          title={context.detail}
        >
          {tx`${percent}% context`}
          <span className={styles.bar} aria-hidden>
            <span className={styles.fill} style={{ width: `${percent}%` }} />
          </span>
        </span>
      )}
      {cost && (
        <span className={styles.metric} title={tx("Cost")}>
          {costLabel(cost)}
        </span>
      )}
      {!!changes?.length && (
        <button
          type="button"
          className={clsx(styles.metric, styles.changes)}
          {...tooltipAttrs(tx("Show Changes"))}
          onClick={() =>
            void editorService().openInput(
              { kind: CHANGES_KIND, key: changesKey(task.id), data: { task: task.id } },
              { focus: true },
            )
          }
        >
          {count === 1 ? tx("1 file") : tx`${count} files`}
          <span className={styles.added}>+{added}</span>
          <span className={styles.removed}>−{removed}</span>
        </button>
      )}
    </div>
  );
}

function Elapsed({ since }: { since: number }) {
  const tx = useTx();
  const now = useNow(1000);
  return (
    <span className={styles.metric} title={tx("Time working")}>
      {formatDuration(Math.max(0, now - since))}
    </span>
  );
}
