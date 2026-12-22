/** The ticket a task came from, in a row; opened, all that Jira says of it. */
import { useId, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { CardUpdate, JiraIssue, Ticket } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Icon, tooltipAttrs } from "@/ui";
import { duration, useNow } from "../shared/format";
import { MessageText } from "../shared/MessageText";
import styles from "./JiraText.module.css";

interface JiraTextProps {
  ticket: Ticket;
  issue: JiraIssue | null;
  open?: boolean;
  /** What changed in Jira since the person looked. */
  update?: CardUpdate | null;
}

/** "Changed 6 min ago: Ida Holm: Moved from ToDo to Testing". */
function Changed({ update }: { update: CardUpdate }) {
  const tx = useTx();
  const age = duration(useNow() - update.atMs);
  const what = update.kind === "comment" ? update.text : tx(update.text);
  return (
    <p className={styles.changed} data-update={update.kind}>
      <i aria-hidden="true" />
      <span>{tx`Changed ${age} ago: ${update.who ? `${update.who}: ${what}` : what}`}</span>
    </p>
  );
}

export function JiraText({ ticket, issue, open: first, update }: JiraTextProps) {
  const tx = useTx();
  const id = useId();
  const [open, setOpen] = useState(first ?? false);
  const url = issue?.url ?? ticket.url;
  const kind = issue?.type ?? ticket.kind;
  const meta = [kind, issue?.status?.name].filter(Boolean).join(", ");
  const by = issue?.reporter?.displayName;
  const priority = issue?.priority?.toLowerCase();
  const reported = by && priority ? tx`Reported by ${by}, ${priority} priority` : by ? tx`Reported by ${by}` : null;
  // The sprint's name is Jira's own.
  const people = [reported, issue?.sprint].filter(Boolean).join(", ");
  const reads = !!issue && !!(issue.description || issue.acceptance.length);
  return (
    <section className={styles.ticket} aria-label={tx("Jira ticket")}>
      <header>
        <Icon name="issue-open" size={14} />
        {url ? (
          <button
            type="button"
            className={styles.key}
            onClick={() => void openExternalUrl(url)}
            {...tooltipAttrs("Opens the ticket")}
          >
            {ticket.key}
          </button>
        ) : (
          <span className={styles.key}>{ticket.key}</span>
        )}
        <span className={styles.title}>{issue?.summary ?? ticket.title}</span>
        {meta && <small>{meta}</small>}
        {reads && (
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            onClick={() => setOpen(!open)}
          >
            {open ? tx("Less") : tx("Read")}
            <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
          </button>
        )}
      </header>
      {update && <Changed update={update} />}
      {open && reads && (
        <div id={id} className={styles.body}>
          {issue.description && <MessageText text={issue.description} />}
          {issue.acceptance.length > 0 && (
            <>
              <small>{tx("Acceptance criteria")}</small>
              <ul>
                {issue.acceptance.map((a) => (
                  <li key={a}>
                    <MessageText text={a} />
                  </li>
                ))}
              </ul>
            </>
          )}
          {people && <small>{people}</small>}
        </div>
      )}
    </section>
  );
}
