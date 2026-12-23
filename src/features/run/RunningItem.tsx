import type { CSSProperties } from "react";
import { BarButton } from "@/ui";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { useWorkPlaces } from "@/workbench/contributions";
import { inPlaceText, placeName } from "./places";
import { placeOfProcess, useOtherProcesses } from "./processes";
import { useRun } from "./store";
import styles from "./RunControl.module.css";

/**
 * Title bar, just before the run control and outside its width: how many processes run besides the
 * one on top. It opens the chooser, which lists them first, each with its own Restart and Stop.
 */
export function RunningItem() {
  const tx = useTx();
  const others = useOtherProcesses();
  const factory = useWorkPlaces((s) => s.factory);
  const open = useRun((s) => s.chooserOpen);
  const count = others.length;
  if (count === 0) return null;
  const names = others.map((p) => (factory ? inPlaceText(p.name, placeName(placeOfProcess(p))) : p.name)).join(", ");
  const label = tx`Also running: ${names}`;
  // The newest of them: the one that would come to the top if this one stopped.
  const newest = others.at(-1)!;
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
      <span
        className={styles.smallDot}
        style={factory ? undefined : ({ "--run-dot": newest.color } as CSSProperties)}
        aria-hidden="true"
      />
      <span className={styles.othersCount}>{`+${count}`}</span>
    </BarButton>
  );
}
