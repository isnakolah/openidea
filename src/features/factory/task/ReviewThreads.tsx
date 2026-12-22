/** What stands on the pull request: the person's comments with the answers, and those of other reviewers. */
import { useId } from "react";
import { useTx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { CommentThread } from "../shared/CommentThread";
import styles from "./ReviewPage.module.css";

/** The threads are the card's comments: answered and settled as those of any task. */
export function ReviewThreads({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const title = useId();
  const threads = (detail.comments ?? []).filter((c) => c.source === "pullRequest");
  if (!threads.length) return null;
  const there = threads.filter((c) => c.text);
  const own = there.filter((c) => c.own && (c.thread === "active" || c.thread === "pending")).length;
  const all = there.length === 1 ? tx("1 comment") : tx`${there.length} comments`;
  return (
    <section className={styles.section} aria-labelledby={title}>
      <header>
        <h2 id={title}>{tx("On the pull request")}</h2>
        <small>{own ? tx`${all}, ${own} of yours open` : all}</small>
      </header>
      <div className={styles.threads}>
        {threads.map((c) => (
          <div key={c.id} data-thread={c.id} data-state={c.thread ?? undefined}>
            <CommentThread detail={detail} comment={c} />
          </div>
        ))}
      </div>
    </section>
  );
}
