/** The comments before they are sent: kept or not, their tag and words, the person's own, and the vote they go with. */
import clsx from "clsx";
import { useEffect, useId, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { PullRequestReview, ReviewFinding, ReviewTag } from "@/platform/ipc";
import { hasPrimaryModifier } from "@/platform/keymap";
import { Button, Checkbox, Icon, Input, Menu, Spinner, tooltipAttrs } from "@/ui";
import { FileLabel } from "../shared/FileLabel";
import { clock } from "../shared/format";
import { MessageText } from "../shared/MessageText";
import { act } from "../store";
import { isDraft, placeIn, TAGS, voteLabel, VOTES } from "./review";
import styles from "./ReviewPage.module.css";

/** Opens the pull request's own diff in the IDE; `line` counts from 1. */
export const openInDiff = (pr: number, path: string, line: number | null) =>
  void executeAction("azureDevOps.pullRequest.openDiff", { pr, path, line });

const ORDER: readonly ReviewTag[] = ["mustFix", "suggestion", "question"];

export function ReviewFindings({ task, review }: { task: number; review: PullRequestReview }) {
  const tx = useTx();
  const [writing, setWriting] = useState(false);
  const title = useId();
  const add = useFocusBack<HTMLButtonElement>(writing);
  const draft = isDraft(review);
  const sent = review.findings.filter((f) => f.thread !== null).length;
  const waiting = review.findings.filter((f) => f.thread === null);
  const kept = waiting.filter((f) => f.keep).length;
  // What was sent is a thread below; the list keeps what was not.
  const shown = review.stage === "sent" ? waiting : review.findings;
  const count =
    review.stage === "sent"
      ? waiting.length
        ? tx`${sent} sent, ${waiting.length} kept back`
        : tx`${sent} sent`
      : review.findings.length
        ? tx`${waiting.length} drafted, ${kept} to send`
        : null;
  const stopWriting = () => setWriting(false);
  if (!draft && review.stage !== "sending" && review.stage !== "sent" && !shown.length) return null;
  return (
    <section className={styles.section} aria-labelledby={title}>
      <header>
        <h2 id={title}>{tx("Comments from the pre-review")}</h2>
        {count && <small>{count}</small>}
        <span className={styles.grow} />
        {draft && !writing && (
          <Button ref={add} size="small" variant="ghost" icon="comment-add" onClick={() => setWriting(true)}>
            {tx("Write a Comment")}
          </Button>
        )}
      </header>
      <div className={styles.box}>
        {shown.length > 0 && (
          <ul>
            {shown.map((f) => (
              <Finding key={f.id} task={task} pr={review.id} finding={f} draft={draft} />
            ))}
          </ul>
        )}
        {!shown.length && !writing && review.stage !== "sent" && (
          <p className={styles.none}>
            {review.stage === "reading" ? tx("Nothing is drafted yet.") : tx("No comments. You can still vote.")}
          </p>
        )}
        {writing && <OwnComment task={task} onDone={stopWriting} />}
        <Foot task={task} review={review} kept={kept} />
      </div>
    </section>
  );
}

/** The button that opened a box has the focus again once the box is closed and the button is back. */
function useFocusBack<T extends HTMLElement>(open: boolean) {
  const opener = useRef<T>(null);
  const was = useRef(open);
  useEffect(() => {
    if (was.current && !open) opener.current?.focus();
    was.current = open;
  }, [open]);
  return opener;
}

interface FindingProps {
  task: number;
  pr: number;
  finding: ReviewFinding;
  draft: boolean;
}

function Finding({ task, pr, finding: f, draft }: FindingProps) {
  const tx = useTx();
  const [editing, setEditing] = useState(false);
  const change = useFocusBack<HTMLButtonElement>(editing);
  const editable = draft && f.thread === null;
  const line = f.line === null ? null : f.line + 1;
  const { path } = f;
  const edit = (to: Partial<{ keep: boolean; text: string; tag: ReviewTag }>) =>
    act({ type: "editFinding", task, finding: f.id, change: { keep: null, text: null, tag: null, ...to } });
  const stop = () => setEditing(false);
  return (
    <li className={clsx(styles.finding, !f.keep && f.thread === null && styles.out)} data-finding={f.id}>
      {editable ? (
        <span className={styles.pick} {...tooltipAttrs(f.keep ? tx("Do not send this one") : tx("Send this one"))}>
          <Checkbox checked={f.keep} onChange={(keep) => void edit({ keep })} aria-label={tx`Send “${f.text}”`} />
        </span>
      ) : (
        <span
          className={styles.pick}
          role="img"
          aria-label={f.thread === null ? tx("Not sent") : tx("Sent")}
          data-sent={f.thread !== null || undefined}
        >
          <Icon name={f.thread === null ? "minus" : "check"} size={14} />
        </span>
      )}
      <div className={styles.what}>
        <div className={styles.row}>
          <TagOf tag={f.tag} onPick={editable ? (tag) => void edit({ tag }) : undefined} />
          {path !== null && (
            <FileLabel
              path={path}
              line={line}
              onOpen={() => openInDiff(pr, path, line)}
              title={tx("Open the line in the diff viewer")}
            />
          )}
          {f.own && <small>{tx("Yours")}</small>}
          {f.edited && <small>{tx("Changed by you")}</small>}
          <span className={styles.grow} />
          {editable && !editing && (
            <Button ref={change} size="small" variant="ghost" onClick={() => setEditing(true)}>
              {tx("Change")}
            </Button>
          )}
        </div>
        {editing && editable ? (
          <Words
            label={tx("Comment")}
            text={f.text}
            onCancel={stop}
            onSave={async (text) => {
              if (text === f.text || (await edit({ text })) !== null) stop();
            }}
          />
        ) : (
          <div className={styles.text}>
            <MessageText text={f.text} />
          </div>
        )}
        {f.why && (
          <div className={styles.why}>
            <b>{tx("Why it matters")}</b> <MessageText text={f.why} />
          </div>
        )}
      </div>
    </li>
  );
}

function TagOf({ tag, onPick }: { tag: ReviewTag; onPick?: (tag: ReviewTag) => void }) {
  const tx = useTx();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { label, tone } = TAGS[tag];
  if (!onPick)
    return (
      <span className={styles.tag} data-tone={tone}>
        {tx(label)}
      </span>
    );
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={styles.tag}
        data-tone={tone}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        {...tooltipAttrs(tx("Change how much it matters"))}
      >
        {tx(label)}
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        aria-label={tx("How much it matters")}
        items={ORDER.map((t) => ({ label: TAGS[t].label, checked: t === tag, run: () => onPick(t) }))}
      />
    </>
  );
}

/** The words of a comment: ⌘Enter saves, Escape leaves them as they were. */
function Words({
  label,
  text: before,
  onSave,
  onCancel,
}: {
  label: string;
  text: string;
  onSave: (text: string) => Promise<void>;
  onCancel: () => void;
}) {
  const tx = useTx();
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(before);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const el = field.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const save = () => {
    if (saving || !text.trim()) return;
    setSaving(true);
    void onSave(text.trim()).finally(() => setSaving(false));
  };
  return (
    <div className={styles.words}>
      <textarea
        ref={field}
        rows={3}
        value={text}
        aria-label={label}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && hasPrimaryModifier(e)) {
            e.preventDefault();
            save();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
      />
      <div>
        <Button size="small" variant="primary" disabled={saving || !text.trim()} onClick={save}>
          {tx("Save")}
        </Button>
        <Button size="small" onClick={onCancel}>
          {tx("Cancel")}
        </Button>
      </div>
    </div>
  );
}

function OwnComment({ task, onDone }: { task: number; onDone: () => void }) {
  const tx = useTx();
  const [tag, setTag] = useState<ReviewTag>("suggestion");
  const [place, setPlace] = useState("");
  return (
    <div className={styles.own}>
      <div className={styles.row}>
        <TagOf tag={tag} onPick={setTag} />
        <Input
          mono
          value={place}
          aria-label={tx("File and line")}
          placeholder={tx("File and line, such as src/Menu.cs:41. Empty for the whole pull request")}
          onChange={(e) => setPlace(e.target.value)}
        />
      </div>
      <Words
        label={tx("Your comment")}
        text=""
        onCancel={onDone}
        onSave={async (text) => {
          const receipt = await act({ type: "addFinding", task, finding: { ...placeIn(place), text, tag, why: null } });
          if (receipt) onDone();
        }}
      />
    </div>
  );
}

/** What Send does, or when it was done. */
function Foot({ task, review, kept }: { task: number; review: PullRequestReview; kept: number }) {
  const tx = useTx();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (review.stage === "sent") {
    const at = review.sentMs === null ? "" : clock(review.sentMs);
    const vote = tx(voteLabel(review.sentVote ?? review.vote));
    return (
      <div className={styles.done} role="status">
        <Icon name="check" size={14} />
        {tx`Sent to Azure DevOps at ${at}. You voted ${vote}.`}
      </div>
    );
  }
  if (review.state !== "open") return null;
  const sending = review.stage === "sending";
  // The two contradict each other; the person may still mean it.
  const doubt =
    review.vote === "approve" && review.findings.some((f) => f.keep && f.thread === null && f.tag === "mustFix");
  return (
    <footer className={styles.send}>
      <p data-doubt={doubt || undefined}>
        {doubt
          ? tx("A must fix is among them. Approve anyway?")
          : tx`Posts to pull request ${review.id} in Azure DevOps, as you`}
      </p>
      <Button
        ref={anchor}
        size="small"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tx`Your vote: ${tx(voteLabel(review.vote))}`}
        className={clsx(doubt && styles.doubt)}
        disabled={sending}
        onClick={() => setOpen(!open)}
      >
        <span>{tx(voteLabel(review.vote))}</span>
        <Icon name="chevron-down" size={12} />
      </Button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="top-end"
        aria-label={tx("Your vote")}
        items={VOTES.map(({ vote, label }) => ({
          label,
          checked: vote === review.vote,
          run: () => void act({ type: "setReviewVote", task, vote }),
        }))}
      />
      <Button
        size="small"
        variant="primary"
        disabled={sending || review.commit === null}
        onClick={() => void act({ type: "sendReview", task })}
      >
        {sending && <Spinner size={12} />}
        {kept === 0 ? tx("Send Vote") : kept === 1 ? tx("Send 1 Comment") : tx`Send ${kept} Comments`}
      </Button>
    </footer>
  );
}
