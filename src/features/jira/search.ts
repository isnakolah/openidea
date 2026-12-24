/** Finds Jira tickets for the ticket pickers (`registerTicketSearchProvider`). */
import { call, commands, nextRequestId } from "@/platform/ipc";
import type { TicketSearchProvider, TicketSearchResult } from "@/workbench/contributions";
import { workflowProject } from "./site";
import { searchJql } from "./ticket/ticketData";

const LIMIT = 20;

export const jiraTicketSearch: TicketSearchProvider = {
  id: "jira",
  search: async (query: string, signal: AbortSignal): Promise<TicketSearchResult[]> => {
    const request = nextRequestId();
    const abort = () => void commands.cancelRequest(request).catch(() => undefined);
    signal.addEventListener("abort", abort, { once: true });
    try {
      const result = await call(commands.jiraSearch(null, request, searchJql(query, workflowProject()), 0, LIMIT));
      return result.issues.map((i) => ({
        key: i.key,
        summary: i.summary,
        status: i.status?.name ?? null,
        category: i.status?.category ?? null,
        url: i.url,
      }));
    } catch {
      return [];
    } finally {
      signal.removeEventListener("abort", abort);
    }
  },
};
