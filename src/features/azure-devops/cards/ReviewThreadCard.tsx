/**
 * The `reviewThread` card: a pointer at one pull request thread, which lives in the editor. PR and
 * thread id, the file:line chip, author · date, the status, the comment's first line, "Suggested
 * reply ready" while the thread's box holds a draft, Open at line (the file at the thread's line,
 * where the Suggested reply box and Discard / Post / Post and resolve are) and Open in PR. The first
 * time the card shows, the editor opens at the thread without taking the focus. The live thread
 * wins over what the agent wrote; the agent's suggested reply goes into the thread's draft.
 */
import clsx from "clsx";
import { useEffect } from "react";
import { formatPrettyDay } from "@/platform/dateFormat";
import { tx, useTx } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon } from "@/ui";
import type { ChatCardProps } from "@/workbench/contributions";
import { loadPullRequest, rootOfPr, useThread } from "../data/pullRequest";
import { isOpenThread, parseThreadStatus, anchorLine, fileName } from "../pr/model";
import { openPrLocation, openPrTab } from "../pr/open";
import { draftKey, setDraft, useThreadDrafts } from "../review/drafts";
import { statusText } from "../review/ThreadInlay";
import { openThreadOnFirstSight } from "./threadOpen";
import { Frame } from "./Frame";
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

  if (!pr || !threadId) return <>{props.fallback}</>;

  const author = first?.author.displayName ?? data.author;
  const date = first?.publishedAt ?? data.date;
  const comment = excerpt(first?.content ?? data.comment);
  const line = line0 === null ? null : line0 + 1;
  const n = (live?.comments.length ?? 1) - 1;
  const ready = !!draft?.text.trim();
  const openAtLine = () => path && void openPrLocation(pr, path, line0, threadId);

  return (
    <Frame
      props={props}
      title={tx`PR ${pr} · thread ${threadId}`}
      caption={status ? t(statusText(status)) : (data.status ?? undefined)}
      own={["post", "postAndResolve", "openInPr", "openAtLine"]}
      buttons={
        path ? (
          <Button size="small" variant={ready && open ? "primary" : "secondary"} onClick={openAtLine}>
            {t("Open at line")}
          </Button>
        ) : undefined
      }
    >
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
        {author && <span className={styles.strong}>{author}</span>}
        {date && <span className={styles.muted}>{day(date)}</span>}
        {n > 0 && <span className={styles.muted}>{n === 1 ? t("1 reply") : tx`${n} replies`}</span>}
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
        <p className={styles.excerpt} title={first?.content ?? data.comment ?? undefined}>
          {comment}
        </p>
      )}
      {ready && open && (
        <p className={styles.hint}>{t("Suggested reply ready in the thread. Nothing is posted until you post it.")}</p>
      )}
    </Frame>
  );
}
