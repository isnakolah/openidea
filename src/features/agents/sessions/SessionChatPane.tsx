/**
 * Sessions' right side for a session: its chat, the same one the side chat shows (conversation,
 * shelf, requests and message box), so it can be answered, resumed or replied to without opening
 * the session. Its header says what is going on and opens the session.
 */
import clsx from "clsx";
import type { Ref } from "react";
import { useTx } from "@/platform/i18n";
import { formatBinding } from "@/platform/keymap";
import { Button } from "@/ui";
import { SESSION_KIND, sessionKey } from "../model";
import { SessionEditor } from "../SessionEditor";
import { SessionWorkflowFacts } from "./SessionDetails";
import { lineTone, useCardLine } from "./SessionCard";
import type { WorkItem } from "../workItems";
import type { SessionRow } from "./sessionsModel";
import styles from "./Sessions.module.css";

export function SessionChatPane({
  row,
  item,
  onOpen,
  paneRef,
}: {
  row: SessionRow;
  /** The work item the session belongs to: its ticket, in a project with a workflow. */
  item: WorkItem | null;
  onOpen: () => void;
  paneRef?: Ref<HTMLDivElement>;
}) {
  const tx = useTx();
  const task = row.task!;
  const line = useCardLine(row);
  const openKey = formatBinding("Shift+Enter");
  return (
    <div ref={paneRef} className={styles.chatPane} aria-label={tx`Chat: ${row.title}`} role="region">
      <div className={styles.chatHead}>
        <div className={styles.chatHeadText}>
          <span className={styles.chatTitle} title={row.title}>
            {row.title}
          </span>
          {line && (
            <span className={clsx(styles.chatLine, lineTone(row.kind))} title={line} aria-live="polite">
              {line}
            </span>
          )}
        </div>
        <Button size="small" variant="primary" onClick={onOpen} title={tx`Open Session (${openKey})`}>
          {tx("Open Session")}
          <span className={styles.keyHint}>{openKey}</span>
        </Button>
      </div>
      <SessionWorkflowFacts row={row} item={item} />
      <div className={styles.chatBody}>
        <SessionEditor
          key={task.id}
          docked
          input={{ kind: SESSION_KIND, key: sessionKey(task.id), data: { task: task.id, title: task.title } }}
        />
      </div>
    </div>
  );
}
