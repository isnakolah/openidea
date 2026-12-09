/**
 * "Update in Jira": what would change in Jira — the summary, and the description as wiki markup
 * line by line — with the parts that don't convert cleanly flagged. Nothing is sent until Update.
 */
import clsx from "clsx";
import { useMemo } from "react";
import { useTx } from "@/platform/i18n";
import { Dialog, selectableText } from "@/ui";
import { foldDiff, lineDiff } from "./ticketModel";
import styles from "./TicketTab.module.css";

export interface JiraUpdatePreview {
  key: string;
  summary: { before: string; after: string } | null;
  /** Wiki markup before and after; null when the description doesn't change. */
  description: { before: string; after: string } | null;
  /** What converting the Markdown to wiki markup could not keep. */
  lossy: string[];
  /** What Jira's description had that Markdown could not show; sending replaces it. */
  lostFromJira: string[];
}

export function UpdateInJiraDialog({
  preview,
  sending,
  onSend,
  onClose,
}: {
  preview: JiraUpdatePreview;
  sending: boolean;
  onSend: () => void;
  onClose: () => void;
}) {
  const t = useTx();
  const rows = useMemo(
    () => (preview.description ? foldDiff(lineDiff(preview.description.before, preview.description.after)) : []),
    [preview.description],
  );
  const warnings = [...preview.lossy, ...preview.lostFromJira];
  return (
    <Dialog
      open
      onClose={onClose}
      title={t`Update ${preview.key} in Jira`}
      width={720}
      resizable="both"
      maxHeight={640}
      buttons={[
        { label: t("Cancel"), role: "cancel" },
        { label: sending ? t("Updating…") : t("Update in Jira"), role: "default", onClick: onSend, disabled: sending },
      ]}
    >
      <div className={styles.update}>
        {warnings.length > 0 && (
          <div className={styles.updateWarning} role="alert">
            <strong>{t("Some parts may not come back the same in Jira:")}</strong>
            <ul>
              {warnings.map((w, i) => (
                // oxlint-disable-next-line react/no-array-index-key -- warnings may repeat; the list is static while shown
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}
        {preview.summary && (
          <section className={styles.updateSection}>
            <span className={styles.label}>{t("Summary")}</span>
            <div className={clsx(styles.diff, selectableText)}>
              <div className={styles.diffRemoved}>- {preview.summary.before}</div>
              <div className={styles.diffAdded}>+ {preview.summary.after}</div>
            </div>
          </section>
        )}
        {preview.description && (
          <section className={styles.updateSection}>
            <span className={styles.label}>{t("Description · wiki markup")}</span>
            <div className={clsx(styles.diff, selectableText)}>
              {rows.map((r, i) =>
                r.kind === "fold" ? (
                  // oxlint-disable-next-line react/no-array-index-key -- rows are positional
                  <div key={i} className={styles.diffFold}>
                    {t`${r.count} unchanged lines`}
                  </div>
                ) : (
                  <div
                    // oxlint-disable-next-line react/no-array-index-key -- rows are positional
                    key={i}
                    className={clsx(r.kind === "added" && styles.diffAdded, r.kind === "removed" && styles.diffRemoved)}
                  >
                    {r.kind === "added" ? "+ " : r.kind === "removed" ? "- " : "  "}
                    {r.text}
                  </div>
                ),
              )}
            </div>
          </section>
        )}
        {!preview.summary && !preview.description && <p>{t("Nothing to send: Jira has this text already.")}</p>}
      </div>
    </Dialog>
  );
}
