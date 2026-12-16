/**
 * What each workflow card of this feature asks the user, for the queue above the message box;
 * null while it only reports. `OWN_ACTIONS` are the agent buttons a card draws itself.
 */
import { tx } from "@/platform/i18n";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import type { ChatCardAsks } from "@/workbench/contributions";
import { plansCommits, readCommits, readCompleted, readDecision, readFindings, readPlan } from "./data";

/** The card's own buttons: `workflow.card.<kind>.<id>`. */
export const APPROVE_ACTION = "approve";
export const CHANGE_ACTION = "change";
export const CHOOSE_ACTION = "choose";
export const SKIP_ACTION = "skip";
export const FIX_SELECTED_ACTION = "fixSelected";
export const SKIP_ALL_ACTION = "skipAll";
export const CONFIRM_ACTION = "confirm";
export const NOT_NOW_ACTION = "notNow";

export const PLAN_ACTIONS = [APPROVE_ACTION, CHANGE_ACTION] as const;

/** The `[jira] transitions` step a merged pull request moves its ticket by, and its status when the file has none. */
export const MERGED_STEP = "merged";
const MERGED_STATUS = "Testing";

type MergedStatus = {
  workflow: {
    jira?: { transitions?: Record<string, string> | null } | null;
  } | null;
};
export const mergedStatus = (s: MergedStatus) => s.workflow?.jira?.transitions?.[MERGED_STEP] || MERGED_STATUS;

export const planAsks: ChatCardAsks = (card) => {
  const plan = card.state === "active" ? readPlan(card.data) : null;
  if (!plan || plan.approved || plan.steps.some((s) => s.done || s.current)) return null;
  return {
    title: tx("Build it this way?"),
    parts: [plan.steps.map((s) => s.text).join("\n")],
  };
};

export const decisionAsks: ChatCardAsks = (card) => {
  const decision = card.state === "active" ? readDecision(card.data) : null;
  if (!decision || decision.chosen !== undefined) return null;
  return {
    title: decision.question,
    parts: [[decision.question, ...decision.options.map((o) => o.id)].join("\n")],
  };
};

export const findingsAsks: ChatCardAsks = (card) => {
  const open = card.state === "active" ? readFindings(card.data)?.findings.filter((f) => !f.fixed) : null;
  if (!open?.length) return null;
  return {
    title: tx("Which of these should be fixed?"),
    parts: open.map((f) => `${f.id}\n${f.text}`),
  };
};

export const commitsTitle = (count: number) =>
  count === 1 ? tx("Make this commit?") : tx`Make these ${count} commits?`;

export const commitsAsks: ChatCardAsks = (card) => {
  const data = card.state === "dismissed" ? null : readCommits(card.data);
  if (!data || !plansCommits(data)) return null;
  const planned = data.commits.filter((c) => !c.sha);
  return {
    title: commitsTitle(planned.length),
    parts: planned.map((c) => c.subject),
  };
};

export const completedAsks: ChatCardAsks = (card, { ticketKey }) => {
  const data = card.state === "active" ? readCompleted(card.data) : null;
  const key = data?.ticketKey ?? ticketKey;
  if (!data || !key) return null;
  const status = mergedStatus(useProjectWorkflow.getState());
  return { title: tx`Move ${key} to ${status}?`, parts: [key] };
};
