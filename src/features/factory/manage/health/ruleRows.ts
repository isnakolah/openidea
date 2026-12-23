/** What the rows of rules share: the wording being changed, the key that asks, and where the focus goes. */
import { create } from "zustand";
import { bindingsFor, normalizeBinding } from "@/platform/keymap";

/** The rule whose words are being changed, and the words so far: they outlive a look at another section. */
export const useWording = create<{ rule: string | null; text: string }>(() => ({ rule: null, text: "" }));
export const stopWording = () => useWording.setState({ rule: null, text: "" });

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
