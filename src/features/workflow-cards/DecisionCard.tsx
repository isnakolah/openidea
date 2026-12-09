import { useTx } from "@/platform/i18n";
import { Icon } from "@/ui";
import type { ChatCardProps } from "@/workbench/contributions";
import clsx from "clsx";
import { useState } from "react";
import { CardFrame } from "./CardFrame";
import { readDecision } from "./data";
import styles from "./WorkflowCards.module.css";

/** The action a decision's option button runs: `workflow.card.decision.choose`, with the option id. */
export const CHOOSE_ACTION = "choose";

/** A question for the user with one button per option; the chosen one stays marked. */
export function DecisionCard(props: ChatCardProps) {
  const t = useTx();
  const decision = readDecision(props.card.data);
  const [picked, setPicked] = useState<string | null>(null);
  if (!decision) return props.fallback;
  const chosen = decision.chosen ?? picked ?? undefined;
  const open = props.card.state === "active" && chosen === undefined;
  return (
    <CardFrame
      props={props}
      title={
        props.card.title ??
        (decision.index && decision.total ? t`Decision ${decision.index} of ${decision.total}` : t("Decision"))
      }
      needsYou={open}
    >
      <p className={styles.question}>{decision.question}</p>
      <div className={styles.options} role="group" aria-label={decision.question}>
        {decision.options.map((o) => {
          const isChosen = o.id === chosen;
          return (
            <button
              key={o.id}
              type="button"
              className={clsx(styles.option, isChosen && styles.chosen)}
              aria-pressed={isChosen}
              disabled={!open && !isChosen}
              onClick={() => {
                if (!open) return;
                setPicked(o.id);
                props.runAction(CHOOSE_ACTION, { name: o.label, note: `option ${o.id}`, value: o.id });
              }}
            >
              <span className={styles.optionHead}>
                {isChosen && <Icon name="check" size={12} />}
                <span className={styles.optionLabel}>{o.label}</span>
                {o.recommended && <span className={styles.tag}>{t("Recommended")}</span>}
                {isChosen && <span className={styles.tag}>{t("Chosen")}</span>}
              </span>
              {o.description && <span className={styles.optionDesc}>{o.description}</span>}
            </button>
          );
        })}
      </div>
    </CardFrame>
  );
}
