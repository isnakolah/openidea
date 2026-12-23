/** The key of the ticket a page is about. It is on its own page already, so it leads to Jira. */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import { Icon, tooltipAttrs } from "@/ui";
import styles from "./TicketKey.module.css";

export function TicketKey({
  ticket,
  url,
  text = ticket,
  icon,
  className,
}: {
  ticket: string;
  /** Not known until the ticket was read, or never: then there is nowhere to go. */
  url: string | null;
  text?: string;
  icon?: boolean;
  className?: string;
}) {
  const tx = useTx();
  return (
    <button
      type="button"
      className={clsx(styles.key, className)}
      disabled={!url}
      onClick={(e) => {
        e.stopPropagation();
        if (url) void openExternalUrl(url);
      }}
      {...tooltipAttrs(
        url ? tx`A Jira issue, linked automatically. Opens ${ticket} in Jira` : undefined,
        undefined,
        true,
      )}
    >
      {icon && <Icon name="ticket" size={14} />}
      <span>{text}</span>
    </button>
  );
}
