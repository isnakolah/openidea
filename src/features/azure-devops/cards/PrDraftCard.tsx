/**
 * The `prDraft` card: the pull request the agent drafted (title, Why / What changed / How to
 * verify / Pre-review), editable in place, with "Move to Review once the PR exists" and
 * "Commit, push, create PR". Only that button creates the pull request
 * (`workflow.card.prDraft.create`).
 */
import { useId } from "react";
import type { CardSection } from "@/platform/ipc";
import { tx, useTx } from "@/platform/i18n";
import { Button, Checkbox, Spinner } from "@/ui";
import type { ChatCardProps } from "@/workbench/contributions";
import { Frame } from "./Frame";
import { cardKey, setDraftEdits, useCardEdits, type DraftEdits } from "./state";
import styles from "./Cards.module.css";

export interface PrDraftData {
  title: string;
  sections?: CardSection[];
  target?: string | null;
}

export const CREATE_ACTION = "create";

/** The draft as the card shows it: the user's edits, else the agent's text. */
export function draftEdits(task: string, cardId: string, data: PrDraftData): DraftEdits {
  return (
    useCardEdits.getState().drafts.get(cardKey(task, cardId)) ?? {
      title: data.title ?? "",
      sections: data.sections ?? [],
      moveToReview: true,
    }
  );
}

export function PrDraftCard(props: ChatCardProps) {
  const t = useTx();
  const { task, card, ticketKey } = props;
  const data = (card.data ?? {}) as PrDraftData;
  const key = cardKey(task, card.id);
  const edits = useCardEdits((s) => s.drafts.get(key));
  const busy = useCardEdits((s) => s.busy.has(key));
  const titleId = useId();
  if (typeof data.title !== "string") return <>{props.fallback}</>;
  const current = edits ?? { title: data.title, sections: data.sections ?? [], moveToReview: true };
  const update = (patch: Partial<DraftEdits>) => setDraftEdits(key, { ...current, ...patch });
  const target = data.target;
  const editable = card.state === "active" && !busy;

  return (
    <Frame
      props={props}
      title={t("Pull request draft")}
      caption={target ? tx`into ${target} · Azure DevOps` : t("Azure DevOps")}
      own={[CREATE_ACTION]}
      buttons={
        <>
          {ticketKey && (
            <Checkbox
              checked={current.moveToReview}
              disabled={!editable}
              onChange={(moveToReview) => update({ moveToReview })}
              label={tx`Move ${ticketKey} to Review once the PR exists`}
            />
          )}
          <span className={styles.spacer} />
          <Button
            size="small"
            variant="primary"
            disabled={!editable || !current.title.trim()}
            onClick={() =>
              props.runAction(CREATE_ACTION, {
                name: "Commit, push, create PR",
                note: "the IDE commits, pushes and creates the pull request from the card",
                value: { ticketKey },
              })
            }
          >
            {busy && <Spinner size={12} />}
            {t("Commit, push, create PR")}
          </Button>
        </>
      }
    >
      <div className={styles.field}>
        <label htmlFor={titleId} className={styles.label}>
          {t("Title")}
        </label>
        <input
          id={titleId}
          className={styles.input}
          value={current.title}
          readOnly={!editable}
          onChange={(e) => update({ title: e.target.value })}
          onKeyDown={(e) => e.stopPropagation()}
        />
      </div>
      {current.sections.map((section, i) => (
        <SectionField
          key={section.heading}
          section={section}
          readOnly={!editable}
          onChange={(text) => update({ sections: current.sections.map((s, j) => (j === i ? { ...s, text } : s)) })}
        />
      ))}
    </Frame>
  );
}

function SectionField({
  section,
  readOnly,
  onChange,
}: {
  section: CardSection;
  readOnly: boolean;
  onChange: (text: string) => void;
}) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {section.heading}
      </label>
      <textarea
        id={id}
        className={styles.textarea}
        value={section.text}
        readOnly={readOnly}
        rows={Math.min(6, Math.max(2, section.text.split("\n").length))}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.stopPropagation()}
      />
    </div>
  );
}
