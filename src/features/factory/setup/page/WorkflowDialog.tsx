/** Under the fact Workflow: how a task goes from asked to landed. Each change is made at once. */
import { useLayoutEffect, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { Delegation, Setup } from "@/platform/ipc";
import { Popup } from "@/ui";
import { land } from "../../manage/land";
import { WorkflowSteps } from "../../shared/WorkflowSteps";
import { change } from "../plan/corrections";
import { useSetup } from "../store";
import { workflowOf } from "./factList";
import styles from "./page.module.css";

interface WorkflowDialogProps {
  setup: Setup;
  anchor: HTMLElement;
  onClose: () => void;
}

export function WorkflowDialog({ setup, anchor, onClose }: WorkflowDialogProps) {
  const tx = useTx();
  const look = useSetup((s) => s.look);
  const panel = useRef<HTMLDivElement>(null);
  /** What was chosen and is on its way: the next change starts from it. Refused, the ticks are the setup's again. */
  const [chosen, setChosen] = useState<Delegation | null>(null);
  const latest = useRef<Delegation | null>(null);

  // On the chosen one of the two; the popup itself would take the first. A tab that has just opened takes it back.
  const opener = useRef(anchor);
  useLayoutEffect(() => {
    land(panel.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]'), undefined, opener.current);
  }, []);

  const send = async (delegation: Delegation) => {
    latest.current = delegation;
    setChosen(delegation);
    await change({ type: "setDelegation", delegation });
    if (latest.current !== delegation) return;
    latest.current = null;
    setChosen(null);
  };

  const facts = workflowOf(setup, look);
  return (
    <Popup
      open
      anchor={anchor}
      placement="bottom-start"
      trapFocus
      autoFocus={false}
      aria-label={tx("Workflow")}
      className={styles.workflow}
      onClose={onClose}
    >
      <div ref={panel}>
        <WorkflowSteps facts={chosen ? { ...facts, delegation: chosen } : facts} onChange={(to) => void send(to)} />
      </div>
    </Popup>
  );
}
