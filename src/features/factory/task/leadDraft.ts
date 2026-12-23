/** The comment for Jira that the Lead writes in the box when it is asked to. The person reads it and posts it. */
import type { TicketNotes } from "@/platform/ipc";
import { act, setDraft, useFactory } from "../store";

/** Words for Jira that are for the Lead, who drafts from them. */
export const TO_LEAD = /(^|\s)@lead\b[:,]?/i;

/**
 * What the box at `own` holds: the person's own words, or the Lead's draft for `ticket` while they
 * wrote none. Without a ticket there are only their own.
 */
export function useLeadDraft(ticket: string | null, notes: TicketNotes | undefined, own: string) {
  const sentPlace = `${own}:sent`;
  /** The draft that was sent already; the factory forgets it a moment later. */
  const sent = useFactory((s) => s.drafts[sentPlace]);
  const waits = ticket === null ? null : (notes?.draft ?? null);
  const draft = waits && String(waits.atMs) !== sent ? waits : null;
  // Changes to a draft stay with that draft: a newer one shows as the Lead wrote it.
  const taken = `${own}:${draft?.atMs}`;
  /** Where the person's own words wait while they look at the Lead's. */
  const aside = `${own}:own`;
  const written = useFactory((s) => s.drafts[own] ?? "");
  const changed = useFactory((s) => s.drafts[taken]);
  const kept = useFactory((s) => s.drafts[aside] ?? "");
  const byLead = draft !== null && !written.trim();
  const value = byLead ? (changed ?? draft.text) : written;
  const drop = async () => {
    if (draft && ticket !== null) await act({ type: "dropDraft", ticket });
  };
  return {
    value,
    byLead,
    /** The Lead's words, and nobody has touched them. */
    untouched: byLead && value === draft.text,
    write: (text: string) => {
      setDraft(byLead ? taken : own, text);
      // An emptied draft is not wanted: what is written next is the person's own.
      if (byLead && !text) void drop();
    },
    /** A draft waits behind what the person wrote themselves. */
    offered: draft !== null && !byLead,
    takeDraft: () => {
      setDraft(aside, written);
      setDraft(own, "");
    },
    /** The person's own words can come back in place of the draft. */
    replaced: ticket !== null && !!kept && !written.trim(),
    putBack: () => {
      setDraft(own, kept);
      setDraft(aside, "");
    },
    /** A new draft must not take what the person made of this one. */
    keep: () => {
      if (byLead && value !== draft.text) setDraft(own, value);
    },
    /** Empties the box at once, for words that are on their way. */
    leave: () => {
      if (byLead) setDraft(sentPlace, String(draft.atMs));
      setDraft(own, "");
    },
    posted: async () => {
      setDraft(aside, "");
      if (byLead) await drop();
    },
    draftMs: byLead ? draft.atMs : null,
    drafting: ticket !== null && notes?.draftingMs != null,
  };
}
