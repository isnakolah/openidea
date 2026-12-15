/**
 * The title bar's session control: the name of the session this window is in, which never
 * changes for news and never changes the control's width. Its icon is that session's own state; the widget tints green with a count
 * when another session finishes and orange when one needs the user. It and + open Sessions.
 */
import clsx from "clsx";
import type { AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { BarButton, Icon, IconButton, ToolbarGroup, ToolbarGroupDivider, ToolbarGroupName } from "@/ui";
import { useChromeIconSize } from "@/ui/density";
import { providerIcon } from "../model";
import { useWorkflowTitle } from "../session/useWorkflowTitle";
import { useAgents } from "../store";
import { pendingRequest } from "../workItems";
import { useAttention, useAwaiting } from "./attention";
import { StateMark } from "./SessionRow";
import { rowKind } from "./sessionsModel";
import { openSessions, useSessionsUi, useWorkStatusSync } from "./sessionsState";
import styles from "./SessionWidget.module.css";

export function SessionWidget() {
  const tx = useTx();
  const iconSize = useChromeIconSize();
  useWorkStatusSync();
  const tasks = useAgents((s) => s.tasks);
  const entries = useAgents((s) => s.entries);
  const provider = useAgents((s) => s.providers.find((p) => p.id === s.draft.provider) ?? s.providers[0]);
  const status = useSessionsUi((s) => s.status);
  const open = useSessionsUi((s) => s.open);
  // The count is every session dotted in Sessions' list, so it always points at those chats.
  const { needs, finished, ids, current: currentId } = useAttention();
  const current = currentId ? tasks.get(currentId) : undefined;
  const tone = needs.length ? "needs" : finished.length ? "finished" : null;
  const count = ids.size;
  // The session this window is in waits on a commit or push it prepared: its mark says so, and the tooltip what to press.
  const awaits = useAwaiting(current?.id);
  const kind = current
    ? rowKind(current, status.get(current.id), !!pendingRequest(entries.get(current.id)) || !!awaits)
    : null;
  const titled = useWorkflowTitle(current);
  const name = current ? titled : tx("Sessions");
  const ownWait =
    awaits === "commit"
      ? tx("Waiting for you · press Commit in the Commit window")
      : awaits === "push"
        ? tx("Waiting for you · press Push in the Push dialog")
        : null;
  const needsText = needs.length === 1 ? tx("1 session needs you") : tx`${needs.length} sessions need you`;
  const finishedText = finished.length === 1 ? tx("1 session finished") : tx`${finished.length} sessions finished`;
  const news =
    [ownWait, needs.length ? needsText : null, finished.length ? finishedText : null].filter(Boolean).join(" · ") ||
    null;
  const label = news ? `${tx("Switch Session")}. ${news}` : tx("Switch Session");
  // The top dotted row: Sessions lists each group newest first.
  const first = (newest(needs) ?? newest(finished))?.id ?? null;
  return (
    <ToolbarGroup aria-label="Session" className={clsx(tone && styles[tone])}>
      <BarButton
        variant="title"
        className={styles.widget}
        data-toolbar-icon-dropdown=""
        tooltip={news ? `${name} · ${news}` : name}
        shortcut={shortcutLabel("agents.switchWorkItem")}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => openSessions(first)}
      >
        <span className={styles.icon}>
          {kind ? (
            <StateMark kind={kind} />
          ) : (
            <Icon name={provider ? providerIcon(provider.id, provider.base) : "toolwindow-agents"} size={iconSize} />
          )}
        </span>
        <ToolbarGroupName>{name}</ToolbarGroupName>
        <Icon name="chevron-down" size={12} className={styles.chevron} />
      </BarButton>
      <ToolbarGroupDivider />
      <IconButton
        icon="plus"
        className={styles.plus}
        title="New Session"
        shortcut={shortcutLabel("agents.newTask")}
        aria-haspopup="dialog"
        onClick={() => openSessions()}
      />
      {count > 0 && (
        <span className={styles.badge} aria-hidden="true">
          {count}
        </span>
      )}
    </ToolbarGroup>
  );
}

const newest = (tasks: readonly AgentTask[]) =>
  tasks.reduce<AgentTask | undefined>((a, t) => (!a || (t.updatedMs ?? 0) > (a.updatedMs ?? 0) ? t : a), undefined);
