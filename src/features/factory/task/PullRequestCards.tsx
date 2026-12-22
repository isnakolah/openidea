/** The ticket a task is for and the pull request its work waits in, when work lands by pull request. */
import { useTx } from "@/platform/i18n";
import type { PullRequest, TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon } from "@/ui";
import { whenShort } from "../shared/format";
import { Card } from "./parts";
import styles from "./task.module.css";

const STATE: Record<PullRequest["state"], string> = { open: "Open", merged: "Merged", abandoned: "Abandoned" };

function TicketCard({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const { ticket } = detail;
  if (!ticket) return null;
  return (
    <Card icon={<Icon name="code-link" size={14} />} title={ticket.key} side={ticket.kind}>
      <p className={styles.quiet}>{ticket.title}</p>
      {ticket.url && (
        <div className={styles.buttons}>
          <Button size="small" onClick={() => void openExternalUrl(ticket.url!)}>
            {tx("Open the Ticket")}
          </Button>
        </div>
      )}
    </Card>
  );
}

function PullRequestCard({ pr }: { pr: PullRequest }) {
  const tx = useTx();
  const tone = pr.state === "merged" ? "good" : pr.state === "abandoned" ? "warn" : undefined;
  return (
    <Card
      tone={tone}
      icon={<Icon name="toolwindow-pull-requests" size={14} />}
      title={tx`Pull request ${pr.id}`}
      side={tx(STATE[pr.state])}
    >
      <p className={styles.quiet}>{pr.title}</p>
      <ul className={styles.files}>
        <li>
          <code>{pr.source}</code>
          <em>{tx`into ${pr.target}`}</em>
        </li>
        {pr.state === "open" && (
          <>
            <li>
              <span>{tx("Approvals")}</span>
              <em>{pr.rejections > 0 ? tx`${pr.approvals}, ${pr.rejections} rejected` : `${pr.approvals}`}</em>
            </li>
            <li>
              <span>{tx("Open comments")}</span>
              <em>{`${pr.threads}`}</em>
            </li>
            {pr.checks && (
              <li>
                <span>{tx("Checks")}</span>
                <em>{pr.checks}</em>
              </li>
            )}
          </>
        )}
        <li>
          <span>{tx`Candidate ${pr.candidate}`}</span>
          <em>{tx`pushed ${whenShort(pr.openedMs)}`}</em>
        </li>
      </ul>
      {pr.state === "open" && pr.threads > 0 && (
        <p className={styles.quiet}>
          {tx("A Builder fixes what reviewers asked for. Replies in the pull request are yours.")}
        </p>
      )}
      {pr.url && (
        <div className={styles.buttons}>
          <Button size="small" onClick={() => void openExternalUrl(pr.url!)}>
            {tx("Open the Pull Request")}
          </Button>
        </div>
      )}
    </Card>
  );
}

export function PullRequestCards({ detail }: { detail: TaskDetail }) {
  const pr = detail.card.pullRequest;
  if (!detail.ticket && !pr) return null;
  return (
    <>
      <TicketCard detail={detail} />
      {pr && <PullRequestCard pr={pr} />}
    </>
  );
}
