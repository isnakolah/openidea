/** One design comment with its replies: in the comments window, and beside its pin on the canvas. */
import { useState } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignComment } from "@/platform/ipc";
import { Button, Icon } from "@/ui";
import { clock, day } from "../shared/format";
import { piecesOf } from "../shared/mentions";
import { inOneVoice } from "../shared/voice";
import { voiceOf, Tag, TaskRef } from "../shared/ui";
import { useFactory } from "../store";
import { Composer } from "./Composer";
import { versionBefore, WHOLE_BOOK } from "./model";
import { openComment, replyDraft, resolveComment, sendReply, useDesign } from "./state";
import styles from "./Comments.module.css";

/** A message's words with its mentions and task numbers marked. */
function Words({ children }: { children: string }) {
  return piecesOf(inOneVoice(children)).map((p, i) => {
    // oxlint-disable react/no-array-index-key -- the pieces of a sent message keep their places
    if (p.type === "mention")
      return (
        <b key={i} className={styles.mention}>
          @{p.text}
        </b>
      );
    if (p.type === "task") return <TaskRef key={i} id={Number(p.text)} />;
    if (p.type === "bold") return <b key={i}>{p.text}</b>;
    if (p.type === "code" || p.type === "block") return <code key={i}>{p.text}</code>;
    return p.type === "quote" ? <q key={i}>{p.text}</q> : p.text;
    // oxlint-enable react/no-array-index-key
  });
}

/** What the comment is about, in words. */
export function usePlace(comment: Pick<DesignComment, "frame" | "page">): string {
  const tx = useTx();
  return useDesign(({ book }) => {
    const name =
      book?.frames.find((f) => f.id === comment.frame)?.title ??
      book?.entries.find((e) => e.id === comment.frame)?.name;
    if (name) return name;
    if (comment.frame !== null) return tx("A frame that was removed");
    return comment.page === WHOLE_BOOK
      ? tx("Design book")
      : (book?.pages.find((p) => p.id === comment.page)?.title ?? "");
  });
}

export function PinMark({ comment, open }: { comment: DesignComment; open: boolean }) {
  return (
    <span className={clsx(styles.mark, open && styles.markOpen, comment.state === "resolved" && styles.markDone)}>
      {comment.state === "resolved" ? <Icon name="check" size={12} /> : comment.number}
    </span>
  );
}

export function StateWord({ comment }: { comment: DesignComment }) {
  const tx = useTx();
  if (comment.state === "drawing") return <Tag tone="accent">{tx("Drawing")}</Tag>;
  if (comment.state === "changed") return <Tag tone="success">{tx("Changed")}</Tag>;
  return comment.state === "resolved" ? <Tag tone="quiet">{tx("Resolved")}</Tag> : null;
}

const isToday = (ms: number, now: number) => new Date(ms).toDateString() === new Date(now).toDateString();

export function ThreadMessages({ comment }: { comment: DesignComment }) {
  const tx = useTx();
  const latest = comment.messages.at(-1)?.atMs ?? 0;
  const members = useFactory((s) => s.factory?.members);
  return comment.messages.map((m) => (
    <div key={m.id} className={styles.message}>
      <div>
        <b>
          {tx(
            voiceOf(
              m.author,
              members?.find((x) => x.name === m.author),
            ),
          )}
        </b>{" "}
        <time dateTime={new Date(m.atMs).toISOString()}>
          {isToday(m.atMs, latest) ? clock(m.atMs) : `${day(m.atMs)}, ${clock(m.atMs)}`}
        </time>
        <p>
          <Words>{m.text}</Words>
        </p>
      </div>
    </div>
  ));
}

/** What a change is held against: the entry as it was in an earlier version. */
type Before = NonNullable<ReturnType<typeof useDesign.getState>["compare"]>;

const showBefore = (compare: Before) => useDesign.setState({ compare });

/** What the person can do with the comment. `onBefore` shows the version before it elsewhere than here. */
export function ThreadActions({
  comment,
  onBefore = showBefore,
}: {
  comment: DesignComment;
  onBefore?: (before: Before) => void;
}) {
  const tx = useTx();
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const draft = useFactory((s) => s.drafts[replyDraft(comment.id)] ?? "");
  const entry = useDesign(({ book }) => {
    const frame = book?.frames.find((f) => f.id === comment.frame);
    return book?.entries.find((e) => e.id === (frame?.entry ?? comment.frame) || (frame && e.frame === frame.id));
  });
  if (comment.state === "resolved") return null;
  const before = entry && comment.state === "changed" ? versionBefore(entry, comment.messages[0]?.atMs) : undefined;
  const theirs = comment.messages[0]?.author !== "You";
  const colour = entry?.kind === "colour" && theirs;
  const run = async (step: () => Promise<unknown>) => {
    setBusy(true);
    await step();
    setBusy(false);
  };
  if (asked || draft)
    return (
      <Composer
        compact
        autoFocus={asked}
        place={replyDraft(comment.id)}
        label={tx`Reply to comment ${comment.number}`}
        placeholder={tx("Reply")}
        onCancel={asked && !draft ? () => setAsked(false) : undefined}
        onSend={async (text) => {
          const sent = await sendReply(comment.id, text);
          if (sent) setAsked(false);
          return sent;
        }}
      />
    );
  return (
    <div className={styles.actions}>
      {(comment.state === "changed" || (theirs && comment.state === "open")) && (
        <Button size="small" disabled={busy} onClick={() => void run(() => resolveComment(comment.id))}>
          {comment.state === "changed" ? "Looks right" : colour ? "Good" : "Resolve"}
        </Button>
      )}
      {colour && comment.state === "open" && (
        <Button
          size="small"
          variant="ghost"
          disabled={busy}
          onClick={() => void run(() => sendReply(comment.id, tx`Use this one: ${entry.name}.`))}
        >
          Use this one
        </Button>
      )}
      {before && (
        <Button size="small" variant="ghost" onClick={() => onBefore({ entry: entry!.id, version: before.number })}>
          Show before
        </Button>
      )}
      <Button size="small" variant="ghost" onClick={() => setAsked(true)}>
        Reply
      </Button>
      {!theirs && comment.state === "open" && (
        <Button size="small" variant="ghost" disabled={busy} onClick={() => void run(() => resolveComment(comment.id))}>
          Resolve
        </Button>
      )}
    </div>
  );
}

/** A thread as a card of the comments window. */
export function Thread({ comment, page }: { comment: DesignComment; page?: string }) {
  const tx = useTx();
  const place = usePlace(comment);
  const open = useDesign((s) => s.comment === comment.id);
  return (
    <article
      className={clsx(styles.thread, open && styles.threadOpen)}
      aria-label={tx`Comment ${comment.number}, ${place}`}
    >
      <button
        type="button"
        className={styles.threadHead}
        aria-current={open || undefined}
        onClick={() => openComment(open ? null : comment.id)}
      >
        <PinMark comment={comment} open={open} />
        <span className={styles.place}>{page && page !== place ? `${page} · ${place}` : place}</span>
        <StateWord comment={comment} />
      </button>
      <ThreadMessages comment={comment} />
      <ThreadActions comment={comment} />
    </article>
  );
}
