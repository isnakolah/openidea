/**
 * The ticket tabs open now, by ticket key, with what their banner does (Show diff, Undo, Update in Jira), so
 * the `ticketEdit` card's buttons and other actions can run them. A tab that isn't open is
 * opened first.
 */
import { maybeEditorService } from "@/workbench/contributions";
import { ticketInput } from "./ticketModel";

export interface OpenTicket {
  showDiff: () => void;
  undo: () => Promise<void>;
  /** Asks, then updates Jira; whether it was updated. */
  update: () => Promise<boolean>;
}

const open = new Map<string, OpenTicket>();
const waiting = new Map<string, Array<(t: OpenTicket) => void>>();

/** Called by a ticket tab while it shows `key`'s file; returns the unregister. */
export function registerOpenTicket(key: string, ticket: OpenTicket): () => void {
  open.set(key, ticket);
  for (const resolve of waiting.get(key) ?? []) resolve(ticket);
  waiting.delete(key);
  return () => {
    if (open.get(key) === ticket) open.delete(key);
  };
}

/** The ticket tab of `key`, opened when it isn't; null when it doesn't show within a few seconds. */
export async function openTicket(key: string, timeoutMs = 8000): Promise<OpenTicket | null> {
  const now = open.get(key);
  if (now) return now;
  const editors = maybeEditorService();
  if (!editors) return null;
  const shown = new Promise<OpenTicket | null>((resolve) => {
    const list = waiting.get(key) ?? [];
    list.push(resolve);
    waiting.set(key, list);
    setTimeout(() => resolve(null), timeoutMs);
  });
  await editors.openInput(ticketInput(key), { focus: true });
  return shown;
}
