/** Starting something: the box of whoever gets it, in place of a conversation. */
import { useTx } from "@/platform/i18n";
import { agentRecipients, useAgentPlace, useAgentRevision } from "@/workbench/contributions";
import styles from "./AgentsWindow.module.css";

export function NewMessage() {
  const tx = useTx();
  const writing = useAgentPlace((s) => s.writing);
  useAgentRevision();
  const to = agentRecipients().find((r) => r.id === writing);
  if (!to) return null;
  // Yours share one box: choosing where they work keeps it, and what is typed in it.
  const { Compose } = to;
  return (
    <section
      className={styles.conversation}
      aria-label={tx("New")}
      data-agents-new=""
      onKeyDown={(e) => {
        // What the box itself has open (a list, a menu) takes the first Escape.
        if (e.key !== "Escape" || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
        e.preventDefault();
        e.stopPropagation();
        useAgentPlace.setState({ writing: null });
      }}
    >
      <div className={styles.title}>
        <h3 className={styles.name}>{tx("New")}</h3>
      </div>
      <div className={styles.body}>
        <Compose />
      </div>
    </section>
  );
}
