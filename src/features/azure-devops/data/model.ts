/** Pure helpers of the Azure DevOps pull request list: scopes, client-side search, vote summaries. */
import type { AdoPrQuery, AdoPrScope, AdoPrSummary, AdoReviewer } from "@/platform/ipc";

/** The scope tabs, in order. */
export const SCOPES: readonly AdoPrScope[] = ["mine", "reviewRequested", "active", "completed"];

/** Pull requests asked for per page. */
export const PAGE_SIZE = 50;

export function scopeLabel(scope: AdoPrScope): string {
  switch (scope) {
    case "mine":
      return "Mine";
    case "reviewRequested":
      return "Review requested";
    case "active":
      return "Active";
    case "completed":
      return "Completed";
  }
}

export function scopeQuery(scope: AdoPrScope, skip = 0, top = PAGE_SIZE): AdoPrQuery {
  return { scope, skip, top };
}

/**
 * Whether `pr` matches the search text: `!123` (or `#123`, `123`) for its id, else every
 * word must appear in the title, the source or target branch, or the author's name.
 */
export function matchesSearch(pr: AdoPrSummary, search: string): boolean {
  const text = search.trim().toLowerCase();
  if (!text) return true;
  const id = /^[!#]?(\d+)$/.exec(text);
  if (id) return String(pr.id).startsWith(id[1]!);
  const haystack = [pr.title, pr.sourceBranch, pr.targetBranch, pr.author.displayName, pr.author.uniqueName]
    .join("\n")
    .toLowerCase();
  return text.split(/\s+/).every((word) => haystack.includes(word));
}

export function filterPullRequests(items: readonly AdoPrSummary[], search: string): AdoPrSummary[] {
  return items.filter((pr) => matchesSearch(pr, search));
}

export interface VoteSummary {
  approved: number;
  /** Approved with suggestions. */
  suggestions: number;
  waiting: number;
  rejected: number;
  /** Required reviewers that have not voted yet. */
  requiredPending: number;
}

/** Counts the people's votes; groups (teams) vote through their members and are left out. */
export function voteSummary(reviewers: readonly AdoReviewer[]): VoteSummary {
  const s: VoteSummary = { approved: 0, suggestions: 0, waiting: 0, rejected: 0, requiredPending: 0 };
  for (const r of reviewers) {
    if (r.vote >= 10) s.approved++;
    else if (r.vote > 0) s.suggestions++;
    else if (r.vote <= -10) s.rejected++;
    else if (r.vote < 0) s.waiting++;
    else if (r.isRequired && !r.hasDeclined) s.requiredPending++;
  }
  return s;
}

/** The most important state of a pull request, for its row's tag (`null`: plain active). */
export type PrTag = "draft" | "completed" | "abandoned" | "conflicts" | null;

export function prTag(pr: AdoPrSummary): PrTag {
  if (pr.status === "completed") return "completed";
  if (pr.status === "abandoned") return "abandoned";
  if (pr.isDraft) return "draft";
  if (pr.mergeStatus === "conflicts") return "conflicts";
  return null;
}
