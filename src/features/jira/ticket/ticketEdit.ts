import { isIssueKey } from "./ticketData";

interface TicketEditData {
  ticketKey?: unknown;
  summary?: unknown;
  fields?: unknown;
}

/** A `ticketEdit` card's data: the ticket, what changed in a sentence, and the fields changed. */
export function ticketEditData(data: unknown): { key: string; summary: string | null; fields: string[] } | null {
  const d = (typeof data === "object" && data !== null ? data : {}) as TicketEditData;
  const key = typeof d.ticketKey === "string" ? d.ticketKey.trim().toUpperCase() : "";
  if (!isIssueKey(key)) return null;
  const fields = Array.isArray(d.fields)
    ? d.fields.filter((f): f is string => typeof f === "string" && !!f.trim())
    : [];
  return {
    key,
    summary: typeof d.summary === "string" && d.summary.trim() ? d.summary : null,
    fields,
  };
}
