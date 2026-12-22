/** What the Agents window shows for a row of your own: the chat, a comparison, or one to import. */
import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentTask } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { useProject } from "@/platform/project";
import { Button, EmptyState, Icon, IconButton, Menu, Spinner, type MenuItem } from "@/ui";
import { pickAgent, useAgentRows, type EditorInput } from "@/workbench/contributions";
import { SESSION_KIND, branchLabel, canForkTask, isBusy, sessionKey } from "../model";
import { SessionEditor } from "../SessionEditor";
import { showSessionInfo } from "../session/sessionInfo";
import { activateExternalSession } from "../sessions/externalSessions";
import { holdTask, openComparison, useAgents } from "../store";
import { AgentRowBody } from "./AgentRowBody";
import { batchOfRow, isExternalRow, sessionOfRow } from "./keys";
import { editThere, externalNow, hasLive, ownSource } from "./ownSource";
import styles from "./OwnConversation.module.css";

export function OwnConversation({ row }: { row: string }) {
  const session = sessionOfRow(row);
  if (session !== null) return <Chat key={session} session={session} />;
  const batch = batchOfRow(row);
  if (batch !== null) return <Comparison row={row} batch={batch} />;
  return isExternalRow(row) ? <NotImported row={row} /> : null;
}

function Chat({ session }: { session: string }) {
  const title = useAgents((s) => s.tasks.get(session)?.title);
  // What is loaded of it stays while it is mounted, also behind another conversation.
  useEffect(() => holdTask(session), [session]);
  const input = useMemo<EditorInput>(
    () => ({ kind: SESSION_KIND, key: sessionKey(session), data: { task: session, title } }),
    [session, title],
  );
  return <SessionEditor docked input={input} />;
}

/** The attempts of a comparison: their answers are side by side in the middle, each chat is here. */
function Comparison({ row, batch }: { row: string; batch: string }) {
  const tx = useTx();
  const attempts = useAgentRows().filter((r) => r.parent === row);
  return (
    <div className={styles.page}>
      <p className={styles.text}>{tx("The answers are side by side in the middle. Choose one to go on with it.")}</p>
      <ul className={styles.attempts} aria-label={tx("Attempts")}>
        {attempts.map((attempt) => (
          <li key={attempt.key}>
            <button type="button" className={styles.attempt} onClick={() => pickAgent(attempt.key)}>
              <AgentRowBody row={attempt} />
            </button>
          </li>
        ))}
      </ul>
      <div>
        <Button size="small" icon="scale" onClick={() => openComparison(batch)}>
          {tx("Show the Comparison")}
        </Button>
      </div>
    </div>
  );
}

function NotImported({ row }: { row: string }) {
  const tx = useTx();
  // Read again with every change of the rows, which are made of the same sessions.
  useAgentRows();
  const root = useProject((s) => s.project?.root);
  const session = externalNow().find((r) => r.id === row);
  const ext = session?.external;
  if (!session || !ext) return <EmptyState title="This session is no longer listed" />;
  const fork = ext.inUse && ext.forkable;
  return (
    <div className={styles.page}>
      <p className={styles.text}>
        {fork
          ? tx("Another app has this session open. A copy of it can go on here.")
          : tx("Another app recorded this session. Import it to read it and go on with it here.")}
      </p>
      <div>
        <Button
          size="small"
          variant="primary"
          disabled={ext.importing}
          onClick={() => void activateExternalSession(session, root)}
        >
          {ext.importing && <Spinner size={12} />}
          {fork ? tx("Fork and Open") : tx("Import and Open")}
        </Button>
      </div>
    </div>
  );
}

/** "This session": what can be done with the chat as a whole. */
function sessionItems(task: AgentTask): MenuItem[] {
  const there = editThere(task);
  return [
    ...there,
    ...(there.length ? ([{ kind: "separator" }] satisfies MenuItem[]) : []),
    { kind: "action", action: "agents.renameTask", arg: task.id, label: "Rename…", icon: null },
    { label: "Session Info", run: () => showSessionInfo(task.id) },
    { kind: "action", action: "agents.copyTaskLink", arg: task.id, label: "Copy Session Link", icon: null },
    { kind: "action", action: "agents.moveToNewWindow", arg: task.id, icon: null },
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
}

export function OwnTools({ row }: { row: string }) {
  const tx = useTx();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const task = useAgents((s) => s.tasks.get(sessionOfRow(row) ?? ""));
  return (
    <>
      <IconButton
        ref={anchor}
        icon="more"
        size="small"
        title="Session actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-end"
        items={!open ? [] : task ? sessionItems(task) : (ownSource.menu?.(row) ?? [])}
        aria-label={tx("Session actions")}
      />
    </>
  );
}

/** Beside the tab's views: whose files these are, and the way to go there yourself. */
export function OwnViewTools({ row }: { row: string; input: EditorInput }) {
  const tx = useTx();
  const task = useAgents((s) => s.tasks.get(sessionOfRow(row) ?? ""));
  if (!task || !hasLive(task)) return null;
  const branch = branchLabel(task.branch);
  return (
    <span className={styles.viewTools}>
      {branch && (
        <span className={styles.branch} title={tx`These files are in ${task.cwd}. Your own checkout stays as it is.`}>
          <Icon name="branch" size={12} />
          <span className={styles.branchName}>{branch}</span>
        </span>
      )}
      <Button
        size="small"
        variant="ghost"
        title={tx("Goes to these files to edit them yourself. The window switches.")}
        onClick={() => void executeAction("agents.switchToSession", task.id)}
      >
        {tx("Edit There")}
      </Button>
    </span>
  );
}
