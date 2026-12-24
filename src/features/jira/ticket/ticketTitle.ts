/** Ticket tab titles: the key, then the summary once the tab has read it. */
import { withoutName } from "@/platform/titles";
import { notifyTabTitlesChanged, type EditorInput } from "@/workbench/contributions";
import { ticketKeyOfInput } from "./ticketModel";

const summaries = new Map<string, string>();

export function ticketTabTitle(input: EditorInput): string {
  const key = ticketKeyOfInput(input) ?? "";
  const summary = withoutName(key, summaries.get(key) ?? "");
  return summary ? `${key} · ${summary}` : key;
}

export function setTicketSummary(key: string, summary: string) {
  if (summaries.get(key) === summary) return;
  summaries.set(key, summary);
  notifyTabTitlesChanged();
}
