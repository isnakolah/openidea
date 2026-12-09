/**
 * An Azure DevOps thread under its line in the editor or the diff, and in the pull request tab: a
 * compact header (author, date, ● status, "PR n ↗"), every comment in full (as Markdown), and a
 * "Suggested reply" the agent may have drafted. Only the buttons write: Post, Post and resolve (the
 * thread becomes Fixed), Resolve or Reopen without a reply, and the status menu.
 */
import { useId, useState, type ReactNode } from "react";
import clsx from "clsx";
import type { AdoThread, AdoThreadStatus } from "@/platform/ipc";
import { useMarkupHtml } from "@/editor/lsp/markdown";
import { formatPrettyDay } from "@/platform/dateFormat";
import { tx, useTx } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon, IconButton, showContextMenu, type MenuItem } from "@/ui";
import { replyToThread, setThreadStatus, useThread } from "../data/pullRequest";
import { THREAD_STATUSES } from "../pr/model";
import { clearDraft, draftKey, setDraft, useThreadDrafts } from "./drafts";
import styles from "./Review.module.css";

const STATUS_TEXT: Record<AdoThreadStatus, string> = {
  active: "Active",
  fixed: "Resolved",
  wontFix: "Won't fix",
  closed: "Closed",
  byDesign: "By design",
  pending: "Pending",
  unknown: "Unknown",
};

export function statusText(status: AdoThreadStatus): string {
  return STATUS_TEXT[status];
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function day(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? "" : formatPrettyDay(ms);
}

/** A comment's Markdown, through the editor's renderer (marked + DOMPurify); web links open in the browser. */
export function CommentBody({ text }: { text: string }) {
  const html = useMarkupHtml({ kind: "markdown", value: text });
  return (
    <div
      className={styles.body}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest("a");
        if (!a) return;
        e.preventDefault();
        const href = a.getAttribute("href") ?? "";
        if (/^https?:/i.test(href)) void openExternalUrl(href);
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/** The thread's box; `thread` comes from whichever view loaded the pull request. */
export function ThreadInlay({ prId, threadId }: { prId: number; threadId: number }) {
  const thread = useThread(prId, threadId);
  if (!thread) return null;
  return <ThreadBox prId={prId} thread={thread} />;
}

export function ThreadBox({
  prId,
  thread,
  location,
  className,
}: {
  prId: number;
  thread: AdoThread;
  /** Drawn at the start of the header (the file and line in the pull request tab). */
  location?: ReactNode;
  className?: string;
}) {
  const t = useTx();
  const draft = useThreadDrafts((s) => s.drafts.get(draftKey(prId, thread.id)));
  const text = draft?.text ?? "";
  const [busy, setBusy] = useState<"post" | "resolve" | "status" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const replyId = useId();
  const first = thread.comments[0];
  const open = thread.status === "active" || thread.status === "pending";

  const post = async (resolve: boolean) => {
    if (!text.trim() || busy) return;
    setBusy(resolve ? "resolve" : "post");
    setError(null);
    try {
      await replyToThread(prId, thread.id, text, resolve);
      clearDraft(prId, thread.id);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };

  const changeStatus = async (status: AdoThreadStatus) => {
    if (busy || status === thread.status) return;
    setBusy("status");
    setError(null);
    try {
      await setThreadStatus(prId, thread.id, status);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };

  const statusMenu = (e: { clientX: number; clientY: number }) => {
    const items: MenuItem[] = THREAD_STATUSES.map((s) => ({
      id: s,
      label: statusText(s),
      checked: s === thread.status,
      run: () => void changeStatus(s),
    }));
    showContextMenu(e, items);
  };

  return (
    <div className={clsx(styles.inlay, className)} data-ado-thread={thread.id}>
      <div className={styles.threadHead}>
        {location}
        <span className={styles.author}>{first?.author.displayName ?? t("Azure DevOps")}</span>
        {first && <span className={styles.muted}>{day(first.publishedAt)}</span>}
        <span className={clsx(styles.status, open ? styles.statusActive : styles.statusDone)}>
          <span className={styles.dot} aria-hidden="true" />
          {t(statusText(thread.status))}
        </span>
        <span className={styles.grow} />
        <button
          type="button"
          className={styles.link}
          title={tx("Open the thread on Azure DevOps")}
          onClick={() => void openExternalUrl(thread.webUrl)}
        >
          {tx`PR ${prId}`}
          <Icon name="external-link" size={12} />
        </button>
      </div>
      {thread.comments.map((c, i) => (
        <div key={c.id} className={clsx(styles.comment, i > 0 && styles.reply)}>
          {i > 0 && (
            <div className={styles.replyHead}>
              <span className={styles.author}>{c.author.displayName}</span>
              <span className={styles.muted}>{day(c.publishedAt)}</span>
            </div>
          )}
          <CommentBody text={c.content} />
        </div>
      ))}
      <label htmlFor={replyId} className={styles.replyLabel}>
        {t("Suggested reply")}
      </label>
      <textarea
        id={replyId}
        className={styles.textarea}
        value={text}
        rows={Math.min(8, Math.max(2, text.split("\n").length))}
        spellCheck
        placeholder={tx("Write a reply")}
        onChange={(e) => setDraft(prId, thread.id, e.target.value, "user")}
        onKeyDown={(e) => {
          // Keep the editor's shortcuts out of the box.
          e.stopPropagation();
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void post(open);
          }
        }}
      />
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.buttons}>
        <Button size="small" disabled={!text || !!busy} onClick={() => clearDraft(prId, thread.id)}>
          {t("Discard")}
        </Button>
        <IconButton
          icon="chevron-down"
          size="small"
          title={tx("Set Thread Status")}
          disabled={!!busy}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            statusMenu({ clientX: r.left, clientY: r.bottom + 2 });
          }}
        />
        <span className={styles.grow} />
        {!text.trim() && (
          <Button size="small" disabled={!!busy} onClick={() => void changeStatus(open ? "fixed" : "active")}>
            {t(busy === "status" ? "Saving…" : open ? "Resolve" : "Reopen")}
          </Button>
        )}
        <Button size="small" disabled={!text.trim() || !!busy} onClick={() => void post(false)}>
          {t(busy === "post" ? "Posting…" : "Post")}
        </Button>
        {open && (
          <Button size="small" variant="primary" disabled={!text.trim() || !!busy} onClick={() => void post(true)}>
            {t(busy === "resolve" ? "Posting…" : "Post and resolve")}
          </Button>
        )}
      </div>
    </div>
  );
}
