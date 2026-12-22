/** On the agents' tab while someone works, whatever the tab shows. */
import { useTx } from "@/platform/i18n";
import { useAgentRows } from "@/workbench/contributions";
import styles from "./WorkingDot.module.css";

export function WorkingDot() {
  const tx = useTx();
  const rows = useAgentRows();
  // A row with others under it works through them.
  const working = rows.filter((r) => r.mark === "working" && !rows.some((c) => c.parent === r.key)).length;
  if (!working) return null;
  const label = tx`${working} working`;
  return <span className={styles.dot} role="img" aria-label={label} title={label} />;
}
