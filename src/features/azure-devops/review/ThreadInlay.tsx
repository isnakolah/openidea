/**
 * An Azure DevOps thread under its line in the editor or the diff: a compact header (author,
 * date, ● status, "PR n ↗"), every comment in full (as Markdown), and a "Suggested reply" the agent may have
 * drafted. Only the buttons post: Post, or Post and resolve (the thread becomes Fixed).
 */
import { useId, useState } from "react";
import clsx from "clsx";
import type { AdoThread, AdoThreadStatus } from "@/platform/ipc";
import { useMarkupHtml } from "@/editor/lsp/markdown";
import { formatPrettyDay } from "@/platform/dateFormat";
import { tx, useTx } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon } from "@/ui";
import { replyToThread, useBranchPr } from "../data/branchPr";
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
function CommentBody({ text }: { text: string }) {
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

/** The thread's box; `thread` comes from the current branch's pull request. */
export function ThreadInlay({ prId, threadId }: { prId: number; threadId: number }) {
  const thread = useBranchPr((s) => (s.pr?.pr.id === prId ? s.threads?.find((t) => t.id === threadId) : undefined));
  if (!thread) return null;
  return <ThreadBox prId={prId} thread={thread} />;
}

export function ThreadBox({ prId, thread }: { prId: number; thread: AdoThread }) {
  const t = useTx();
  const draft = useThreadDrafts((s) => s.drafts.get(draftKey(prId, thread.id)));
  const text = draft?.text ?? "";
  const [busy, setBusy] = useState<"post" | "resolve" | null>(null);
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

  return (
    <div className={styles.inlay} data-ado-thread={thread.id}>
      <div className={styles.threadHead}>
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
        <span className={styles.grow} />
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
