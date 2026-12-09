import { useTx } from "@/platform/i18n";
import { Button, Icon } from "@/ui";
import type { ChatCardProps } from "@/workbench/contributions";
import clsx from "clsx";
import { useState } from "react";
import { CardFrame } from "./CardFrame";
import { readPlan } from "./data";
import { FileLink, slot, withSlots } from "./links";
import styles from "./WorkflowCards.module.css";

/** The actions of the plan card's own buttons: `workflow.card.plan.<id>`. */
export const APPROVE_ACTION = "approve";
export const CHANGE_ACTION = "change";

/**
 * The plan: numbered steps, each with the files it touches; a step's link opens its file. While
 * the plan waits for the user, Change the plan and Approve plan answer it.
 */
export function PlanCard(props: ChatCardProps) {
  const t = useTx();
  const plan = readPlan(props.card.data);
  const [selected, setSelected] = useState<number | null>(null);
  const [answered, setAnswered] = useState<"approve" | "change" | null>(null);
  if (!plan) return props.fallback;
  const current = selected ?? plan.steps.findIndex((s) => s.current);
  const approved = plan.approved || answered === APPROVE_ACTION;
  const asking = props.card.state === "active" && !approved && answered === null;
  const buttons = asking && (
    <>
      <Button
        size="small"
        onClick={() => {
          setAnswered(CHANGE_ACTION);
          props.runAction(CHANGE_ACTION, {
            name: "Change the plan",
            note: "the user wants a different plan; ask what to change before building",
          });
        }}
      >
        {t("Change the plan")}
      </Button>
      <Button
        size="small"
        variant="primary"
        onClick={() => {
          setAnswered(APPROVE_ACTION);
          props.runAction(APPROVE_ACTION, { name: "Approve plan", note: "the plan is approved; start building it" });
        }}
      >
        {t("Approve plan")}
      </Button>
    </>
  );
  const doc = slot("doc");
  return (
    <CardFrame
      props={props}
      title={props.card.title ?? t("Plan")}
      caption={approved ? t("Approved") : t("a step opens its file")}
      needsYou={asking}
      buttons={buttons}
      own={[APPROVE_ACTION, CHANGE_ACTION]}
    >
      <ol className={styles.steps}>
        {plan.steps.map((step, i) => (
          <li
            key={step.key}
            className={clsx(styles.step, i === current && styles.selected, step.done && styles.doneStep)}
            aria-current={i === current ? "step" : undefined}
          >
            <span className={styles.stepNo} aria-hidden>
              {step.done ? <Icon name="check" size={12} /> : i + 1}
            </span>
            <span className={styles.stepText}>
              {step.text}
              {step.files.map((file) => (
                <span key={`${file.path}:${file.line ?? ""}`}>
                  {" · "}
                  <FileLink cwd={props.cwd} file={file} onOpen={() => setSelected(i)} />
                </span>
              ))}
            </span>
          </li>
        ))}
      </ol>
      {plan.document && (
        <p className={styles.note}>
          {withSlots(t`Expanded story: ${doc}, a document in the editor. Not posted to Jira.`, {
            doc: <FileLink cwd={props.cwd} file={plan.document} />,
          })}
        </p>
      )}
    </CardFrame>
  );
}
