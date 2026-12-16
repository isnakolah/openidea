import { useTx } from "@/platform/i18n";
import { Input, NumberedChoices } from "@/ui";
import { ChatCardFrame, useKept } from "@/workbench/ChatCard";
import type { ChatCardProps } from "@/workbench/contributions";
import { CHOOSE_ACTION, SKIP_ACTION } from "./asks";
import { readDecision } from "./data";
import styles from "./WorkflowCards.module.css";

/** A question for the user: picking an option marks it, Answer sends it; or another answer is typed. */
export function DecisionCard(props: ChatCardProps) {
  const t = useTx();
  const decision = readDecision(props.card.data);
  const key = `${props.task}\u0000${props.card.id}`;
  const [picked, setPicked] = useKept<string | null>(`${key}\u0000picked`, null);
  const [other, setOther] = useKept(`${key}\u0000other`, "");
  if (!decision) return props.fallback;
  const { options, question } = decision;
  const asking = props.card.state === "active" && decision.chosen === undefined;
  const marked = other.trim()
    ? undefined
    : options.find((o) => o.id === (picked ?? options.find((x) => x.recommended)?.id));
  const chosen = options.find((o) => o.id === decision.chosen);
  const pick = (i: number) => {
    const option = options[i];
    if (!option) return;
    setPicked(option.id);
    setOther("");
  };
  const answer = () => {
    const text = other.trim();
    if (text)
      props.runAction(CHOOSE_ACTION, {
        name: text.replace(/\s+/g, " "),
        note: "the user's own answer",
        value: text,
      });
    else if (marked)
      props.runAction(CHOOSE_ACTION, {
        name: marked.label,
        note: `option ${marked.id}`,
        value: marked.id,
      });
  };
  return (
    <ChatCardFrame
      props={props}
      title={props.card.title ?? question}
      ask={question}
      caption={decision.index && decision.total ? t`${decision.index} of ${decision.total}` : undefined}
      figure={chosen?.label}
      tone={chosen ? "good" : undefined}
      own={[CHOOSE_ACTION]}
      digits={options.map((_, i) => () => pick(i))}
      buttons={
        asking
          ? [
              {
                id: CHOOSE_ACTION,
                label: t("Answer"),
                kind: "main",
                disabled: !marked && !other.trim(),
                run: answer,
              },
              {
                id: SKIP_ACTION,
                label: t("Skip"),
                kind: "no",
                run: () =>
                  props.runAction(SKIP_ACTION, {
                    name: "Skip",
                    note: "decide it yourself",
                  }),
              },
            ]
          : []
      }
    >
      {props.surface === "dock" && asking ? (
        <>
          <NumberedChoices
            label={question}
            choices={options.map((o) => ({
              label: o.label,
              detail: o.description,
              badge: o.recommended ? t("Recommended") : undefined,
            }))}
            selected={marked ? options.indexOf(marked) : null}
            onChoose={pick}
          />
          <Input
            aria-label="Another answer"
            placeholder="Or type another answer"
            value={other}
            onChange={(e) => setOther(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              e.stopPropagation();
              answer();
            }}
          />
        </>
      ) : (
        <>
          {props.card.title && <p className={styles.text}>{question}</p>}
          <ul className={styles.items}>
            {options.map((o) => (
              <li key={o.id} className={o === chosen ? styles.strong : undefined}>
                {o.label}
                {o.description && <span className={styles.optionDesc}>{o.description}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </ChatCardFrame>
  );
}
