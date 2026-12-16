import { useTx } from "@/platform/i18n";
import { Icon, Input } from "@/ui";
import { ChatCardFrame, useKept, type ChatCardButton } from "@/workbench/ChatCard";
import type { ChatCardProps } from "@/workbench/contributions";
import clsx from "clsx";
import { useState } from "react";
import { APPROVE_ACTION, CHANGE_ACTION, PLAN_ACTIONS } from "./asks";
import { readPlan } from "./data";
import { FileLink, openFileRef } from "./links";
import styles from "./WorkflowCards.module.css";

/**
 * The plan: numbered steps, each with the files it touches. Above the message box it asks for the
 * go-ahead: Approve plan, or Change…, which takes what should change.
 */
export function PlanCard(props: ChatCardProps) {
  const t = useTx();
  const plan = readPlan(props.card.data);
  const [selected, setSelected] = useState<number | null>(null);
  const key = `${props.task}\u0000${props.card.id}`;
  const [change, setChange] = useKept<string | null>(`${key}\u0000change`, null);
  if (!plan) return props.fallback;
  const current = selected ?? plan.steps.findIndex((s) => s.current);
  const count = plan.steps.length;
  const done = plan.steps.filter((s) => s.done).length;
  const asking = props.card.state === "active" && !plan.approved && !done && !plan.steps.some((s) => s.current);
  const send = () => {
    const text = change?.trim();
    if (!text) return;
    props.runAction(CHANGE_ACTION, {
      name: "Change the plan",
      note: `the user wants a different plan: ${text}`,
    });
    setChange(null);
  };
  const buttons: ChatCardButton[] = [];
  if (asking && change === null)
    buttons.push(
      {
        id: APPROVE_ACTION,
        label: t("Approve plan"),
        kind: "main",
        run: () =>
          props.runAction(APPROVE_ACTION, { name: "Approve plan", note: "the plan is approved; start building it" }),
      },
      {
        id: CHANGE_ACTION,
        label: t("Change…"),
        kind: "no",
        run: () => setChange(""),
      },
    );
  else if (asking)
    buttons.push(
      {
        id: "send",
        label: t("Send"),
        kind: "main",
        disabled: !change?.trim(),
        run: send,
      },
      { id: "back", label: t("Back"), kind: "no", run: () => setChange(null) },
    );
  if (plan.document)
    buttons.push({
      id: "document",
      label: t("Open in editor"),
      kind: "link",
      run: () => openFileRef(props.cwd, plan.document!),
    });
  return (
    <ChatCardFrame
      props={props}
      title={props.card.title ?? t("Plan")}
      ask={asking ? t("Build it this way?") : undefined}
      figure={plan.approved ? t("Approved") : count === 1 ? t("1 step") : t`${count} steps`}
      progress={done > 0 ? t`${done} of ${count} done` : undefined}
      tone={done === count ? "good" : undefined}
      buttons={buttons}
      own={PLAN_ACTIONS}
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
              {step.files.length > 0 && (
                <span className={styles.stepFiles}>
                  {step.files.map((file) => (
                    <FileLink
                      key={`${file.path}:${file.line ?? ""}`}
                      cwd={props.cwd}
                      file={file}
                      onOpen={() => setSelected(i)}
                    />
                  ))}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
      {asking && change !== null && props.surface === "dock" && (
        <Input
          autoFocus
          aria-label="What should change?"
          placeholder="What should change?"
          value={change}
          onChange={(e) => setChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Enter") send();
            else setChange(null);
          }}
        />
      )}
    </ChatCardFrame>
  );
}
