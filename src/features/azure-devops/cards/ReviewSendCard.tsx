/**
 * The `reviewSend` card ("Your review of PR n"): the overall comment, the line comments (each
 * editable and removable), the vote, and Send review. The agent drafts; nothing is posted until
 * the user presses Send review (`workflow.card.reviewSend.send`).
 */
import clsx from "clsx";
import { useEffect, useId, useState } from "react";
import type { CardLineComment } from "@/platform/ipc";
import { tx, useTx } from "@/platform/i18n";
import { Button, Spinner } from "@/ui";
import type { ChatCardProps } from "@/workbench/contributions";
import { Frame } from "./Frame";
import { VOTE_CHOICES, absolutePath, cardPrId, fileRefLabel, parseVote, reviewSummary } from "./model";
import { openAt } from "./open";
import { publishLineDrafts } from "../review/lineDrafts";
import { cardKey, setReviewEdits, useCardEdits, type ReviewEdits } from "./state";
import styles from "./Cards.module.css";

export interface ReviewSendData {
  overall?: string | null;
  comments?: CardLineComment[];
  vote?: string | null;
}

export const SEND_ACTION = "send";

/** The severity of a line comment, as the pre-review findings name it. */
const SEVERITY_TITLES: Record<NonNullable<CardLineComment["severity"]>, string> = {
  blocker: "Blocker",
  critical: "Blocker",
  major: "Major",
  high: "High",
  medium: "Medium",
  minor: "Minor",
  low: "Low",
  info: "Note",
  note: "Note",
};

/** The review as the card shows it: the user's edits, else the agent's draft. */
export function reviewEdits(task: string, cardId: string, data: ReviewSendData): ReviewEdits {
  return useCardEdits.getState().reviews.get(cardKey(task, cardId)) ?? initialReview(data);
}

function initialReview(data: ReviewSendData): ReviewEdits {
  return { overall: data.overall ?? "", comments: data.comments ?? [], vote: parseVote(data.vote) };
}

/** "Posts 1 comment, 3 line comments and your vote". */
export function summaryText(edits: ReviewEdits): string {
  const s = reviewSummary(edits.overall, edits.comments, edits.vote);
  const parts: string[] = [];
  if (s.overall) parts.push(tx("1 comment"));
  const lines = s.lines;
  if (lines === 1) parts.push(tx("1 line comment"));
  else if (lines > 1) parts.push(tx`${lines} line comments`);
  if (s.vote) parts.push(tx("your vote"));
  if (!parts.length) return tx("Nothing to post yet");
  const first = parts.slice(0, -1).join(", ");
  const last = parts.at(-1)!;
  const list = parts.length === 1 ? last : tx`${first} and ${last}`;
  return tx`Posts ${list}`;
}

export function ReviewSendCard(props: ChatCardProps) {
  const t = useTx();
  const { task, card, cwd } = props;
  const data = (card.data ?? {}) as ReviewSendData;
  const key = cardKey(task, card.id);
  const stored = useCardEdits((s) => s.reviews.get(key));
  const busy = useCardEdits((s) => s.busy.has(key));
  const overallId = useId();
  const id = cardPrId(card);
  const edits = stored ?? initialReview(data);
  const update = (patch: Partial<ReviewEdits>) => setReviewEdits(key, { ...edits, ...patch });
  const editable = card.state === "active" && !busy;
  const summary = reviewSummary(edits.overall, edits.comments, edits.vote);
  const count = edits.comments.length;
  const empty = !summary.overall && !summary.lines && !summary.vote;
  // The editor shows the comments under their lines until the review is sent.
  const active = card.state === "active";
  useEffect(() => {
    publishLineDrafts(
      key,
      active
        ? edits.comments
            .filter((c) => c.file.line && c.text.trim())
            .map((c) => ({
              id: `${key}:${c.id}`,
              task,
              path: absolutePath(cwd, c.file.path),
              line: c.file.line!,
              text: c.text,
            }))
        : [],
    );
  }, [key, active, edits.comments, task, cwd]);

  return (
    <Frame
      props={props}
      title={id === null ? t("Your review") : tx`Your review of PR ${id}`}
      caption={card.state === "active" ? t("not sent · edit anything") : undefined}
      own={[SEND_ACTION]}
      buttons={
        <>
          <span className={styles.muted}>{summaryText(edits)}</span>
          <Button
            size="small"
            variant="primary"
            disabled={!editable || empty}
            onClick={() =>
              props.runAction(SEND_ACTION, { name: "Send review", note: summaryText(edits), value: { cwd } })
            }
          >
            {busy && <Spinner size={12} />}
            {t("Send review")}
          </Button>
        </>
      }
    >
      <div className={styles.field}>
        <label htmlFor={overallId} className={styles.label}>
          {t("Overall comment")}
        </label>
        <textarea
          id={overallId}
          className={styles.textarea}
          value={edits.overall}
          readOnly={!editable}
          rows={Math.min(6, Math.max(2, edits.overall.split("\n").length))}
          onChange={(e) => update({ overall: e.target.value })}
          onKeyDown={(e) => e.stopPropagation()}
        />
      </div>
      <p className={styles.sectionHead}>{tx`Line comments · ${count}`}</p>
      {edits.comments.map((c) => (
        <LineComment
          key={c.id}
          comment={c}
          cwd={cwd}
          editable={editable}
          onChange={(text) => update({ comments: edits.comments.map((x) => (x.id === c.id ? { ...x, text } : x)) })}
          onRemove={() => update({ comments: edits.comments.filter((x) => x.id !== c.id) })}
        />
      ))}
      <p className={styles.sectionHead}>{t("Vote")}</p>
      <div className={styles.votes} role="group" aria-label={tx("Vote")}>
        {VOTE_CHOICES.map((v) => (
          <button
            key={v.vote}
            type="button"
            className={styles.vote}
            aria-pressed={edits.vote === v.vote}
            disabled={!editable}
            onClick={() => update({ vote: edits.vote === v.vote ? null : v.vote })}
          >
            {t(v.label)}
          </button>
        ))}
      </div>
    </Frame>
  );
}

function LineComment({
  comment,
  cwd,
  editable,
  onChange,
  onRemove,
}: {
  comment: CardLineComment;
  cwd: string;
  editable: boolean;
  onChange: (text: string) => void;
  onRemove: () => void;
}) {
  const t = useTx();
  const [editing, setEditing] = useState(false);
  const fieldId = useId();
  return (
    <div className={styles.comment}>
      <div className={styles.commentHead}>
        {comment.severity && (
          <span className={clsx(styles.severity, styles[`severity_${comment.severity}`])}>
            {t(SEVERITY_TITLES[comment.severity])}
          </span>
        )}
        <button
          type="button"
          className={clsx(styles.link, styles.mono)}
          title={comment.file.path}
          onClick={() =>
            void openAt(absolutePath(cwd, comment.file.path), comment.file.line ? comment.file.line - 1 : null)
          }
        >
          {fileRefLabel(comment.file)}
        </button>
        <span className={styles.spacer} />
        {editable && (
          <>
            <Button size="small" variant="ghost" onClick={() => setEditing((e) => !e)}>
              {t(editing ? "Done" : "Edit")}
            </Button>
            <Button size="small" variant="ghost" onClick={onRemove}>
              {t("Remove")}
            </Button>
          </>
        )}
      </div>
      {editing && editable ? (
        <>
          <label htmlFor={fieldId} className={styles.label}>
            {t("Comment")}
          </label>
          <textarea
            id={fieldId}
            className={styles.textarea}
            value={comment.text}
            rows={Math.min(8, Math.max(2, comment.text.split("\n").length))}
            autoFocus
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") setEditing(false);
            }}
          />
        </>
      ) : (
        <p className={styles.text}>{comment.text}</p>
      )}
    </div>
  );
}
