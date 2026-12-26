/**
 * One message of the Lead, inline on a page: who says it, when and about what, what it proposes,
 * and a way to go on talking about it in the Lead's own window. The Lead is the only voice here.
 */
import type { ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import { Button } from "@/ui";
import { askLeadAbout } from "../../board/leadAsk";
import { RoleFace } from "../../shared/RoleFace";
import { clock } from "../../shared/format";
import styles from "./parts.module.css";

interface LeadNoteProps {
  /** What the Lead says. */
  children: ReactNode;
  /** When it said it, in ms. */
  at?: number | null;
  /** What it is about, as a name: "ORD-812 in nonprod". */
  about?: string;
  /** Quoted over the Lead's message box by Ask the Lead about this. */
  quote: { label: string; text: string; task?: number | null };
  /** What the note proposes, as buttons before Ask the Lead about this. */
  actions?: ReactNode;
}

export function LeadNote({ children, at, about, quote, actions }: LeadNoteProps) {
  const tx = useTx();
  return (
    <section className={styles.lead} aria-label={tx("Lead")}>
      <header className={styles.leadHead}>
        <RoleFace role="lead" size={18} />
        <b className={styles.leadName}>{tx("Lead")}</b>
        {at != null && <time dateTime={new Date(at).toISOString()}>{clock(at)}</time>}
        {about && <span className={styles.leadAbout}>{tx`about ${about}`}</span>}
      </header>
      <div className={styles.leadText}>{children}</div>
      <div className={styles.leadActions}>
        {actions}
        <Button size="small" variant="ghost" onClick={() => askLeadAbout(quote)}>
          Ask the Lead about this
        </Button>
      </div>
    </section>
  );
}
