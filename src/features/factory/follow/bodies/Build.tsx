/** A build: whether it went through, what it says, and its errors. */
import { useTx } from "@/platform/i18n";
import { Icon } from "@/ui";
import type { StepBody, WorkStep } from "../types";
import styles from "../follow.module.css";
import { Rows } from "./Plan";
import { Output } from "./Run";

export function Build({ step, body, secret }: { step: WorkStep; body: StepBody; secret: boolean }) {
  const tx = useTx();
  return (
    <>
      {step.end === "done" && (
        <div className={styles.built}>
          <Icon name="check" size={16} />
          {tx("Built")}
        </div>
      )}
      <Rows rows={body.rows} />
      <Output body={body} secret={secret} />
    </>
  );
}
