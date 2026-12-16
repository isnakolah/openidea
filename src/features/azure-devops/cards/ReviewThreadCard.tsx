/**
 * The `reviewThread` card: one pull request thread. With a suggested reply it asks above the
 * message box whether to post it, in the same draft the editor's box under the line edits; its
 * line in the conversation leads to the thread. The first time the card shows, the editor opens
 * at the thread without taking the focus. The live thread wins over what the agent wrote.
 */
import clsx from "clsx";
import { useEffect } from "react";
import { formatPrettyDay } from "@/platform/dateFormat";
import { tx, useTx } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import { Icon } from "@/ui";
import { ChatCardFrame, type ChatCardButton } from "@/workbench/ChatCard";
import type { ChatCardProps } from "@/workbench/contributions";
import { loadPullRequest, rootOfPr, useThread } from "../data/pullRequest";
import { isOpenThread, parseThreadStatus, anchorLine, fileName } from "../pr/model";
import { openPrLocation, openPrTab } from "../pr/open";
import { draftKey, setDraft, useThreadDrafts } from "../review/drafts";
import { statusText } from "../review/ThreadInlay";
import { openThreadOnFirstSight } from "./threadOpen";
import { POST_ACTION, POST_AND_RESOLVE_ACTION, THREAD_ACTIONS } from "./asks";
import { repoRelative, reviewThreadData } from "./model";
import styles from "./Cards.module.css";

const day = (iso: string | null | undefined) => {
  const ms = Date.parse(iso ?? "");
  return Number.isNaN(ms) ? "" : formatPrettyDay(ms);
};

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

/** The comment's first line, without Markdown's leading marks. */
function excerpt(text: string | null | undefined): string {
  const line = (text ?? "").split("\n").find((l) => l.trim()) ?? "";
  return line.replace(/^\s*(?:[#>*-]+\s*)+/, "").trim();
}

export function ReviewThreadCard(props: ChatCardProps) {
  const t = useTx();
  const { card, cwd } = props;
  const data = reviewThreadData(card);
  const { pr, threadId } = data;
  const live = useThread(pr, threadId);
  const draft = useThreadDrafts((s) => (pr && threadId ? s.drafts.get(draftKey(pr, threadId)) : undefined));

  useEffect(() => {
    if (pr) void loadPullRequest(pr);
  }, [pr]);

  useEffect(() => {
    if (pr && threadId && data.suggestedReply) seedSuggestedReply(pr, threadId, data.suggestedReply);
  }, [pr, threadId, data.suggestedReply]);

  const first = live?.comments[0];
  const status = live?.status ?? parseThreadStatus(data.status);
  const open = status ? isOpenThread({ status }) : true;
  const path = (() => {
    if (!pr) return null;
    if (live?.anchor) return live.anchor.path;
    if (!data.path) return null;
    try {
      return repoRelative(rootOfPr(pr), cwd, data.path) ?? data.path.replace(/^\/+/, "");
    } catch {
      return data.path.replace(/^\/+/, "");
    }
  })();
  const line0 = live ? anchorLine(live) : data.line !== null ? data.line - 1 : null;
  const showsNow = card.state === "active" && open && !!pr && !!threadId && !!path;

  useEffect(() => {
    if (showsNow) openThreadOnFirstSight(props.task, card.id, pr!, path!, line0, threadId!);
  }, [showsNow, props.task, card.id, pr, path, line0, threadId]);

  const docked = props.surface === "dock";
  const last = live?.comments.at(-1);
  const replied = !!card.updatedMs && !!last && Date.parse(last.publishedAt ?? "") > card.updatedMs;
  // Answered or resolved in the editor or on the web meanwhile: nothing is left to ask.
  const settled = docked && !!live && (!open || replied);
  const { dismiss } = props;
  useEffect(() => {
    if (settled) dismiss?.();
    // oxlint-disable-next-line react/exhaustive-deps -- once, when it settles
  }, [settled]);

  if (!pr || !threadId) return <>{props.fallback}</>;

  const author = first?.author.displayName ?? data.author;
  const date = first?.publishedAt ?? data.date;
  const comment = excerpt(first?.content ?? data.comment);
  const line = line0 === null ? null : line0 + 1;
  const n = (live?.comments.length ?? 1) - 1;
  const reply = draft?.text ?? "";
  const asks = card.state === "active" && !!data.suggestedReply;
  const openAtLine = () => path && void openPrLocation(pr, path, line0, threadId);
  const url = live?.webUrl ?? data.url;
  const post = (resolve: boolean) =>
    props.runAction(resolve ? POST_AND_RESOLVE_ACTION : POST_ACTION, {
      name: resolve ? "Post and resolve" : "Post reply",
      note: `posted the reply to thread ${threadId} of PR ${pr}`,
      value: { pr, thread: threadId, text: reply },
    });
  const buttons: ChatCardButton[] = [];
  if (asks)
    buttons.push(
      {
        id: POST_ACTION,
        label: t("Post reply"),
        kind: "main",
        disabled: !reply.trim(),
        run: () => post(false),
      },
      {
        id: POST_AND_RESOLVE_ACTION,
        label: t("Post and resolve"),
        kind: "variant",
        disabled: !reply.trim(),
        run: () => post(true),
      },
    );
  if (!docked)
    buttons.push({
      id: "openInPr",
      label: t("Open in PR"),
      kind: "link",
      run: () => void openPrTab(pr, { thread: threadId }),
    });

  return (
    <ChatCardFrame
      props={props}
      title={path ? (line === null ? fileName(path) : `${fileName(path)}:${line}`) : tx`Thread ${threadId}`}
      ask={asks ? t("Reply to this comment?") : undefined}
      caption={docked ? undefined : status ? t(statusText(status)) : (data.status ?? undefined)}
      tone={open ? undefined : "good"}
      icon={open ? "review-comment" : undefined}
      own={THREAD_ACTIONS}
      buttons={buttons}
    >
      {comment && (
        <p className={clsx(styles.text, styles.muted)} title={first?.content ?? data.comment ?? undefined}>
          {comment}
        </p>
      )}
      <div className={styles.commentHead}>
        {path && (
          <button
            type="button"
            className={clsx(styles.link, styles.mono)}
            data-tooltip={line !== null ? `${path}:${line}` : path}
            aria-label={line !== null ? tx`Open ${path} at line ${line}` : tx`Open ${path}`}
            onClick={openAtLine}
          >
            {line !== null ? `${fileName(path)}:${line}` : fileName(path)}
          </button>
        )}
        {author && <span className={styles.muted}>{author}</span>}
        {date && <span className={styles.muted}>{day(date)}</span>}
        {n > 0 && <span className={styles.muted}>{n === 1 ? t("1 reply") : tx`${n} replies`}</span>}
        <span className={styles.spacer} />
        {url && (
          <button
            type="button"
            className={styles.link}
            aria-label={tx("Open the thread on Azure DevOps")}
            data-tooltip={tx("Open the thread on Azure DevOps")}
            onClick={() => void openExternalUrl(url)}
          >
            <Icon name="external-link" size={12} />
          </button>
        )}
      </div>
      {docked && asks && (
        <textarea
          className={styles.textarea}
          aria-label={tx("Reply")}
          placeholder={tx("Write a reply")}
          value={reply}
          rows={Math.min(6, Math.max(2, reply.split("\n").length))}
          onChange={(e) => setDraft(pr, threadId, e.target.value, "user")}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || !reply.trim()) return;
            e.preventDefault();
            e.stopPropagation();
            post(false);
          }}
        />
      )}
    </ChatCardFrame>
  );
}
