/** The box a comment on a Jira ticket is written in. It is posted as the person, and only by them. */
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { useTx } from "@/platform/i18n";
import type { TicketNotes } from "@/platform/ipc";
import { Button, tooltipAttrs } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { useSendKey, useSendKeyName } from "../shared/sendKey";
import { act, setDraft, useFactory } from "../store";
import styles from "./TicketBox.module.css";

/** The box grows with its words up to here, then it scrolls. */
const HIGHEST = 240;
const TO_LEAD = /(^|\s)@lead\b[:,]?/i;

/** What the box holds: the person's own words, or the Lead's draft while they wrote none. */
export function useTicketBox(ticket: string, notes: TicketNotes | undefined) {
  const own = `jira:${ticket}`;
  const draft = notes?.draft ?? null;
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
    if (draft) await act({ type: "dropDraft", ticket });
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
    replaced: !!kept && !written.trim(),
    putBack: () => {
      setDraft(own, kept);
      setDraft(aside, "");
    },
    /** A new draft must not take what the person made of this one. */
    keep: () => {
      if (byLead && value !== draft.text) setDraft(own, value);
    },
    posted: async () => {
      setDraft(own, "");
      setDraft(aside, "");
      if (byLead) await drop();
    },
    draftMs: byLead ? draft.atMs : null,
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
  const sends = useSendKey();
  const sendKey = useSendKeyName();
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toLead = lead && TO_LEAD.test(box.value);
  const area = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(field, () => area.current!);
  const focus = () => area.current?.focus();
  const seen = useRef(box.draftMs);
  useEffect(() => {
    if (seen.current === box.draftMs) return;
    seen.current = box.draftMs;
    const el = area.current;
    // The person waits for the draft in the box: they go on at its end.
    if (el && document.activeElement === el) el.setSelectionRange(el.value.length, el.value.length);
  }, [box.draftMs]);
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "";
    if (el.scrollHeight > el.clientHeight) el.style.height = `${Math.min(el.scrollHeight, HIGHEST)}px`;
  }, [box.value]);

  const ask = (note: string) => act({ type: "askAboutTicket", ticket, ask: "draft", note });
  const draftIt = () => {
    const note = box.untouched ? "" : box.value.trim();
    box.keep();
    // The button rests while the Lead writes; the draft comes into the box.
    focus();
    void ask(note);
  };
  const submit = async () => {
    const text = box.value.trim();
    if (posting) return;
    if (!text) return focus();
    if (toLead) {
      if (await ask(text.replace(TO_LEAD, " ").trim())) box.write("");
      return focus();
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
    await box.posted();
    notifications().notify({ level: "info", title: tx("Posted in Jira as you."), userInitiated: true, system: false });
    onPosted();
    focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!sends(e)) return;
    e.preventDefault();
    // Words nobody has read yet are not posted by a key pressed once too often.
    if (box.untouched && !(e.metaKey || e.ctrlKey)) return;
    if (box.value.trim()) void submit();
  };
  const placeholder = tx("Comment in Jira, or write @Lead and what to say");
  const hint = box.drafting
    ? tx("The Lead is writing it. You read it here before it is posted")
    : toLead
      ? tx("Goes to the Lead, who drafts it here. Nothing is posted")
      : box.byLead
        ? tx("Drafted by the Lead. Change it, then post")
        : box.value.trim()
          ? tx`${sendKey} posts to ${ticket} as you`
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
        ref={area}
        rows={2}
        value={box.value}
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={(e) => box.write(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.foot}>
        <span className={styles.hint} aria-live="polite" {...tooltipAttrs(hint, undefined, true)}>
          {hint}
        </span>
        {box.replaced && (
          <Button
            size="small"
            variant="ghost"
            onClick={() => {
              box.putBack();
              focus();
            }}
          >
            {tx("Put My Words Back")}
          </Button>
        )}
        {box.offered && (
          <Button
            size="small"
            variant="ghost"
            title="Replaces what you wrote"
            onClick={() => {
              box.takeDraft();
              focus();
            }}
          >
            {tx("Use the Lead's Draft")}
          </Button>
        )}
        <Button
          size="small"
          variant="ghost"
          icon="optimize-prompt"
          title="The Lead writes the comment. You read it and post it"
          disabled={!lead || box.drafting}
          onClick={draftIt}
        >
          {tx("Lead Drafts It")}
        </Button>
        <Button size="small" variant="primary" type="submit" disabled={posting}>
          {posting ? tx("Posting…") : tx("Comment in Jira")}
        </Button>
      </div>
    </form>
  );
}
