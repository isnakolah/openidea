/**
 * The `ticketEdit` card: the agent edited the ticket tab's local copy of a ticket. It says what
 * changed and offers the tab's Show diff and Undo (`workflow.card.ticketEdit.showDiff` / `.undo`);
 * nothing reaches Jira until the user clicks Update in Jira in the tab.
 */
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { Button } from "@/ui";
import { ChatCardUpdated } from "@/workbench/ChatCardUpdated";
import type { ChatCardProps } from "@/workbench/contributions";
import { isIssueKey, OPEN_TICKET_ACTION } from "./ticketData";
import { ticketChipLabel } from "./ticketModel";
import styles from "./TicketCard.module.css";

interface TicketEditData {
  ticketKey?: unknown;
  summary?: unknown;
  fields?: unknown;
}

export function ticketEditData(data: unknown): { key: string; summary: string | null; fields: string[] } | null {
  const d = (typeof data === "object" && data !== null ? data : {}) as TicketEditData;
  const key = typeof d.ticketKey === "string" ? d.ticketKey.trim().toUpperCase() : "";
  if (!isIssueKey(key)) return null;
  const fields = Array.isArray(d.fields)
    ? d.fields.filter((f): f is string => typeof f === "string" && !!f.trim())
    : [];
  return { key, summary: typeof d.summary === "string" && d.summary.trim() ? d.summary : null, fields };
}

export function TicketEditCard({ card, runAction, fallback }: ChatCardProps) {
  const t = useTx();
  const data = ticketEditData(card.data);
  if (!data) return fallback;
  const active = card.state === "active";
  return (
    <section
      className={clsx(styles.card, card.state === "dismissed" && styles.dismissed)}
      data-workflow-card="ticketEdit"
      aria-label={card.title ?? t("Edited the ticket tab")}
    >
      <div className={styles.head}>
        <button
          type="button"
          className={clsx(styles.link, styles.key)}
          onClick={() => void executeAction(OPEN_TICKET_ACTION, { key: data.key })}
        >
          {ticketChipLabel(data.key)}
        </button>
        <span className={styles.meta}>{card.title ?? t("Edited the ticket tab")}</span>
        <span className={styles.spacer} />
        <ChatCardUpdated updatedMs={card.updatedMs} />
      </div>
      {data.summary && <p className={styles.text}>{data.summary}</p>}
      {data.fields.length > 0 && (
        <div className={styles.head}>
          {data.fields.map((f) => (
            <span key={f} className={styles.pill}>
              {f}
            </span>
          ))}
        </div>
      )}
      <span className={styles.meta}>{t("Nothing is sent to Jira until you click Update in Jira.")}</span>
      {active && (
        <div className={styles.head}>
          <Button size="small" onClick={() => runAction("showDiff", { name: "Show diff" })}>
            {t("Show diff")}
          </Button>
          <Button size="small" onClick={() => runAction("undo", { name: "Undo" })}>
            {t("Undo")}
          </Button>
        </div>
      )}
    </section>
  );
}
