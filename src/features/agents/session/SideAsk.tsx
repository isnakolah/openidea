/**
 * A question another feature asks about this task's tool call (the browser's "Open this site?"),
 * laid out and keyed like the permission prompt: answers on 1, 2, 3…, the first primary. An
 * answer that wants a reason opens a field for it; Enter sends, Esc goes back to the answers.
 */
import { Icon, Input } from "@/ui";
import { useTx } from "@/platform/i18n";
import { usePaneShown, type AgentSideAsk } from "@/workbench/contributions";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import styles from "../Session.module.css";

export function SideAsk({ ask }: { ask: AgentSideAsk }) {
  const tx = useTx();
  const ref = useRef<HTMLDivElement>(null);
  const shown = usePaneShown();
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const reasonOption = ask.options.find((o) => o.id === reasonFor);
  useEffect(() => {
    if (!shown || reasonFor) return;
    const onKey = (e: KeyboardEvent) => {
      const el = ref.current;
      if (!el || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (!target || !el.closest(`.${styles.session}`)?.contains(target)) return;
      if (target.closest("input, textarea, [contenteditable='true'], .cm-editor")) return;
      const index = Number(e.key);
      if (!Number.isInteger(index) || index < 1) return;
      const button = el.querySelectorAll<HTMLButtonElement>(`.${styles.approvalOption}`)[index - 1];
      if (!button) return;
      e.preventDefault();
      button.click();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, reasonFor]);
  return (
    <div ref={ref} role="region" aria-label={ask.title} className={clsx(styles.trayAsk, styles.approval)}>
      <div className={styles.approvalHead}>
        <Icon name="warning" size={14} className={styles.approvalIcon} />
        <span className={styles.permissionTitle}>{ask.title}</span>
      </div>
      {ask.detail && <span className={styles.permissionDetail}>{ask.detail}</span>}
      {reasonOption ? (
        <Input
          autoFocus
          aria-label={reasonOption.label}
          placeholder={reasonOption.reason}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              ask.answer(reasonOption.id, reason.trim() || undefined);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setReasonFor(null);
            }
          }}
        />
      ) : (
        <div className={styles.approvalOptions}>
          {ask.options.map((o, i) => (
            <button
              key={o.id}
              type="button"
              className={clsx(styles.approvalOption, i === 0 && styles.approvalPrimary)}
              aria-label={o.label}
              onClick={() => (o.reason === undefined ? ask.answer(o.id) : setReasonFor(o.id))}
            >
              {i < 9 && (
                <kbd className={styles.keyBadge} aria-hidden>
                  {i + 1}
                </kbd>
              )}
              <span className={styles.approvalText}>
                <span className={styles.approvalLabel}>{o.label}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {reasonOption && <span className={styles.permissionDetail}>{tx("Enter to send, Esc to go back")}</span>}
    </div>
  );
}
