/**
 * The person's review of somebody else's pull request: what the Reviewer drafted, picked and
 * changed here and sent with a vote; then the threads on the pull request and what its merge
 * waits for. Nothing is on the pull request before Send.
 */
import { useRef, useState, type RefObject } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { PullRequestReview, TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon, IconButton, Menu, Spinner, tooltipAttrs } from "@/ui";
import { WrittenText } from "../shared/MessageText";
import { People } from "../shared/people";
import { CodeText } from "../shared/ui";
import { act, useFactory } from "../store";
import { editThere } from "./open";
import { isDraft, openTicket, standing } from "./review";
import { ReviewAside } from "./ReviewAside";
import { ReviewBox } from "./ReviewBox";
import { ReviewFindings } from "./ReviewFindings";
import { ReviewTalk } from "./ReviewTalk";
import { ReviewThreads } from "./ReviewThreads";
import styles from "./ReviewPage.module.css";

/** What a person reads one by one on the page: threads and messages. */
const ITEMS = "[data-thread], [data-said]";
const nameOf = (el: HTMLElement) => el.dataset.thread ?? el.dataset.said;

/** Brings what the person just sent into view, where it appears. */
function useBring(page: RefObject<HTMLElement | null>) {
  const items = () => [...(page.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])];
  return () => {
    const before = new Set(items().map(nameOf));
    return () =>
      void requestAnimationFrame(() => {
        const made = items().findLast((el) => el.dataset.own !== undefined && !before.has(nameOf(el)));
        made?.scrollIntoView({ block: "nearest" });
      });
  };
}

export function ReviewPage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const review = detail.review!;
  const task = detail.card.id;
  const page = useRef<HTMLElement>(null);
  const bring = useBring(page);
  const members = useFactory((s) => s.factory?.members);
  return (
    <article ref={page} className={styles.page} data-review={review.id} data-stage={review.stage}>
      <Head detail={detail} review={review} />
      <div className={styles.body}>
        <div className={styles.left}>
          <div className={styles.scroll} data-task-scroll="" tabIndex={-1}>
            <div className={styles.inner}>
              {review.description.trim() && (
                <div className={styles.goal}>
                  <WrittenText text={review.description} />
                </div>
              )}
              {review.ticket && (
                <button
                  type="button"
                  className={styles.ticket}
                  onClick={() => openTicket(review.ticket!)}
                  {...tooltipAttrs("Opens the ticket")}
                >
                  <Icon name="ticket" size={14} />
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
              <ReviewFindings task={task} review={review} />
              <ReviewThreads detail={detail} />
              <People.Provider value={members?.length ? members : detail.people}>
                <ReviewTalk messages={detail.messages} />
              </People.Provider>
            </div>
          </div>
          <ReviewBox task={task} pr={review.id} beforeSend={bring} />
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
        <b>{unread ? tx("The pull request could not be read.") : tx("That did not work.")}</b>{" "}
        <CodeText>{review.problem ?? ""}</CodeText>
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
      <IconButton action="factory.task.back" icon="chevron-left" />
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
            label: "Open on the Pull Request",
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
