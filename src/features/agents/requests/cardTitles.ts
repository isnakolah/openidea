import type { WorkflowCardKind } from "@/bindings";

/** What each kind of card is called when the agent gave it no title (English; shown through `tx`). */
export const KIND_TITLES: Record<WorkflowCardKind, string> = {
  ticket: "Ticket",
  worktree: "Worktree",
  plan: "Plan",
  decision: "Decision",
  checks: "Checks",
  findings: "Pre-review findings",
  commits: "Commits",
  prDraft: "Pull request draft",
  prStatus: "Pull request",
  reviewThread: "Review thread",
  completed: "Pull request completed",
  backToBuild: "Back to build",
  reviewSend: "Your review",
  suggestion: "Suggestion",
  ticketEdit: "Ticket edit",
  commands: "Commands to run",
};
