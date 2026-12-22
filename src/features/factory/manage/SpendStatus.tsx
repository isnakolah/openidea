import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { Icon, tooltipAttrs } from "@/ui";
import { useFactory } from "../store";
import { meterRows } from "./limits";
import styles from "./manage.module.css";

/** "$21 of $60" in the status bar; the tooltip names what else is limited. */
export function SpendStatus() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  if (!factory || factory.external !== "none") return null;
  const rows = meterRows(factory.usage, factory.host);
  const spend = rows.at(-1)!;
  const full = rows.some((r) => r.meter.limit !== null && r.meter.used >= r.meter.limit);
  return (
    <button
      type="button"
      className={styles.status}
      data-full={full || undefined}
      aria-label={tx`Factory limits: ${spend.use} spent`}
      onClick={() => void executeAction("factory.limits.open")}
      {...tooltipAttrs(rows.map((r) => `${tx(r.name)}: ${r.use}`).join("\n"), undefined, true)}
    >
      <Icon name="toolwindow-profiler" size={14} />
      {spend.use}
    </button>
  );
}
