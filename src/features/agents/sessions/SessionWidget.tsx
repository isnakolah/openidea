/**
 * The title bar's session control: the name of the session this window is in, which never
 * changes for news and never changes the control's width; then the sessions you were in last, as
 * small state buttons (SessionButtons) that carry their news; then +. The name and + open Sessions.
 */
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { BarButton, Icon, IconButton, ToolbarGroup, ToolbarGroupDivider, ToolbarGroupName } from "@/ui";
import { useChromeIconSize } from "@/ui/density";
import { providerIcon } from "../model";
import { useWorkflowTitle } from "../session/useWorkflowTitle";
import { useAgents } from "../store";
import { pendingRequest } from "../workItems";
import { useAwaiting, useCurrentSession } from "./attention";
import { SessionButtons } from "./SessionButtons";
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
  const currentId = useCurrentSession();
  const current = currentId ? tasks.get(currentId) : undefined;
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
  const label = ownWait ? `${tx("Switch Session")}. ${ownWait}` : tx("Switch Session");
  return (
    <ToolbarGroup aria-label="Session">
      <BarButton
        variant="title"
        className={styles.widget}
        data-toolbar-icon-dropdown=""
        tooltip={ownWait ? `${name} · ${ownWait}` : name}
        shortcut={shortcutLabel("agents.switchWorkItem")}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => openSessions(current?.id ?? null)}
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
      <SessionButtons />
      <ToolbarGroupDivider />
      <IconButton
        icon="plus"
        className={styles.plus}
        title="New Session"
        shortcut={shortcutLabel("agents.newTask")}
        aria-haspopup="dialog"
        onClick={() => openSessions()}
      />
    </ToolbarGroup>
  );
}
