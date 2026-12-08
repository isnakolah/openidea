/**
 * The Comments tool window: every comment of the project grouped by file, Open / Resolved with
 * counts, each row with where it is and how it stands; "Send N drafts to Claude" sends the
 * plain comments as one message. Also the rendered view's toolbar: Comment mode and the count.
 */
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { basename, relativePath, useProject } from "@/platform/project";
import { Button, Icon, IconButton } from "@/ui";
import type { RenderedDocumentProps } from "@/workbench/contributions";
import { anchorLabel, sendToClaude } from "./claude";
import { type CommentThread, clip, commentText, drafts, groupByFile, isOpen, openCount } from "./model";
import { useComments } from "./store";
import styles from "./Comments.module.css";

function StatusChip({ thread }: { thread: CommentThread }) {
  const tx = useTx();
  const label =
    thread.status === "draft"
      ? tx("Comment")
      : thread.status === "sent"
        ? tx("Sent to Claude")
        : thread.status === "replied"
          ? tx("Claude replied")
          : tx("Resolved");
  return (
    <span
      className={clsx(styles.status, (thread.status === "sent" || thread.status === "replied") && styles.statusClaude)}
    >
      {label}
    </span>
  );
}

export function CommentsToolWindow() {
  const tx = useTx();
  const [filter, setFilter] = useState<"open" | "resolved">("open");
  const threads = useComments((s) => s.threads);
  const root = useProject((s) => s.project?.root ?? null);
  const open = threads.filter(isOpen);
  const resolved = threads.filter((t) => !isOpen(t));
  const pending = drafts(threads);
  const shown = filter === "open" ? open : resolved;
  const groups = groupByFile(shown);
  return (
    <div className={styles.window}>
      <div className={styles.windowBar}>
        <div className={styles.filters} role="group" aria-label={tx("Show comments")}>
          <button
            type="button"
            className={styles.filter}
            aria-pressed={filter === "open"}
            onClick={() => setFilter("open")}
          >
            {tx`Open ${open.length}`}
          </button>
          <button
            type="button"
            className={styles.filter}
            aria-pressed={filter === "resolved"}
            onClick={() => setFilter("resolved")}
          >
            {tx`Resolved ${resolved.length}`}
          </button>
        </div>
        <span className={styles.spacer} />
        {pending.length > 0 && (
          <Button size="small" variant="primary" onClick={() => void sendToClaude(pending.map((t) => t.id))}>
            {pending.length === 1 ? tx("Send 1 draft to Claude") : tx`Send ${pending.length} drafts to Claude`}
          </Button>
        )}
      </div>
      <div className={styles.list} role="list">
        {groups.length === 0 && (
          <div className={styles.empty}>
            {filter === "open"
              ? tx("No open comments. Select text in a rendered document, or use Comment… in an editor.")
              : tx("No resolved comments.")}
          </div>
        )}
        {groups.map((g) => (
          <div key={g.path} role="listitem">
            <div className={styles.file} title={g.path}>
              <Icon name="file" size={14} />
              <span>{root ? relativePath(root, g.path) : basename(g.path)}</span>
              <span className={styles.fileCount}>{g.threads.length}</span>
            </div>
            {g.threads.map((t) => (
              <button
                key={t.id}
                type="button"
                className={styles.row}
                onClick={() => void executeAction("comments.reveal", { id: t.id })}
              >
                <span className={styles.rowHead}>
                  <span className={styles.rowAnchor}>{anchorLabel(t)}</span>
                  <StatusChip thread={t} />
                </span>
                <span className={styles.rowText}>{clip(commentText(t), 140)}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Comment mode's button among a rendered view's toolbar buttons; a dot on it marks open comments. */
export function RenderedCommentsToolbar({ path, tabId }: RenderedDocumentProps) {
  const tx = useTx();
  const mode = useComments((s) => s.modeTabs.includes(tabId));
  const count = useComments(useShallow((s) => openCount(s.threads, path)));
  const open = count === 1 ? tx("1 open comment") : tx`${count} open comments`;
  return (
    <div className={styles.toolbar} role="group" aria-label={tx("Comments")}>
      <span className={styles.modeSlot}>
        <IconButton
          icon={mode ? "comment-mode-on" : "comment-add"}
          iconSize={16}
          size="small"
          title={count > 0 ? `${tx("Comment Mode")} · ${open}` : tx("Comment Mode")}
          action="comments.toggleMode"
          actionArg={{ tabId }}
          pressed={mode}
        />
        {count > 0 && <span className={styles.openDot} aria-hidden="true" />}
      </span>
    </div>
  );
}
