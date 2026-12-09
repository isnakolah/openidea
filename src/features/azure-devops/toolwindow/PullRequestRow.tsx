/**
 * A list row. First line: the title (issue ids linked through Settings › Version Control ›
 * Issue Navigation) and, on the right, the state tag and the vote summary. Second line, one
 * size smaller and grey: `!id · author · source → target · created date`.
 */
import { memo, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import type { AdoPrSummary } from "@/platform/ipc";
import { formatPrettyDay } from "@/platform/dateFormat";
import { tx } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import { useWorkflowSettings } from "@/platform/workflowSettings";
import { linkifyIssues } from "@/features/vcs/issueLinks";
import { Icon } from "@/ui";
import { prTag, voteSummary, type PrTag } from "../data/model";
import styles from "./PullRequests.module.css";

/** Sets the full title as the tooltip only while it is cut off. */
function titleTooltip(e: PointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  if (el.scrollWidth > el.clientWidth) el.dataset.tooltip = el.textContent ?? "";
  else delete el.dataset.tooltip;
}

function Title({ text }: { text: string }) {
  const links = useWorkflowSettings((s) => s.vcs.issueNavigation);
  if (!links.length) return text;
  return linkifyIssues(text, links).map((seg, i): ReactNode =>
    typeof seg === "string" ? (
      seg
    ) : (
      <a
        // oxlint-disable-next-line react/no-array-index-key -- issue links can repeat; position is the identity
        key={i}
        href={seg.url}
        className={styles.issueLink}
        data-tooltip={seg.url}
        onClick={(e: MouseEvent) => {
          e.preventDefault();
          e.stopPropagation();
          void openExternalUrl(seg.url).catch(() => undefined);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        {seg.text}
      </a>
    ),
  );
}

function tagText(tag: Exclude<PrTag, null>): string {
  switch (tag) {
    case "draft":
      return tx("Draft");
    case "completed":
      return tx("Completed");
    case "abandoned":
      return tx("Abandoned");
    case "conflicts":
      return tx("Conflicts");
  }
}

function Votes({ pr }: { pr: AdoPrSummary }) {
  const { approved, suggestions, waiting, rejected, requiredPending } = voteSummary(pr.reviewers);
  const parts: string[] = [];
  if (approved) parts.push(tx`Approved: ${approved}`);
  if (suggestions) parts.push(tx`Approved with suggestions: ${suggestions}`);
  if (waiting) parts.push(tx`Waiting for author: ${waiting}`);
  if (rejected) parts.push(tx`Rejected: ${rejected}`);
  if (requiredPending) parts.push(tx`Required reviewers without a vote: ${requiredPending}`);
  if (!parts.length) return null;
  const yes = approved + suggestions;
  return (
    <span className={styles.votes} data-tooltip={parts.join("\n")}>
      {yes > 0 && (
        <span className={styles.vote} data-vote="approved">
          <Icon name="check" size={14} />
          {yes}
        </span>
      )}
      {waiting > 0 && (
        <span className={styles.vote} data-vote="waiting">
          <Icon name="warning" size={14} />
          {waiting}
        </span>
      )}
      {rejected > 0 && (
        <span className={styles.vote} data-vote="rejected">
          <Icon name="close" size={14} />
          {rejected}
        </span>
      )}
      {requiredPending > 0 && yes + waiting + rejected === 0 && (
        <span className={styles.vote} data-vote="pending">
          {requiredPending}
        </span>
      )}
    </span>
  );
}

export const PullRequestRow = memo(function PullRequestRow({ pr }: { pr: AdoPrSummary }) {
  const tag = prTag(pr);
  const created = Date.parse(pr.createdAt);
  const branches = pr.sourceBranch + " → " + pr.targetBranch;
  return (
    <div className={styles.row} data-pr={pr.id}>
      <div className={styles.line}>
        <span className={styles.title} onPointerEnter={titleTooltip}>
          <Title text={pr.title} />
        </span>
        <span className={styles.right}>
          {tag && (
            <span className={styles.tag} data-tag={tag}>
              {tagText(tag)}
            </span>
          )}
          <Votes pr={pr} />
        </span>
      </div>
      <div className={styles.info}>
        <span className={styles.id}>!{pr.id}</span>
        <span>{pr.author.displayName}</span>
        <span className={styles.branches} data-tooltip={branches}>
          {branches}
        </span>
        {Number.isFinite(created) && <span>{formatPrettyDay(created)}</span>}
      </div>
    </div>
  );
});
