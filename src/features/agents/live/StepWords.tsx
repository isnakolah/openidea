/** Where a session is among its steps, in one line: "Step 5 of 8: drop a table". */
import { useTx } from "@/platform/i18n";
import { tooltipAttrs } from "@/ui";
import { placeInTurn, type Step } from "../follow/steps";
import styles from "./Live.module.css";

export function StepWords({ steps }: { steps: readonly Step[] }) {
  const tx = useTx();
  const step = steps.at(-1);
  const at = placeInTurn(steps, step?.id ?? null);
  if (!step || !at) return null;
  const { title } = step;
  const words = tx`Step ${at.n} of ${at.of}: ${title}`;
  return (
    <span className={styles.words} {...tooltipAttrs(words, undefined, true)}>
      {words}
    </span>
  );
}
