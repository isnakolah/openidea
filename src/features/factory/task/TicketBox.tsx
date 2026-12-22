/** The box a comment on a Jira ticket is written in. It is posted as the person, and only by them. */
import { useState, type RefObject } from "react";
import { useTx } from "@/platform/i18n";
import type { TicketNotes } from "@/platform/ipc";
import { Button } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { act, setDraft, useFactory } from "../store";
import styles from "./TicketBox.module.css";

const TO_LEAD = /(^|\s)@lead\b[:,]?/i;

/** What the box holds: the person's own words, or the Lead's draft while they wrote none. */
export function useTicketBox(ticket: string, notes: TicketNotes | undefined) {
  const own = `jira:${ticket}`;
  const draft = notes?.draft ?? null;
  // Changes to a draft stay with that draft: a newer one shows as the Lead wrote it.
  const taken = `${own}:${draft?.atMs}`;
  const written = useFactory((s) => s.drafts[own] ?? "");
  const changed = useFactory((s) => s.drafts[taken]);
  const byLead = draft !== null && !written.trim();
  const value = byLead ? (changed ?? draft.text) : written;
  const write = (text: string) => setDraft(byLead ? taken : own, text);
  return {
    value,
    byLead,
    write,
    /** A draft waits behind what the person wrote themselves. */
    offered: draft !== null && !byLead,
    takeDraft: () => setDraft(own, ""),
    drop: async () => {
      if (draft) await act({ type: "dropDraft", ticket });
    },
    drafting: notes?.draftingMs != null,
  };
}

export function TicketBox({
  ticket,
  box,
  field,
  lead,
  onPosted,
}: {
  ticket: string;
  box: ReturnType<typeof useTicketBox>;
  field: RefObject<HTMLTextAreaElement | null>;
  /** The Lead can be asked. */
  lead: boolean;
  onPosted: () => void;
}) {
  const tx = useTx();
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = (note: string) => act({ type: "askAboutTicket", ticket, ask: "draft", note });
  const submit = async () => {
    const text = box.value.trim();
    if (!text || posting) return;
    if (lead && TO_LEAD.test(text)) {
      if (await ask(text.replace(TO_LEAD, " ").trim())) box.write("");
      return;
    }
    setPosting(true);
    setError(null);
    try {
      await factoryClient().ticketComment(ticket, text);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    } finally {
      setPosting(false);
    }
    box.write("");
    if (box.byLead) await box.drop();
    notifications().notify({ level: "info", title: tx("Posted in Jira as you."), userInitiated: true, system: false });
    onPosted();
  };
  const placeholder = tx("Comment in Jira, or write @Lead and what to say");
  const hint = box.drafting
    ? tx("The Lead is writing it. You read it here before it is posted")
    : box.byLead
      ? tx("Drafted by the Lead. Change it, then post")
      : tx`Posts to ${ticket} as you`;
  return (
    <form
      className={styles.box}
      data-by-lead={box.byLead || undefined}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <textarea
        ref={field}
        rows={2}
        value={box.value}
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={(e) => box.write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
          e.preventDefault();
          void submit();
        }}
      />
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.foot}>
        <span className={styles.hint} aria-live="polite">
          {hint}
        </span>
        {box.offered && (
          <Button size="small" variant="ghost" onClick={box.takeDraft} title="Replaces what you wrote">
            {tx("Use the Lead's Draft")}
          </Button>
        )}
        {box.byLead ? (
          <Button size="small" variant="ghost" onClick={() => void box.drop()}>
            {tx("Discard")}
          </Button>
        ) : (
          <Button
            size="small"
            variant="ghost"
            icon="optimize-prompt"
            title="The Lead writes the comment. You read it and post it"
            disabled={!lead || box.drafting}
            onClick={() => void ask(box.value.trim())}
          >
            {tx("Lead Drafts It")}
          </Button>
        )}
        <Button size="small" variant="primary" type="submit" disabled={!box.value.trim() || posting}>
          {posting ? tx("Posting…") : tx("Comment in Jira")}
        </Button>
      </div>
    </form>
  );
}
