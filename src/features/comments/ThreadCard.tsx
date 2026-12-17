/**
 * A comment thread's card: the comment, where it stands with Claude (sent, replied with what it
 * changed, resolved), Claude's replies with their choices, and Reply / Resolve. When the words
 * it was on are gone it says so, with the old quote and the nearest text now, and moves only
 * when the user asks (Move to new text).
 */
import { useState } from "react";
import clsx from "clsx";
import { editorsFor } from "@/editor/api";
import { formatTimestamp } from "@/platform/dateFormat";
import { useTx } from "@/platform/i18n";
import { Button, Icon, IconButton, NumberedChoices } from "@/ui";
import {
  addSuggestedCriterion,
  canUndoChange,
  chooseInThread,
  replyInThread,
  sendToClaude,
  showChange,
  undoChange,
} from "./claude";
import { CommentBox } from "./CommentBox";
import {
  type CommentMessage,
  type CommentThread,
  claudeTagLength,
  clip,
  quoteOf,
  withClaude,
  withoutClaudeTag,
} from "./model";
import { dispatch, snapshotOf } from "./store";
import styles from "./Comments.module.css";

/** The words a thread was on are gone; `nearest` is the closest text now, if any. */
export interface Moved {
  nearest: string | null;
  move?: () => void;
}

/** The product name, the same in every language. */
const CLAUDE = "Claude";

function Tagged({ text }: { text: string }) {
  const tag = claudeTagLength(text);
  return (
    <span className={styles.messageText}>
      {tag > 0 && <span className={styles.claudeTag}>{text.slice(0, tag)}</span>}
      {text.slice(tag)}
    </span>
  );
}

function Message({ thread, message }: { thread: CommentThread; message: CommentMessage }) {
  const tx = useTx();
  const claude = message.author === "claude";
  return (
    <div className={clsx(styles.message, claude && styles.claudeMessage)}>
      <div className={styles.messageHead}>
        {claude ? <Icon name="agent-claude" size={14} /> : <span className={styles.youDot} aria-hidden="true" />}
        <span className={styles.author}>{claude ? CLAUDE : tx("You")}</span>
        <span className={styles.time}>{formatTimestamp(message.at)}</span>
      </div>
      <Tagged text={message.text} />
      {message.criterionAdded && <span className={styles.note}>{tx("Added as a criterion · not in Jira yet")}</span>}
      {message.choices && message.choices.length > 0 && (
        <NumberedChoices
          choices={message.choices}
          chosen={message.chosen}
          label={clip(message.text, 120)}
          onChoose={(i) => void chooseInThread(thread.id, message.id, i)}
        />
      )}
    </div>
  );
}

/** Whether Claude has started changing the file since the comment was sent. */
function editing(thread: CommentThread): boolean {
  const snap = snapshotOf(thread.id);
  const view = editorsFor(thread.path)[0]?.view;
  return !!snap && !!view && view.state.doc.toString() !== snap.base;
}

function summaryOf(thread: CommentThread): string {
  const reply = [...thread.messages].reverse().find((m) => m.author === "claude");
  return clip(thread.summary ?? withoutClaudeTag(reply?.text ?? thread.messages[0]?.text ?? ""), 48);
}

export function ThreadCard({
  thread,
  moved,
  className,
  onCollapse,
}: {
  thread: CommentThread;
  moved?: Moved | null;
  className?: string;
  /** Folds the card to its icon: the gutter's in code, a bubble at its words in a rendered view. */
  onCollapse?: () => void;
}) {
  const tx = useTx();
  const [replying, setReplying] = useState(false);
  const [first, ...rest] = thread.messages;
  const resolve = () => dispatch({ type: "resolve", id: thread.id, summary: summaryOf(thread), at: Date.now() });

  if (thread.status === "resolved") {
    const summary = thread.summary ?? summaryOf(thread);
    return (
      <div className={clsx(styles.card, styles.resolved, className)} data-comment-card={thread.id}>
        <Icon name="check" size={14} className={styles.resolvedIcon} />
        <span className={styles.resolvedText}>{tx`Resolved · ${summary}`}</span>
        <button
          type="button"
          className={styles.link}
          onClick={() => dispatch({ type: "reopen", id: thread.id, at: Date.now() })}
        >
          {tx("Reopen")}
        </button>
        {onCollapse && <IconButton icon="chevron-up" iconSize={14} title="Collapse" onClick={onCollapse} />}
      </div>
    );
  }

  const change = thread.change;
  const lastClaude = [...thread.messages].reverse().find((m) => m.author === "claude");
  const asking = !!lastClaude?.choices?.length && lastClaude.chosen === undefined;
  return (
    <div
      className={clsx(styles.card, className)}
      data-comment-card={thread.id}
      role="group"
      aria-label={tx("Comment thread")}
    >
      {onCollapse && (
        <IconButton icon="chevron-up" iconSize={14} title="Collapse" className={styles.collapse} onClick={onCollapse} />
      )}
      {moved && (
        <div className={styles.moved}>
          <span className={styles.movedTitle}>
            <Icon name="warning" size={14} />
            {tx("The text this was on changed")}
          </span>
          <span className={styles.oldQuote}>“{clip(quoteOf(thread), 160)}”</span>
          {moved.nearest && (
            <span className={styles.nearest}>
              {tx("Nearest now:")} <i>“{clip(moved.nearest, 160)}”</i>
            </span>
          )}
        </div>
      )}
      {first && <Message thread={thread} message={first} />}
      {thread.status === "sent" && (
        <span className={styles.sent} role="status">
          <Icon name="agent-claude" size={12} />
          {thread.aside
            ? tx("Claude is answering on the side…")
            : editing(thread)
              ? tx("Sent to Claude · editing the file…")
              : tx("Sent to Claude · Claude is reading the section…")}
        </span>
      )}
      {thread.status === "draft" && rest.length === 0 && (
        <span className={styles.note}>{tx("Saved as a comment. Claude doesn't see it.")}</span>
      )}
      {rest.map((m) => (
        <Message key={m.id} thread={thread} message={m} />
      ))}
      {change && thread.status === "replied" && (
        <div className={styles.change}>
          {change.added > 0 && <span className={styles.added}>{tx`+${change.added} lines`}</span>}
          {change.removed > 0 && <span className={styles.removed}>{tx`−${change.removed} lines`}</span>}
          {snapshotOf(thread.id) && (
            <>
              <button type="button" className={styles.link} onClick={() => void showChange(thread.id)}>
                {tx("Show diff")}
              </button>
              {canUndoChange(thread.id) && (
                <>
                  <span className={styles.dot} aria-hidden="true">
                    ·
                  </span>
                  <button type="button" className={styles.link} onClick={() => void undoChange(thread.id)}>
                    {tx("Undo")}
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
      {replying ? (
        <CommentBox
          initialText=""
          reply
          placeholder={withClaude(thread) ? tx("Reply to Claude") : undefined}
          autoFocus
          onSubmit={async (text) => {
            setReplying(false);
            await replyInThread(thread.id, text);
          }}
          onCancel={() => setReplying(false)}
        />
      ) : moved ? (
        <div className={styles.actions}>
          {moved.move && moved.nearest && (
            <Button size="small" variant="primary" onClick={moved.move}>
              Move to new text
            </Button>
          )}
          <Button size="small" onClick={resolve}>
            Resolve
          </Button>
        </div>
      ) : (
        !asking && (
          <div className={styles.actions}>
            {lastClaude?.criterion && !lastClaude.criterionAdded && (
              <Button
                size="small"
                variant="primary"
                title={lastClaude.criterion}
                onClick={() => void addSuggestedCriterion(thread.id, lastClaude.id)}
              >
                {tx("Add as criterion")}
              </Button>
            )}
            {thread.status === "replied" && (
              <Button
                size="small"
                variant={lastClaude?.criterion && !lastClaude.criterionAdded ? "secondary" : "primary"}
                onClick={resolve}
              >
                Resolve
              </Button>
            )}
            <Button size="small" onClick={() => setReplying(true)}>
              Reply
            </Button>
            {thread.status === "draft" && (
              <Button size="small" variant="ghost" onClick={() => void sendToClaude([thread.id])}>
                Send to Claude
              </Button>
            )}
            {thread.status !== "replied" && (
              <Button size="small" variant="ghost" onClick={resolve}>
                Resolve
              </Button>
            )}
          </div>
        )
      )}
    </div>
  );
}
