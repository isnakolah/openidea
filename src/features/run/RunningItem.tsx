import type { CSSProperties } from "react";
import { BarButton } from "@/ui";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { useOtherProcesses } from "./processes";
import { useRun } from "./store";
import styles from "./RunControl.module.css";

/** The count says the rest; more dots would only widen the item. */
const MAX_DOTS = 3;

/**
 * Title bar, left of the run control: what runs besides the selected configuration. It opens the
 * chooser, which lists every process with its own Restart and Stop.
 */
export function RunningItem() {
  const tx = useTx();
  const others = useOtherProcesses();
  const open = useRun((s) => s.chooserOpen);
  const count = others.length;
  if (count === 0) return null;
  const names = others.map((p) => p.name).join(", ");
  const label = tx`Also running: ${names}`;
  return (
    <BarButton
      variant="title"
      className={styles.others}
      tooltip={label}
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={open}
      data-run-others=""
      onClick={() => void executeAction("run.chooseConfig", "select")}
    >
      <span className={styles.dots} aria-hidden="true">
        {others.slice(0, MAX_DOTS).map((p) => (
          <span key={p.key} className={styles.smallDot} style={{ "--run-dot": p.color } as CSSProperties} />
        ))}
      </span>
      <span data-toolbar-label="" className={styles.othersCount}>
        {tx`+${count} running`}
      </span>
    </BarButton>
  );
}
