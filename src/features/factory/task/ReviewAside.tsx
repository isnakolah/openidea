/** Beside the review: where it stands, who else reviews, and what the merge still waits for. */
import type { ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { PullRequestReview, PullRequestReviewer, TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Icon, tooltipAttrs } from "@/ui";
import { PersonFace, RoleFace } from "../shared/RoleFace";
import { editThere } from "./open";
import { mergeOf, standing, votedAs } from "./review";
import styles from "./ReviewPage.module.css";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.prop}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function ReviewAside({ detail, review }: { detail: TaskDetail; review: PullRequestReview }) {
  const tx = useTx();
  const merge = mergeOf(review, tx);
  const { given, needed } = merge.approvals;
  const { ticket, files, added, removed } = review;
  const over = review.state !== "open";
  const count = files === 1 ? tx("1 file") : tx`${files} files`;
  return (
    <aside className={styles.aside} aria-label={tx("About the pull request")}>
      <dl>
        <Row label={tx("Status")}>
          <Icon name="toolwindow-pull-requests" size={14} />
          <span>{tx(standing(review))}</span>
        </Row>
        {review.author && (
          <Row label={tx("Author")}>
            <PersonFace name={review.author} size={16} />
            <span>{review.author}</span>
          </Row>
        )}
      </dl>
      <section aria-label={tx("Reviewers")}>
        <h3>
          {tx("Reviewers")}
          <span className={styles.grow} />
          {needed > 0 && (
            <>
              <span className={styles.pips} aria-hidden>
                {Array.from({ length: needed }, (_, i) => (
                  <i key={i} data-given={i < given || undefined} />
                ))}
              </span>
              <small>{tx`${given} of ${needed}`}</small>
            </>
          )}
        </h3>
        <ul>
          {review.reviewers.map((r) => (
            <Reviewer key={r.name} reviewer={r} />
          ))}
        </ul>
        {!review.reviewers.length && <p>{tx("Nobody yet")}</p>}
      </section>
      {!over && (
        <section aria-label={tx("To merge")} data-merge={merge.ready ? "ready" : "waits"}>
          <h3>
            {tx("To merge")}
            <span className={styles.grow} />
            <small data-tone={merge.ready ? "ok" : "warn"} role="status">
              {merge.headline}
            </small>
          </h3>
          <dl>
            {merge.rows.map((r) => (
              <Row key={r.id} label={r.label}>
                <span
                  className={r.ok ? styles.met : styles.unmet}
                  role="img"
                  aria-label={r.ok ? tx("Done") : tx("To do")}
                >
                  {r.ok && <Icon name="check" size={14} />}
                </span>
                <span {...tooltipAttrs(r.value, undefined, true)}>{r.value}</span>
              </Row>
            ))}
          </dl>
        </section>
      )}
      <dl>
        {ticket && (
          <Row label={tx("Jira")}>
            <button
              type="button"
              className={styles.link}
              disabled={!ticket.url}
              onClick={() => void openExternalUrl(ticket.url!)}
            >
              <code>{ticket.key}</code>
            </button>
            {review.ticketStatus && <small>{review.ticketStatus}</small>}
          </Row>
        )}
        {review.source && (
          <Row label={tx("Branch")}>
            <Icon name="branch" size={14} />
            <code {...tooltipAttrs(review.source, undefined, true)}>{review.source}</code>
          </Row>
        )}
        {review.target && (
          <Row label={tx("Into")}>
            <Icon name="git-merge" size={14} />
            <code>{review.target}</code>
          </Row>
        )}
        {detail.workspace.state === "ready" && (
          <Row label={tx("Worktree")}>
            <button
              type="button"
              className={styles.link}
              onClick={() => void editThere(detail.card.id)}
              {...tooltipAttrs(detail.workspace.note ?? tx("Edit There"))}
            >
              <code>{`pr-${review.id}`}</code>
            </button>
          </Row>
        )}
      </dl>
      {files > 0 && (
        <dl>
          <Row label={tx("Changes")}>
            <button
              type="button"
              className={styles.link}
              onClick={() => void executeAction("azureDevOps.pullRequest.open", { id: review.id })}
              {...tooltipAttrs(tx("Open Its Changes"))}
            >
              {`${count}, +${added} −${removed}`}
            </button>
          </Row>
        </dl>
      )}
    </aside>
  );
}

function Reviewer({ reviewer: r }: { reviewer: PullRequestReviewer }) {
  const tx = useTx();
  const { label, icon, tone } = votedAs(r.vote);
  return (
    <li className={styles.reviewer}>
      {r.me ? <RoleFace role="person" size={18} /> : <PersonFace name={r.name} size={18} />}
      <div>
        <span>{r.me ? tx("You") : r.name}</span>
        <small data-tone={tone}>
          <Icon name={icon} size={12} />
          {tx(label)}
        </small>
      </div>
      {r.required && <small>{tx("Required")}</small>}
    </li>
  );
}
