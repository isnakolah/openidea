/**
 * The title bar's session control: the sessions you were in last, each in its place
 * (SessionButtons). The one this window is in shows its name there; the others are small state
 * buttons. Then +. The name and + open Sessions. Nothing changes the control's width. Who leads is
 * shown under the work, in the step line.
 */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import {
  BarButton,
  Icon,
  IconButton,
  ToolbarGroup,
  ToolbarGroupDivider,
  ToolbarGroupName,
  toolbarGroupChevron,
} from "@/ui";
import { useChromeIconSize } from "@/ui/density";
import { useSessionWork } from "@/workbench/contributions";
import { providerLogo } from "../model";
import { useWorkflowTitle } from "../session/useWorkflowTitle";
import { useAgents } from "../store";
import { pendingRequest } from "../workItems";
import { useAwaiting, useOpenSession } from "./attention";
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
  const listed = useSessionsUi((s) => s.open);
  const currentId = useOpenSession();
  const current = currentId ? tasks.get(currentId) : undefined;
  // The session this window is in waits on a commit or push it prepared: its mark says so, and the tooltip what to press.
  const awaits = useAwaiting(current?.id);
  const asks = !!useSessionWork(currentId ?? "")?.question;
  const kind = current
    ? rowKind(current, status.get(current.id), !!pendingRequest(entries.get(current.id)) || !!awaits || asks)
    : null;
  const titled = useWorkflowTitle(current);
  // A factory's session reads "Builder-1 · #42 …"; the window shows the task, not who has it.
  const at = current?.factory?.task != null ? titled.indexOf(`#${current.factory.task} `) : -1;
  const name = current ? titled.slice(Math.max(at, 0)) : tx("Sessions");
  const ownWait =
    awaits === "commit"
      ? tx("Waiting for you · press Commit in the Commit window")
      : awaits === "push"
        ? tx("Waiting for you · press Push in the Push dialog")
        : null;
  const label = ownWait ? `${tx("Switch Session")}. ${ownWait}` : tx("Switch Session");
  const open = (
    <BarButton
      variant="title"
      className={styles.widget}
      data-toolbar-icon-dropdown=""
      tooltip={ownWait ? `${name} · ${ownWait}` : name}
      shortcut={shortcutLabel("agents.switchWorkItem")}
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={listed}
      onClick={() => openSessions(current?.id ?? null)}
    >
      <span className={styles.icon}>
        {kind ? (
          <StateMark kind={kind} />
        ) : (
          <Icon name={provider ? providerLogo(provider) : "toolwindow-agents"} size={iconSize} />
        )}
      </span>
      <ToolbarGroupName>{name}</ToolbarGroupName>
      <Icon name="chevron-down" size={12} className={clsx(styles.chevron, toolbarGroupChevron)} />
    </BarButton>
  );
  return (
    <ToolbarGroup aria-label="Session" className={styles.control}>
      <SessionButtons open={open} />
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
