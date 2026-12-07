/**
 * The Agent panel's header while a conversation is docked: back to the Work view, the work
 * item and session title (opens Switch Work Item), New Task and Hide. What the session has done
 * so far (time, context, changes) is in the status line under its composer, not repeated here.
 */
import { useMemo, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { Icon, IconButton, tooltipAttrs } from "@/ui";
import { toolWindowService } from "@/workbench/contributions";
import { TOOL_WINDOW } from "./model";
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
