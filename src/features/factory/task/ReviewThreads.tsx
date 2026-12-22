/** What stands on the pull request: the person's comments with the answers, and those of other reviewers. */
import { useEffect, useId, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { PullRequestReview } from "@/platform/ipc";
import { hasPrimaryModifier } from "@/platform/keymap";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, copyText } from "@/ui";
import { askLeadAbout } from "../board/leadAsk";
import { CommentCard } from "../shared/CommentCard";
import { act, setDraft, useFactory } from "../store";
import { isOpenThread, isOwnThread, threadCard, type ThreadDoes } from "./review";
import { openInDiff } from "./ReviewFindings";
import styles from "./ReviewPage.module.css";

export function ReviewThreads({ task, review }: { task: number; review: PullRequestReview }) {
  const tx = useTx();
  const title = useId();
  const [replying, setReplying] = useState<number | null>(null);
  const { threads } = review;
  if (!threads.length) return null;
  const own = threads.filter((t) => isOwnThread(t) && isOpenThread(t)).length;
  const all = threads.length === 1 ? tx("1 comment") : tx`${threads.length} comments`;
  const does: ThreadDoes = {
    openFile: (path, line) => openInDiff(review.id, path, line),
    openUrl: (url) => void openExternalUrl(url),
    copy: (text) => void copyText(text),
    reply: setReplying,
    setState: (thread, state) => void act({ type: "setReviewThread", task, thread, state }),
    askLead: (label, text) => askLeadAbout({ label, text, task }),
  };
  return (
    <section className={styles.section} aria-labelledby={title}>
      <header>
        <h2 id={title}>{tx("On the pull request")}</h2>
        <small>{own ? tx`${all}, ${own} of yours open` : all}</small>
      </header>
      <div className={styles.threads}>
        {threads.map((t) => (
          <div key={t.id} data-thread={t.id} data-state={t.state}>
            <CommentCard view={threadCard(review, t, does, tx)}>
              {replying === t.id && <Reply task={task} thread={t.id} onDone={() => setReplying(null)} />}
            </CommentCard>
          </div>
        ))}
      </div>
    </section>
  );
}

function Reply({ task, thread, onDone }: { task: number; thread: number; onDone: () => void }) {
  const tx = useTx();
  const place = `review:${task}:${thread}`;
  const text = useFactory((s) => s.drafts[place] ?? "");
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => field.current?.focus(), []);
  const send = async () => {
    if (sending || !text.trim()) return;
    setSending(true);
    const receipt = await act({ type: "reviewThreadReply", task, thread, text: text.trim() });
    setSending(false);
    // What was not taken stays in the box.
    if (!receipt) return;
    setDraft(place, "");
    onDone();
  };
  return (
    <div className={styles.words}>
      <textarea
        ref={field}
        rows={2}
        value={text}
        aria-label={tx("Reply on the pull request")}
        placeholder={tx("Reply on the pull request")}
        onChange={(e) => setDraft(place, e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && hasPrimaryModifier(e)) {
            e.preventDefault();
            void send();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onDone();
          }
        }}
      />
      <div>
        <Button size="small" variant="primary" disabled={sending || !text.trim()} onClick={() => void send()}>
          {tx("Reply")}
        </Button>
        <Button size="small" onClick={onDone}>
          {tx("Cancel")}
        </Button>
      </div>
    </div>
  );
}
