/**
 * The Agents panel's header while a conversation is docked, shown in the tool window's own
 * header row: back to the list and the session's name, which opens the "This session" menu.
 * Switching sessions is the title bar's session widget, not this header.
 */
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { AgentTask } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { Icon, IconButton, Menu, type MenuItem } from "@/ui";
import { canForkTask, isBusy } from "./model";
import { showSessionInfo } from "./session/sessionInfo";
import { useWorkflowTitle } from "./session/useWorkflowTitle";
import { showTaskList } from "./store";
import styles from "./PanelHeader.module.css";

export function PanelHeader({
  task,
  onTitlePointerDown,
}: {
  task: AgentTask;
  /** Dragging the title moves the conversation to the editor. */
  onTitlePointerDown?: (e: ReactPointerEvent<HTMLElement>) => void;
}) {
  const tx = useTx();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const title = useWorkflowTitle(task);
  const items: MenuItem[] = [
    { kind: "action", action: "agents.renameTask", arg: task.id, label: "Rename…", icon: null },
    { label: "Session Info", run: () => showSessionInfo(task.id) },
    { kind: "action", action: "agents.copyTaskLink", arg: task.id, label: "Copy Session Link", icon: null },
    { kind: "separator" },
    {
      kind: "action",
      action: "agents.forkTask",
      arg: task.id,
      label: "Fork into New Session",
      icon: null,
      disabled: !canForkTask(task),
    },
    {
      kind: "action",
      action: "agents.mergeBack",
      arg: task.id,
      label: "Merge Back…",
      icon: null,
      disabled: task.isolation !== "worktree" || !task.branch || isBusy(task.status),
    },
    {
      kind: "action",
      action: "agents.removeWorktree",
      arg: task.id,
      label: "Remove Worktree…",
      icon: null,
      disabled: task.isolation !== "worktree" || isBusy(task.status),
    },
    { kind: "separator" },
    {
      label: "Stop",
      danger: true,
      shortcut: shortcutLabel("agents.stopTask"),
      disabled: !isBusy(task.status),
      run: () => void executeAction("agents.stopTask", task.id),
    },
  ];
  return (
    <div className={styles.header}>
      <IconButton icon="chevron-left" title="Back" onClick={showTaskList} />
      <button
        ref={anchor}
        type="button"
        className={styles.switch}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tx`Session actions: ${title}`}
        title={title}
        onPointerDown={onTitlePointerDown}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={styles.title}>{title}</span>
        <Icon name="chevron-down" size={12} />
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        title="This session"
        items={items}
        aria-label={tx("Session actions")}
      />
    </div>
  );
}
