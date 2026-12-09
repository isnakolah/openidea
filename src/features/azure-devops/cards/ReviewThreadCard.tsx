/**
 * The `reviewThread` card: one pull request thread the agent points at. PR and thread id, the
 * file and line (opens the file with its threads, at the pull request's revision when another
 * branch is checked out), author and date, the comment, the status, "Open in PR" (the pull
 * request tab on this thread), and the agent's suggested reply in an editable box. The live thread
 * wins over what the agent wrote. Only Post and Post and resolve write, from the user's click.
 */
import clsx from "clsx";
import { useEffect, useId, useState } from "react";
import { formatPrettyDay } from "@/platform/dateFormat";
import { tx, useTx } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon } from "@/ui";
import type { ChatCardProps } from "@/workbench/contributions";
import { loadPullRequest, replyToThread, rootOfPr, useThread } from "../data/pullRequest";
import { isOpenThread, parseThreadStatus, anchorLine, fileName } from "../pr/model";
import { openPrLocation, openPrTab } from "../pr/open";
import { clearDraft, draftKey, setDraft, useThreadDrafts } from "../review/drafts";
import { CommentBody, statusText } from "../review/ThreadInlay";
import { Frame } from "./Frame";
import { repoRelative, reviewThreadData } from "./model";
import styles from "./Cards.module.css";

const day = (iso: string | null | undefined) => {
  const ms = Date.parse(iso ?? "");
  return Number.isNaN(ms) ? "" : formatPrettyDay(ms);
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Suggested replies already put in their thread's box, so a posted or discarded one stays gone. */
const seeded = new Set<string>();

/** Puts the agent's suggested reply in the thread's box once, unless the user is editing their own. */
export function seedSuggestedReply(pr: number, thread: number, text: string) {
  const key = `${draftKey(pr, thread)}\n${text}`;
  if (seeded.has(key)) return;
  seeded.add(key);
  const current = useThreadDrafts.getState().drafts.get(draftKey(pr, thread));
  if (!current || current.by === "agent") setDraft(pr, thread, text, "agent");
}

export function ReviewThreadCard(props: ChatCardProps) {
  const t = useTx();
  const { card, cwd } = props;
  const data = reviewThreadData(card);
  const { pr, threadId } = data;
  const live = useThread(pr, threadId);
  const draft = useThreadDrafts((s) => (pr && threadId ? s.drafts.get(draftKey(pr, threadId)) : undefined));
  const [busy, setBusy] = useState<"post" | "resolve" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const replyId = useId();

  useEffect(() => {
    if (pr) void loadPullRequest(pr);
  }, [pr]);

  useEffect(() => {
    if (pr && threadId && data.suggestedReply) seedSuggestedReply(pr, threadId, data.suggestedReply);
  }, [pr, threadId, data.suggestedReply]);

  if (!pr || !threadId) return <>{props.fallback}</>;

  const first = live?.comments[0];
  const author = first?.author.displayName ?? data.author;
  const date = first?.publishedAt ?? data.date;
  const comment = first?.content ?? data.comment;
  const status = live?.status ?? parseThreadStatus(data.status);
  const open = status ? isOpenThread({ status }) : true;
  const path = (() => {
    if (live?.anchor) return live.anchor.path;
    if (!data.path) return null;
    try {
      return repoRelative(rootOfPr(pr), cwd, data.path) ?? data.path.replace(/^\/+/, "");
    } catch {
      return data.path.replace(/^\/+/, "");
    }
  })();
  const line0 = live ? anchorLine(live) : data.line !== null ? data.line - 1 : null;
  const line = line0 === null ? null : line0 + 1;
  const file = path;
  const text = draft?.text ?? "";
  const n = (live?.comments.length ?? 1) - 1;

  const post = async (resolve: boolean) => {
    if (!text.trim() || busy) return;
    setBusy(resolve ? "resolve" : "post");
    setError(null);
    try {
      await replyToThread(pr, threadId, text, resolve);
      clearDraft(pr, threadId);
      props.runAction(resolve ? "postedAndResolved" : "posted", {
        name: resolve ? "Post and resolve" : "Post",
        note: resolve
          ? `Posted the reply in thread ${threadId} of PR ${pr} and resolved the thread`
          : `Posted the reply in thread ${threadId} of PR ${pr}`,
      });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Frame
      props={props}
      title={tx`PR ${pr} · thread ${threadId}`}
      caption={status ? t(statusText(status)) : (data.status ?? undefined)}
      own={["post", "postAndResolve", "openInPr"]}
    >
      <div className={styles.commentHead}>
        {path && (
          <button
            type="button"
            className={clsx(styles.link, styles.mono)}
            data-tooltip={line !== null ? `${path}:${line}` : path}
            aria-label={line !== null ? tx`Open ${path} at line ${line}` : tx`Open ${file}`}
            onClick={() => void openPrLocation(pr, path, line0, threadId)}
          >
            {line !== null ? `${fileName(path)}:${line}` : fileName(path)}
          </button>
        )}
        <span className={styles.spacer} />
        <button type="button" className={styles.link} onClick={() => void openPrTab(pr, { thread: threadId })}>
          {t("Open in PR")}
        </button>
        {(live?.webUrl ?? data.url) && (
          <button
            type="button"
            className={styles.link}
            aria-label={tx("Open the thread on Azure DevOps")}
            data-tooltip={tx("Open the thread on Azure DevOps")}
            onClick={() => void openExternalUrl((live?.webUrl ?? data.url)!)}
          >
            <Icon name="external-link" size={12} />
          </button>
        )}
      </div>
      {comment && (
        <div className={styles.comment}>
          <div className={styles.commentHead}>
            {author && <span className={styles.strong}>{author}</span>}
            {date && <span className={styles.muted}>{day(date)}</span>}
            {n > 0 && <span className={styles.muted}>{n === 1 ? t("1 reply") : tx`${n} replies`}</span>}
          </div>
          <CommentBody text={comment} />
        </div>
      )}
      {card.state !== "dismissed" && (
        <div className={styles.field}>
          <label htmlFor={replyId} className={styles.label}>
            {t("Suggested reply")}
          </label>
          <textarea
            id={replyId}
            className={styles.textarea}
            value={text}
            rows={Math.min(8, Math.max(2, text.split("\n").length))}
            spellCheck
            placeholder={tx("Write a reply")}
            onChange={(e) => setDraft(pr, threadId, e.target.value, "user")}
            onKeyDown={(e) => {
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
          <div className={styles.actions}>
            <Button size="small" disabled={!text || !!busy} onClick={() => clearDraft(pr, threadId)}>
              {t("Discard")}
            </Button>
            <span className={styles.spacer} />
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
      )}
    </Frame>
  );
}
