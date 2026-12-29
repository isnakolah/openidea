/** What a question of a quick task has besides its answers, in the Lead's window and in the popup of its badge. */
import { executeAction } from "@/platform/actions";
import type { Fault } from "@/platform/ipc";
import { Button, tooltipAttrs } from "@/ui";
import { openFault, placeOfFault, useSeeing } from "./quickRun";
import styles from "./dock.module.css";

interface WhereItFailedProps {
  task: number;
  fault: Fault;
  /** The words before it. */
  said: string;
  onOpen?: () => void;
}

/** The place that failed, which opens it, and what is wrong there. */
export function WhereItFailed({ task, fault, said, onOpen }: WhereItFailedProps) {
  const place = placeOfFault(fault);
  return (
    <>
      {place && (
        <>
          {said && " "}
          <button
            type="button"
            className={styles.where}
            onClick={() => {
              onOpen?.();
              void openFault(task, fault);
            }}
            {...tooltipAttrs(fault.file ?? undefined, undefined, true)}
          >
            {place}
          </button>
        </>
      )}
      {fault.text && !said.includes(fault.text) && ` ${fault.text}`}
    </>
  );
}

interface SeeResultProps {
  task: number;
  question?: string;
  onOpen?: () => void;
}

/** Shows the result. `question`: the keyboard goes on at its first answer in the Lead's window. */
export function SeeResult({ task, question, onOpen }: SeeResultProps) {
  const { label, icon } = useSeeing();
  return (
    <div className={styles.see}>
      <Button
        size="small"
        icon={icon}
        onClick={() => {
          onOpen?.();
          void executeAction("factory.task.seeRunning", question ? { task, question } : { task });
        }}
      >
        {label}
      </Button>
    </div>
  );
}
