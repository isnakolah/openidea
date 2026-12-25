/** A look at what happens, above the line, without leaving one's own work. */
import { useTx } from "@/platform/i18n";
import { useStepBody } from "./newest";
import styles from "./line.module.css";
import { Stage } from "./Stage";
import type { WorkStep } from "./types";

/** `live`: it is the newest step, and goes on. */
export function Look({ step, live }: { step: WorkStep; live: boolean }) {
  const tx = useTx();
  const body = useStepBody(step);
  return (
    <section className={styles.look} aria-label={tx("A look at what happens")} data-follow-look="">
      <Stage step={step} body={body} live={live} small />
    </section>
  );
}
