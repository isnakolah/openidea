/** Beside the review: where it stands, who else reviews, and what the merge still waits for. */
import type { ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type { PullRequestReview, PullRequestReviewer, TaskDetail } from "@/platform/ipc";
import { Icon, tooltipAttrs } from "@/ui";
import { useStamp } from "../shared/format";
import { worded } from "../shared/hostWords";
import { withNames } from "../shared/names";
import { PersonFace, RoleFace } from "../shared/RoleFace";
import { editThere } from "./open";
import { mergeOf, openTicket, standing, votedAs } from "./review";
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
  const merge = mergeOf(review, tx, useStamp());
  const { given, needed } = merge.approvals;
  const { ticket, files, added, removed } = review;
  const { note } = detail.workspace;
  const over = review.state !== "open";
  const count = files === 1 ? tx("1 file") : tx`${files} files`;
  return (
    <aside className={styles.aside} aria-label={tx("Properties")}>
      <dl>
        <Row label={tx("Status")}>
          <Icon name="toolwindow-pull-requests" size={14} className={styles.request} />
          <span>{tx(standing(review))}</span>
        </Row>
        {review.author && (
          <Row label={tx("Author")}>
            <PersonFace name={review.author} size={16} source="pullRequest" />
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
              <span className={styles.quiet}>{tx`${given} of ${needed}`}</span>
            </>
          )}
        </h3>
        <ul>
          {review.reviewers.map((r) => (
            <Reviewer key={r.name} reviewer={r} />
          ))}
        </ul>
        {!review.reviewers.length && <p className={styles.quiet}>{tx("Nobody yet")}</p>}
      </section>
      {!over && (
        <section aria-label={tx("To merge")} data-merge={merge.ready ? "ready" : "waits"}>
          <h3>
            {tx("To merge")}
            <span className={styles.grow} />
            <strong className={styles.toned} data-tone={merge.ready ? "ok" : "warn"} role="status">
              <Icon name={merge.ready ? "check" : "warning"} size={12} />
              {merge.headline}
            </strong>
          </h3>
          <ul>
            {merge.rows.map((r) => (
              <li key={r.id} className={styles.policy}>
                <span
                  className={r.ok ? styles.met : styles.unmet}
                  role="img"
                  aria-label={r.ok ? tx("Done") : tx("To do")}
                >
                  {r.ok && <Icon name="check" size={14} />}
                </span>
                <span>{r.label}</span>
                <span className={styles.note} {...tooltipAttrs(r.value, undefined, true)}>
                  {r.value}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <dl>
        {ticket && (
          <Row label={tx("Jira")}>
            <Icon name="ticket" size={14} className={styles.info} />
            <button type="button" className={styles.link} onClick={() => openTicket(ticket)}>
              <code>{ticket.key}</code>
            </button>
            {review.ticketStatus && <small>{review.ticketStatus}</small>}
          </Row>
        )}
        {review.source && (
          <Row label={tx("Branch")}>
            <Icon name="branch" size={14} className={styles.muted} />
            <code {...tooltipAttrs(review.source, undefined, true)}>{review.source}</code>
          </Row>
        )}
        {review.target && (
          <Row label={tx("Into")}>
            <Icon name="git-merge" size={14} className={styles.muted} />
            <code>{review.target}</code>
          </Row>
        )}
        {detail.workspace.state === "ready" && (
          <Row label={tx("Worktree")}>
            <Icon name="folder" size={14} className={styles.muted} />
            <button
              type="button"
              className={styles.place}
              onClick={() => void editThere(detail.card.id)}
              {...tooltipAttrs(note ? withNames(worded(note)) : tx("Edit There"), undefined, true)}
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
              {...tooltipAttrs(tx("Open Its Changes"), undefined, true)}
            >
              {`${count}${t("factory.comma")}+${added} −${removed}`}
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
      {r.me ? <RoleFace role="person" size={18} /> : <PersonFace name={r.name} size={18} source="pullRequest" />}
      <div>
        <span>{r.me ? tx("You") : r.name}</span>
        <small>
          <i className={styles.toned} data-tone={tone}>
            <Icon name={icon} size={12} />
          </i>
          <span>{tx(label)}</span>
        </small>
      </div>
      {r.required && <small>{tx("Required")}</small>}
    </li>
  );
}
