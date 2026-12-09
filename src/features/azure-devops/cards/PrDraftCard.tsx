/**
 * The `prDraft` card: the pull request the agent drafted. The title is editable here; Why / What
 * changed / How to verify / Pre-review show rendered, and "Edit in editor" opens the draft tab
 * (`azureDevOps.prDraft`), which edits the same draft. The first time an active draft shows,
 * Changes to push opens in the editor without taking the focus. Only "Commit, push, create PR"
 * creates the pull request (`workflow.card.prDraft.create`).
 */
import { useEffect, useId } from "react";
import { tx, useTx } from "@/platform/i18n";
import { Button, Checkbox, Spinner } from "@/ui";
import type { ChatCardProps } from "@/workbench/contributions";
import { DraftMarkdown } from "./DraftMarkdown";
import { Frame } from "./Frame";
import { CREATE_ACTION, createChoice, targetName, type PrDraftData } from "./prDraftModel";
import { openPrDraftTab, showChangesOnFirstSight } from "./prDraftOpen";
import { cardKey, setDraftEdits, useCardEdits, type DraftEdits } from "./state";
import styles from "./Cards.module.css";

export function PrDraftCard(props: ChatCardProps) {
  const t = useTx();
  const { task, card, ticketKey } = props;
  const data = (card.data ?? {}) as PrDraftData;
  const key = cardKey(task, card.id);
  const edits = useCardEdits((s) => s.drafts.get(key));
  const busy = useCardEdits((s) => s.busy.has(key));
  const titleId = useId();
  const valid = typeof data.title === "string";
  const active = card.state === "active";

  useEffect(() => {
    if (valid && active) showChangesOnFirstSight(task, card.id, data.target);
  }, [valid, active, task, card.id, data.target]);

  if (!valid) return <>{props.fallback}</>;
  const current = edits ?? { title: data.title, sections: data.sections ?? [], moveToReview: true };
  const update = (patch: Partial<DraftEdits>) => setDraftEdits(key, { ...current, ...patch });
  const target = targetName(data.target);
  const editable = active && !busy;

  return (
    <Frame
      props={props}
      title={t("Pull request draft")}
      caption={target ? tx`into ${target} · Azure DevOps` : t("Azure DevOps")}
      own={[CREATE_ACTION]}
      buttons={
        <>
          <Button size="small" onClick={() => void openPrDraftTab(task, card.id, current.title)}>
            {t("Edit in editor")}
          </Button>
          <Button
            size="small"
            variant="primary"
            disabled={!editable || !current.title.trim()}
            onClick={() => props.runAction(CREATE_ACTION, createChoice(ticketKey))}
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
      {current.sections
        .filter((s) => s.text.trim())
        .map((section) => (
          <div key={section.heading} className={styles.draftSection}>
            <span className={styles.sectionTitle}>{section.heading}</span>
            <DraftMarkdown text={section.text} />
          </div>
        ))}
      {ticketKey && active && (
        <Checkbox
          checked={current.moveToReview}
          disabled={!editable}
          onChange={(moveToReview) => update({ moveToReview })}
          label={tx`Move ${ticketKey} to Review once the PR exists`}
        />
      )}
    </Frame>
  );
}
