import { useTx } from "@/platform/i18n";
import { Icon } from "@/ui";
import type { ChatCardProps } from "@/workbench/contributions";
import clsx from "clsx";
import { useState } from "react";
import { CardFrame } from "./CardFrame";
import { readPlan } from "./data";
import { FileLink } from "./links";
import styles from "./WorkflowCards.module.css";

/** The plan: numbered steps, each with the files it touches; a step's link opens its file. */
export function PlanCard(props: ChatCardProps) {
  const t = useTx();
  const plan = readPlan(props.card.data);
  const [selected, setSelected] = useState<number | null>(null);
  if (!plan) return props.fallback;
  const current = selected ?? plan.steps.findIndex((s) => s.current);
  return (
    <CardFrame props={props} title={props.card.title ?? t("Plan")} caption={t("a step opens its file")}>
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
    </CardFrame>
  );
}
