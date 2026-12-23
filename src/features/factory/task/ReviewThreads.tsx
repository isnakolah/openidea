/** What stands on the pull request: the person's comments with the answers, and those of other reviewers. */
import { useEffect, useId, useRef } from "react";
import { useTx } from "@/platform/i18n";
import type { TaskComment, TaskDetail } from "@/platform/ipc";
import { CommentThread } from "../shared/CommentThread";
import { lostFocus } from "./review";
import styles from "./ReviewPage.module.css";

const NONE: readonly TaskComment[] = [];

/** A comment that is deleted while it has the keyboard hands it to the one that takes its place. */
function useNeighbour(threads: readonly TaskComment[]) {
  const list = useRef<HTMLDivElement>(null);
  const ids = threads.map((c) => c.id).join("\n");
  const was = useRef(ids);
  useEffect(() => {
    const before = was.current.split("\n");
    was.current = ids;
    const now = ids.split("\n");
    const gone = before.findIndex((id) => !now.includes(id));
    // One that was posted has a new id, and none is missing.
    if (gone < 0 || now.length >= before.length || !lostFocus(list.current)) return;
    const next = list.current!.children[Math.min(gone, now.length - 1)];
    (next as HTMLElement | undefined)?.focus();
  }, [ids]);
  return list;
}

/** The threads are the card's comments: answered and settled as those of any task. */
export function ReviewThreads({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const title = useId();
  const found = (detail.comments ?? NONE).filter((c) => c.source === "pullRequest");
  // The person's own come first: those are what the review waits for.
  const threads = [...found.filter((c) => c.own || !c.text), ...found.filter((c) => !c.own && c.text)];
  const list = useNeighbour(threads);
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
      <div ref={list} className={styles.threads}>
        {threads.map((c) => (
          <div
            key={c.id}
            tabIndex={-1}
            data-thread={c.id}
            data-state={c.thread ?? undefined}
            data-own={c.own || !c.text || undefined}
          >
            <CommentThread detail={detail} comment={c} />
          </div>
        ))}
      </div>
    </section>
  );
}
