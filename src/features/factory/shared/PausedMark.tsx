/** Beside a box to the Lead: the factory is paused, and the way out of it. The Lead still answers. */
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { IconButton, tooltipAttrs } from "@/ui";
import { isFixed } from "../board/model";
import { useFactory } from "../store";
import styles from "./LeadAnswer.module.css";

export function PausedMark() {
  const tx = useTx();
  const paused = useFactory((s) => !!s.factory?.paused && !isFixed(s.factory));
  if (!paused) return null;
  return (
    <span className={styles.paused} data-paused-mark="">
      <span {...tooltipAttrs("Nobody works until you resume. The Lead still answers you")}>{tx("Paused")}</span>
      <IconButton
        icon="resume"
        iconSize={14}
        title="Resume the Factory"
        onClick={() => void executeAction("factory.resume")}
      />
    </span>
  );
}
