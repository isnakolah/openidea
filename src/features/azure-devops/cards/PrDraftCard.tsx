/**
 * The `prDraft` card: the pull request the agent drafted. Above the message box the title is
 * editable and its first section shows; "Edit in editor" opens the draft tab
 * (`azureDevOps.prDraft`), which edits the same draft. The first time an active draft shows,
 * Changes to push opens in the editor without taking the focus. Only "Commit, push, create PR"
 * creates the pull request (`workflow.card.prDraft.create`).
 */
import { useEffect } from "react";
import { tx, useTx } from "@/platform/i18n";
import { Checkbox, Input } from "@/ui";
import { ChatCardFrame, type ChatCardButton } from "@/workbench/ChatCard";
import type { ChatCardProps } from "@/workbench/contributions";
import { DraftMarkdown } from "./DraftMarkdown";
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
  const valid = typeof data.title === "string";
  const active = card.state === "active";

  useEffect(() => {
    if (valid && active) showChangesOnFirstSight(task, card.id, data.target);
  }, [valid, active, task, card.id, data.target]);

  if (!valid) return <>{props.fallback}</>;
  const current = edits ?? { title: data.title, sections: data.sections ?? [], moveToReview: true };
  const update = (patch: Partial<DraftEdits>) => setDraftEdits(key, { ...current, ...patch });
  const target = targetName(data.target);
  const docked = props.surface === "dock";
  const create = () => props.runAction(CREATE_ACTION, createChoice(ticketKey));
  const ready = active && !busy && !!current.title.trim();
  const written = current.sections.filter((s) => s.text.trim());
  const sections = docked ? written.slice(0, 1) : written;
  const buttons: ChatCardButton[] = active
    ? [
        {
          id: CREATE_ACTION,
          label: t("Commit, push, create PR"),
          kind: "main",
          disabled: !ready,
          busy,
          run: create,
        },
        {
          id: "edit",
          label: t("Edit in editor"),
          kind: "link",
          run: () => void openPrDraftTab(task, card.id, current.title),
        },
      ]
    : [];

  return (
    <ChatCardFrame
      props={props}
      title={t("Pull request draft")}
      ask={active ? t("Create this pull request?") : undefined}
      caption={target ? tx`into ${target}` : undefined}
      tone={card.state === "done" ? "good" : undefined}
      icon={card.state === "done" ? undefined : "toolwindow-pull-requests"}
      own={[CREATE_ACTION]}
      buttons={buttons}
    >
      {docked && active ? (
        <Input
          aria-label="Title"
          value={current.title}
          readOnly={busy}
          onChange={(e) => update({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing || !ready) return;
            e.preventDefault();
            e.stopPropagation();
            create();
          }}
        />
      ) : (
        <span className={styles.strong}>{current.title}</span>
      )}
      {sections.map((section) => (
        <div key={section.heading} className={styles.draftSection}>
          {!docked && <span className={styles.sectionTitle}>{section.heading}</span>}
          <DraftMarkdown text={section.text} />
        </div>
      ))}
      {docked && ticketKey && active && (
        <Checkbox
          checked={current.moveToReview}
          disabled={busy}
          onChange={(moveToReview) => update({ moveToReview })}
          label={tx`Move ${ticketKey} to Review once the PR exists`}
        />
      )}
    </ChatCardFrame>
  );
}
