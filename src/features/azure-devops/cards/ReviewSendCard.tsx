/**
 * The `reviewSend` card ("Send your review?"): the line comments (each editable and removable),
 * the overall comment, the vote, and Send review. The agent drafts; nothing is posted until
 * the user presses Send review (`workflow.card.reviewSend.send`).
 */
import { useEffect, useId, useState } from "react";
import type { CardLineComment } from "@/platform/ipc";
import { tx, useTx } from "@/platform/i18n";
import { IconButton, Select } from "@/ui";
import { ChatCardFrame, type ChatCardButton } from "@/workbench/ChatCard";
import type { ChatCardProps } from "@/workbench/contributions";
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
  const id = cardPrId(card);
  const edits = stored ?? initialReview(data);
  const update = (patch: Partial<ReviewEdits>) => setReviewEdits(key, { ...edits, ...patch });
  const editable = card.state === "active" && !busy;
  const summary = reviewSummary(edits.overall, edits.comments, edits.vote);
  const count = edits.comments.length;
  const empty = !summary.overall && !summary.lines && !summary.vote;
  // The editor shows the comments under their lines until the review is sent.
  const active = card.state === "active";
  const docked = props.surface === "dock";
  useEffect(() => {
    // The conversation's line publishes them; the request above the message box is the same card.
    if (docked) return;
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
  }, [docked, key, active, edits.comments, task, cwd]);

  const buttons: ChatCardButton[] = active
    ? [
        {
          id: SEND_ACTION,
          label: t("Send review"),
          kind: "main",
          disabled: !editable || empty,
          busy,
          detail: summaryText(edits),
          run: () =>
            props.runAction(SEND_ACTION, {
              name: "Send review",
              note: summaryText(edits),
              value: { cwd },
            }),
        },
      ]
    : [];
  const comments = count === 1 ? t("1 comment") : tx`${count} comments`;

  return (
    <ChatCardFrame
      props={props}
      title={id === null ? t("Your review") : tx`Your review of PR ${id}`}
      ask={active ? t("Send your review?") : undefined}
      caption={comments}
      tone={card.state === "done" ? "good" : undefined}
      icon={card.state === "done" ? undefined : "review-comment"}
      own={[SEND_ACTION]}
      buttons={buttons}
    >
      {docked && active ? (
        <>
          {edits.comments.length > 0 && (
            <ul className={styles.comments}>
              {edits.comments.map((c) => (
                <LineComment
                  key={c.id}
                  comment={c}
                  cwd={cwd}
                  editable={editable}
                  onChange={(text) =>
                    update({ comments: edits.comments.map((x) => (x.id === c.id ? { ...x, text } : x)) })
                  }
                  onRemove={() => update({ comments: edits.comments.filter((x) => x.id !== c.id) })}
                />
              ))}
            </ul>
          )}
          <textarea
            className={styles.textarea}
            aria-label={tx("Overall comment")}
            placeholder={tx("Overall comment")}
            value={edits.overall}
            readOnly={!editable}
            rows={Math.min(6, Math.max(1, edits.overall.split("\n").length))}
            onChange={(e) => update({ overall: e.target.value })}
          />
          <div className={styles.vote}>
            <span aria-hidden="true">{t("Vote")}</span>
            <Select
              aria-label="Vote"
              disabled={!editable}
              value={String(edits.vote ?? 0)}
              options={VOTES}
              onChange={(v) => update({ vote: Number(v) || null })}
            />
          </div>
        </>
      ) : (
        <>
          {edits.overall.trim() && <p className={styles.text}>{edits.overall}</p>}
          {edits.comments.length > 0 && (
            <ul className={styles.comments}>
              {edits.comments.map((c) => (
                <LineComment key={c.id} comment={c} cwd={cwd} editable={false} />
              ))}
            </ul>
          )}
        </>
      )}
    </ChatCardFrame>
  );
}

/** The votes, and none. */
const VOTES = [
  { value: "0", label: "No vote" },
  ...VOTE_CHOICES.map((v) => ({ value: String(v.vote), label: v.label })),
];

/** One line comment: its text, then its severity and line; its text can be edited in place. */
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
  onChange?: (text: string) => void;
  onRemove?: () => void;
}) {
  const t = useTx();
  const [editing, setEditing] = useState(false);
  const fieldId = useId();
  return (
    <li className={styles.comment}>
      {editing && editable ? (
        <textarea
          id={fieldId}
          aria-label={t("Comment")}
          className={styles.textarea}
          value={comment.text}
          rows={Math.min(8, Math.max(2, comment.text.split("\n").length))}
          autoFocus
          onChange={(e) => onChange?.(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            setEditing(false);
          }}
        />
      ) : (
        <p className={styles.text}>{comment.text}</p>
      )}
      <div className={styles.commentHead}>
        {comment.severity && <span className={styles.muted}>{t(SEVERITY_TITLES[comment.severity])}</span>}
        <button
          type="button"
          className={`${styles.link} ${styles.mono}`}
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
            <IconButton
              icon={editing ? "check" : "edit"}
              size="small"
              title={editing ? "Done" : "Edit Comment"}
              onClick={() => setEditing((e) => !e)}
            />
            <IconButton icon="close" size="small" title="Remove Comment" onClick={onRemove} />
          </>
        )}
      </div>
    </li>
  );
}
