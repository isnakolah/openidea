/**
 * The person's review of somebody else's pull request: what the Reviewer drafted, picked and
 * changed here and sent with a vote; then the threads on the pull request and what its merge
 * waits for. Nothing is on the pull request before Send.
 */
import { useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { PullRequestReview, TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon, IconButton, Menu, Spinner, tooltipAttrs } from "@/ui";
import { MessageText } from "../shared/MessageText";
import { RoleFace } from "../shared/RoleFace";
import { act } from "../store";
import { editThere } from "./open";
import { isDraft, standing } from "./review";
import { ReviewAside } from "./ReviewAside";
import { ReviewCompose, ReviewTalk } from "./ReviewTalk";
import { ReviewFindings } from "./ReviewFindings";
import { ReviewThreads } from "./ReviewThreads";
import styles from "./ReviewPage.module.css";

export function ReviewPage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const review = detail.review!;
  const task = detail.card.id;
  return (
    <article className={styles.page} data-review={review.id} data-stage={review.stage}>
      <Head detail={detail} review={review} />
      <div className={styles.body}>
        <div className={styles.left}>
          <div className={styles.scroll}>
            <div className={styles.inner}>
              {review.description.trim() && (
                <div className={styles.goal}>
                  <MessageText text={review.description} />
                </div>
              )}
              {review.ticket && (
                <button
                  type="button"
                  className={styles.ticket}
                  disabled={!review.ticket.url}
                  onClick={() => void openExternalUrl(review.ticket!.url!)}
                  {...tooltipAttrs(tx("Open in Jira"))}
                >
                  <Icon name="document" size={14} />
                  <code>{review.ticket.key}</code>
                  <span>{review.ticket.title}</span>
                  <small>{[review.ticket.kind, review.ticketStatus].filter(Boolean).join(", ")}</small>
                </button>
              )}
              {review.problem && <Problem task={task} review={review} />}
              {review.stage === "reading" && review.state === "open" && !review.problem && (
                <p className={styles.reading} role="status">
                  <Spinner size={14} />
                  {tx("The Reviewer reads it and drafts comments. Nothing is posted.")}
                </p>
              )}
              {review.summary && (
                <div className={styles.summary}>
                  <RoleFace role="reviewer" size={18} />
                  <div>
                    <MessageText text={review.summary} />
                  </div>
                </div>
              )}
              <ReviewFindings task={task} review={review} />
              <ReviewThreads task={task} review={review} />
              <ReviewTalk messages={detail.messages} />
            </div>
          </div>
          <ReviewCompose task={task} review={review} />
        </div>
        <ReviewAside detail={detail} review={review} />
      </div>
    </article>
  );
}

function Problem({ task, review }: { task: number; review: PullRequestReview }) {
  const tx = useTx();
  // Nothing of it was read yet, or sending was cut off: what is posted already is not posted again.
  const unread = review.commit === null;
  return (
    <div className={styles.problem} role="alert">
      <Icon name="warning" size={14} />
      <p>
        <b>{unread ? tx("The pull request could not be read.") : tx("That did not work.")}</b> {review.problem}
      </p>
      {unread && (
        <Button size="small" onClick={() => void act({ type: "readReviewAgain", task })}>
          {tx("Try Again")}
        </Button>
      )}
    </div>
  );
}

function Head({ detail, review }: { detail: TaskDetail; review: PullRequestReview }) {
  const tx = useTx();
  const task = detail.card.id;
  const tree = `pr-${review.id}`;
  const ready = detail.workspace.state === "ready";
  const more = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <header className={styles.head}>
      <IconButton action="factory.task.back" icon="arrow-left" />
      <span
        className={styles.chip}
        data-sent={review.stage === "sent" || undefined}
        {...tooltipAttrs(tx("Your review of someone else's pull request"))}
      >
        <Icon name="toolwindow-pull-requests" size={14} />
        {tx(standing(review))}
      </span>
      <span className={styles.number}>{tx`PR ${review.id}`}</span>
      <h1 {...tooltipAttrs(review.title, undefined, true)}>{review.title}</h1>
      <span className={styles.grow} />
      {ready && (
        <button
          type="button"
          className={styles.tree}
          onClick={() => void editThere(task)}
          {...tooltipAttrs(tx`Open the pull request's files in ${tree}, on ${review.source}`)}
        >
          <Icon name="branch" size={14} />
          {tree}
        </button>
      )}
      <IconButton
        ref={more}
        icon="more-horizontal"
        title="More About This Pull Request"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={more}
        placement="bottom-end"
        aria-label={tx("More About This Pull Request")}
        items={[
          {
            label: "Open in Azure DevOps",
            icon: "external-link",
            disabled: !review.url,
            run: () => void openExternalUrl(review.url),
          },
          {
            label: "Open Its Changes",
            icon: "diff",
            run: () => void executeAction("azureDevOps.pullRequest.open", { id: review.id }),
          },
          {
            label: "Run the Pre-review Again",
            icon: "refresh",
            disabled: !isDraft(review),
            hint: "What you kept, changed or wrote stays.",
            run: () => void act({ type: "readReviewAgain", task }),
          },
          { kind: "separator" },
          {
            label: "Stop Reviewing",
            disabled: detail.card.state === "done" || review.stage === "sending",
            run: () =>
              void act({ type: "stopReview", task }).then((done) => done && executeAction("factory.task.back")),
          },
        ]}
      />
    </header>
  );
}
