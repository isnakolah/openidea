/** What the rows of rules share: the wording being changed, the key that asks, and where the focus goes. */
import { bindingsFor, normalizeBinding } from "@/platform/keymap";
import { draftsOf, keepDraft, wordingChanged } from "../drafts";

/** The rule whose field opened just now and takes the focus; one that was left open does not. */
let fresh: string | null = null;

/** Opens the field of a rule with `text` in it. Another one that nobody typed in closes. */
export function startWording(rule: string, base: string, text = base): void {
  const typed = Object.entries(draftsOf().wording).filter(([, form]) => wordingChanged(form));
  keepDraft("wording", { ...Object.fromEntries(typed), [rule]: { base, text, left: false } });
  fresh = rule;
}

export function takeFresh(rule: string): boolean {
  if (fresh !== rule) return false;
  fresh = null;
  return true;
}

/** The key that writes to the Lead: on a row it asks about the row. */
export const asksLead = (stroke: string | null): boolean =>
  stroke !== null && bindingsFor("factory.message").some((b) => normalizeBinding(b) === stroke);

/**
 * Where the focus goes when `row` goes: to the row beside it, or the heading when it was the last. Asked for
 * before the change; focus the person took elsewhere stays there.
 */
export function leaving(row: HTMLElement | null): () => void {
  const next = (row?.nextElementSibling ?? row?.previousElementSibling)?.querySelector<HTMLElement>("button");
  const section = row?.closest("section");
  const headings = [
    section?.querySelector<HTMLElement>("h2"),
    section?.parentElement?.querySelector<HTMLElement>("h1"),
  ];
  return () => {
    const active = document.activeElement;
    if (active && active !== document.body && !row?.contains(active)) return;
    [next, ...headings].find((el) => el?.isConnected)?.focus({ preventScroll: true });
  };
}
