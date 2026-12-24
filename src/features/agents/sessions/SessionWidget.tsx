/**
 * The title bar's control for who works, while the Agents window is hidden: the picked row, whose
 * name opens the same list the window has, then one button for what needs you, one for what works,
 * and +. Picking from here changes what the agents' tab shows; the window stays hidden.
 */
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { shortcutLabel } from "@/platform/keymap";
import {
  BarButton,
  Icon,
  IconButton,
  Popup,
  Spinner,
  T,
  ToolbarGroup,
  ToolbarGroupDivider,
  ToolbarGroupName,
  toolbarGroupChevron,
  StatusMark,
} from "@/ui";
import { useChromeIconSize } from "@/ui/density";
import {
  AGENTS_WINDOW,
  pickAgent,
  toolWindowService,
  useAgentPlace,
  useAgentRows,
  usePickedAgent,
  type AgentRow,
} from "@/workbench/contributions";
import { isToolWindowVisible, useToolWindowLayout } from "@/workbench/toolwindows/store";
import { AgentList, FinishedLine, shownRows } from "../place/AgentList";
import { AgentRowMark } from "../place/AgentRowBody";
import { isExternalRow } from "../place/keys";
import { externalNow } from "../place/ownSource";
import { activateExternalSession, useExternalRows } from "./externalSessions";
import { openSessions, useWorkStatusSync } from "./sessionsState";
import styles from "./SessionWidget.module.css";

/** Whether the Agents window shows here: the list is there then, and nowhere else. */
const useAgentsWindowVisible = () =>
  useSyncExternalStore(useToolWindowLayout.subscribe, () => isToolWindowVisible(AGENTS_WINDOW));

export function SessionWidget() {
  return useAgentsWindowVisible() ? null : <Control />;
}

/** The next of `rows` after the picked one, so that pressing again goes round. */
function next(rows: readonly AgentRow[], picked: string | null): AgentRow | undefined {
  return rows[(rows.findIndex((r) => r.key === picked) + 1) % rows.length];
}

function Control() {
  const tx = useTx();
  const iconSize = useChromeIconSize();
  useWorkStatusSync();
  const rows = useAgentRows();
  const picked = usePickedAgent();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const row = rows.find((r) => r.key === picked);
  const name = row?.title ?? tx("Agents");
  const { needs, working } = useMemo(
    () => ({
      needs: rows.filter((r) => r.mark === "asks"),
      working: rows.filter((r) => r.mark === "working"),
    }),
    [rows],
  );
  const go = (to: AgentRow | undefined) => {
    if (to) pickAgent(to.key);
  };
  return (
    <ToolbarGroup aria-label="Agents" className={styles.control}>
      <BarButton
        ref={anchor}
        variant="title"
        className={styles.widget}
        data-toolbar-icon-dropdown=""
        tooltip={row?.note ? `${name} · ${row.note}` : name}
        aria-label={`${tx("Choose a conversation")}. ${name}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={styles.icon}>
          {row ? <AgentRowMark mark={row.mark} /> : <Icon name="toolwindow-agents" size={iconSize} />}
        </span>
        <ToolbarGroupName>{name}</ToolbarGroupName>
        <Icon name="chevron-down" size={12} className={clsx(styles.chevron, toolbarGroupChevron)} />
      </BarButton>
      {needs.length > 0 && (
        <>
          <ToolbarGroupDivider />
          <button
            type="button"
            className={clsx(styles.slot, styles.needs)}
            title={tx`${needs.length} need you`}
            aria-label={tx`${needs.length} need you`}
            onClick={() => go(next(needs, picked))}
          >
            <StatusMark kind="needsYou" />
          </button>
        </>
      )}
      {working.length > 0 && (
        <>
          <ToolbarGroupDivider />
          <button
            type="button"
            className={styles.slot}
            title={tx`${working.length} working`}
            aria-label={tx`${working.length} working`}
            onClick={() => go(next(working, picked))}
          >
            <Spinner size={12} />
          </button>
        </>
      )}
      <ToolbarGroupDivider />
      <IconButton icon="plus" className={styles.plus} title="New" action="agents.newTask" />
      <Popup
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-start"
        aria-label={tx("Conversations")}
        className={styles.popup}
      >
        <PopupList rows={rows} picked={picked} onClose={() => setOpen(false)} />
      </Popup>
    </ToolbarGroup>
  );
}

function PopupList({
  rows,
  picked,
  onClose,
}: {
  rows: readonly AgentRow[];
  picked: string | null;
  onClose: () => void;
}) {
  useExternalRows("");
  const finished = useAgentPlace((s) => s.finished);
  /** Goes to the conversation itself, which is in the window. */
  const open = (key: string) => {
    onClose();
    if (isExternalRow(key)) {
      const row = externalNow().find((r) => r.id === key);
      if (row) void activateExternalSession(row, useProject.getState().project?.root);
      return;
    }
    pickAgent(key);
    toolWindowService().show(AGENTS_WINDOW, true);
  };
  return (
    <>
      {rows.length ? (
        <AgentList
          rows={shownRows(rows, finished, picked)}
          picked={picked}
          autoFocus
          onPick={(key) => pickAgent(key)}
          onOpen={open}
        />
      ) : (
        <p className={styles.none}>
          <T>No conversations yet</T>
        </p>
      )}
      <FinishedLine rows={rows} />
      <div className={styles.foot}>
        <button
          type="button"
          className={styles.all}
          onClick={() => {
            onClose();
            openSessions();
          }}
        >
          <T>Search all sessions…</T>
          <span className={styles.key}>{shortcutLabel("agents.switchWorkItem")}</span>
        </button>
      </div>
    </>
  );
}
