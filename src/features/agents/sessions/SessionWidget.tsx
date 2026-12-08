/**
 * The title bar's session widget: the name of the session this window is in, which never
 * changes for news. Its icon is that session's own state; the widget tints green with a count
 * when another session finishes and orange when one needs the user. It and + open Sessions.
 */
import clsx from "clsx";
import { useMemo } from "react";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { useProject } from "@/platform/project";
import { BarButton, Icon, IconButton } from "@/ui";
import { useChromeIconSize } from "@/ui/density";
import { providerIcon, taskDisplayTitle } from "../model";
import { useAgents } from "../store";
import { useWorkItems } from "../workItemState";
import { currentWorkItem, pendingRequest } from "../workItems";
import { StateMark } from "./SessionRow";
import { rowKind } from "./sessionsModel";
import { openSessions, useSessionsUi, useWorkStatusSync } from "./sessionsState";
import styles from "./SessionWidget.module.css";

export function SessionWidget() {
  const tx = useTx();
  const iconSize = useChromeIconSize();
  useWorkStatusSync();
  const tasks = useAgents((s) => s.tasks);
  const unread = useAgents((s) => s.unread);
  const entries = useAgents((s) => s.entries);
  const docked = useAgents((s) => s.docked);
  const provider = useAgents((s) => s.providers.find((p) => p.id === s.draft.provider) ?? s.providers[0]);
  const root = useProject((s) => s.project?.root);
  const status = useSessionsUi((s) => s.status);
  const open = useSessionsUi((s) => s.open);
  const items = useWorkItems();
  const currentId = (docked && tasks.has(docked) ? docked : currentWorkItem(items, root, docked)?.tasks[0]?.id) ?? null;
  const current = currentId ? tasks.get(currentId) : undefined;
  const { needs, finished } = useMemo(() => {
    const others = [...tasks.values()].filter((t) => t.id !== currentId && t.status !== "archived");
    return {
      needs: others.filter((t) => t.status === "needsInput" || !!pendingRequest(entries.get(t.id))),
      finished: others.filter((t) => unread.has(t.id) && t.status !== "needsInput" && t.status !== "running"),
    };
  }, [tasks, entries, unread, currentId]);
  const tone = needs.length ? "needs" : finished.length ? "finished" : null;
  const count = needs.length || finished.length;
  const kind = current ? rowKind(current, status.get(current.id), !!pendingRequest(entries.get(current.id))) : null;
  const name = current ? taskDisplayTitle(current) : tx("Sessions");
  const news =
    tone === "needs"
      ? count === 1
        ? tx("1 session needs you")
        : tx`${count} sessions need you`
      : tone === "finished"
        ? count === 1
          ? tx("1 session finished")
          : tx`${count} sessions finished`
        : null;
  const label = news ? `${tx("Switch Session")}. ${news}` : tx("Switch Session");
  const first = (needs[0] ?? finished[0])?.id ?? null;
  return (
    <div className={styles.root}>
      <BarButton
        variant="title"
        className={clsx(styles.widget, tone && styles[tone])}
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
        <span className={styles.name} data-toolbar-label="">
          {name}
        </span>
        <Icon name="chevron-down" size={10} className={styles.chevron} />
        {count > 0 && (
          <span className={styles.badge} aria-hidden="true">
            {count}
          </span>
        )}
      </BarButton>
      <IconButton
        icon="plus"
        className={styles.plus}
        title="New Session"
        shortcut={shortcutLabel("agents.newTask")}
        aria-haspopup="dialog"
        onClick={() => openSessions()}
      />
    </div>
  );
}
