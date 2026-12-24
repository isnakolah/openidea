/**
 * A session's place in the project's workflow (`.openidea/workflow.toml`): its tag, its ticket,
 * the stage it is at and its pull request, as Sessions, the session header and the suggestion
 * card show and change them.
 */
import type {
  AgentEntry,
  AgentTask,
  PrRef,
  SessionTag,
  TaskWorkflow,
  TaskWorkflowPatch,
  Workflow_Serialize as Workflow,
  WorkflowStage,
} from "@/bindings";
import { branchIssueKey } from "@/platform/agentWorkItem";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { withoutName } from "@/platform/titles";
import { notifications } from "@/workbench/contributions";

export const SESSION_TAGS: readonly SessionTag[] = ["task", "review", "research"];

export const TAG_LABEL: Record<SessionTag, string> = {
  task: "Task",
  review: "Review",
  research: "Research",
};

export const TAG_DETAIL: Record<SessionTag, string> = {
  task: "Building a ticket",
  review: "Someone's PR",
  research: "Questions, spikes",
};

export type TagFilter = SessionTag | "all";

export type SessionsGrouping = "ticket" | "status";

/** A Jira-style issue key: `CRT-123`. */
const TICKET_KEY = /^[A-Z][A-Z0-9]{1,9}-[1-9]\d{0,6}$/;

/** `text` as an issue key (`crt-12` → `CRT-12`), or null when it isn't one. */
export function ticketKeyOf(text: string | null | undefined): string | null {
  const key = (text ?? "").trim().toUpperCase();
  return TICKET_KEY.test(key) ? key : null;
}

export const tagOf = (task: Pick<AgentTask, "workflow"> | null | undefined): SessionTag | null =>
  task?.workflow?.tag ?? null;

export const ticketOf = (task: Pick<AgentTask, "workflow"> | null | undefined): string | null =>
  task?.workflow?.ticketKey ?? null;

/** The ticket the session's branch names (`feature/CRT-636-dishes` → `CRT-636`). */
export function branchTicket(task: Pick<AgentTask, "branch"> | null | undefined): string | null {
  return ticketKeyOf(branchIssueKey(task?.branch ?? null));
}

/**
 * Tickets to offer for `task`: other sessions' tickets and the keys their branches name, the
 * most recently active first, without `task`'s own branch ticket (offered as the suggestion).
 */
export function recentTicketKeys(tasks: Iterable<AgentTask>, task: string | null, limit = 8): string[] {
  const keys = new Map<string, number>();
  for (const t of tasks) {
    if (t.id === task) continue;
    const when = t.updatedMs ?? t.createdMs ?? 0;
    for (const key of [ticketOf(t), branchTicket(t)]) {
      if (key && (keys.get(key) ?? -1) < when) keys.set(key, when);
    }
  }
  return [...keys.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([key]) => key)
    .slice(0, limit);
}

/** Where a session stands among the workflow's stages: the `index`th of `total` (1-based). */
export interface StageProgress {
  index: number;
  total: number;
  label: string;
  round: number;
}

export function stageProgress(
  workflow: TaskWorkflow | null | undefined,
  stages: readonly Pick<WorkflowStage, "id" | "label">[] | null | undefined,
): StageProgress | null {
  if (!workflow?.stage || !stages?.length) return null;
  const at = stages.findIndex((s) => s.id === workflow.stage);
  if (at < 0) return null;
  return { index: at + 1, total: stages.length, label: stages[at]!.label, round: workflow.round ?? 1 };
}

/**
 * The colour of the current stage: `needsYou` when the session waits on the user (a question, a
 * failure, or open threads on its pull request while the agent is idle), `working` while the
 * agent works, else `idle`.
 */
export type StageTone = "working" | "needsYou" | "idle";

export function stageTone(kind: string, openThreads: number): StageTone {
  if (kind === "running") return "working";
  if (kind === "waiting" || kind === "failed" || openThreads > 0) return "needsYou";
  return "idle";
}

/** Whether the session's latest `reviewSend` card ("Your review of PR n") is still to be sent. */
export function hasUnsentReview(entries: readonly AgentEntry[] | null | undefined): boolean {
  if (!entries) return false;
  const states = new Map<string, string>();
  for (const e of entries) if (e.type === "card" && e.card.kind === "reviewSend") states.set(e.card.id, e.card.state);
  return [...states.values()].some((s) => s === "active");
}

/** What follows the stage on a row: `3/6 Build · agent working`, `4/5 Comments · review not sent`. */
export function stageNote(kind: string, reviewUnsent: boolean): string | null {
  if (kind === "running") return "agent working";
  if (reviewUnsent) return "review not sent";
  return null;
}

/** The type and status of `key` from the session's latest `ticket` card for it, when it posted one. */
export function ticketCardFacts(
  entries: readonly AgentEntry[] | null | undefined,
  key: string | null,
): { type: string | null; status: string | null } | null {
  if (!entries || !key) return null;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!;
    if (e.type !== "card" || e.card.kind !== "ticket") continue;
    const d = (e.card.data ?? {}) as { key?: unknown; type?: unknown; status?: unknown };
    if (typeof d.key !== "string" || d.key.toUpperCase() !== key) continue;
    const type = typeof d.type === "string" && d.type ? d.type : null;
    const status = typeof d.status === "string" && d.status ? d.status : null;
    return type || status ? { type, status } : null;
  }
  return null;
}

/** `Story · Jira: Review`. */
export function ticketFactsText(facts: { type: string | null; status: string | null }): string {
  const status = facts.status;
  return [facts.type, status ? tx`Jira: ${status}` : null].filter(Boolean).join(" · ");
}

/** `PR 8768`: the abbreviation reads the same in every language. */
export const prLabel = (pr: Pick<PrRef, "id">) => `PR ${pr.id}`;

/** The ticket's page on the project's Jira, when the workflow names one. */
export function ticketUrl(baseUrl: string | null | undefined, key: string): string | null {
  if (!baseUrl) return null;
  return `${baseUrl.replace(/\/+$/, "")}/browse/${encodeURIComponent(key)}`;
}

/** Changes `task`'s place in the workflow; says so when that fails. */
export async function setWorkflow(task: string, patch: TaskWorkflowPatch): Promise<boolean> {
  try {
    // The backend sends the changed task with its task event, which updates every view.
    await call(commands.agentSetWorkflow(task, patch));
    return true;
  } catch (e) {
    notifications().notify({
      level: "error",
      title: tx("Couldn't change the session's workflow"),
      body: e instanceof Error ? e.message : String(e),
    });
    return false;
  }
}

/** Tags `task`, or clears its tag with null. */
export const setSessionTag = (task: string, tag: SessionTag | null) =>
  setWorkflow(task, tag ? { tag } : { clear: ["tag"] });

/** Groups `task` under `key`, or takes it out of its ticket with null. */
export const setSessionTicket = (task: string, key: string | null) =>
  setWorkflow(task, key ? { ticketKey: key } : { clear: ["ticketKey"] });

const REVIEW_STEP_LABEL: Record<string, string> = {
  intro: "Intro",
  worktree: "Worktree",
  prereview: "Pre-review",
  comments: "Comments",
  send: "Send",
};

/**
 * The stages a session goes through: reviewing someone else's pull request has its own steps
 * (`[review] stages`), everything else the workflow's `[[stage]]` list.
 */
export function sessionStages(
  workflow: Pick<Workflow, "stages" | "review"> | null | undefined,
  tag: SessionTag | null,
): Pick<WorkflowStage, "id" | "label">[] {
  if (!workflow) return [];
  const review = workflow.review?.stages ?? [];
  if (tag === "review" && review.length) return review.map((id) => ({ id, label: REVIEW_STEP_LABEL[id] ?? id }));
  return workflow.stages;
}

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const superscript = (n: number) => [...String(n)].map((d) => SUPERSCRIPT[Number(d)] ?? d).join("");

/** What the agent or an older IDE may have put in front of the summary: `[KEY]`, `KEY:`, `2/6`, `Done ·`. */
const TITLE_PREFIX = /^\s*(?:\[[A-Z][A-Z0-9]*-\d+\]|[A-Z][A-Z0-9]*-\d+\s*[:·-])?\s*(?:\d+\/\d+\s+|Done\s*·\s*)?/;

/**
 * The chat title of a ticket session, which the IDE derives from where the session is: `[KEY] 2/6
 * summary`, `[KEY] Build ² summary` once review sent the work back, `[KEY] Done · summary` after the
 * merge, and `[KEY] 0/6 summary` before the first stage. The summary is the session's own title
 * without a key or step count of its own, so the agent never types the progress. Other sessions
 * keep their title.
 */
export function workflowTitle(
  title: string,
  ticketKey: string | null,
  stages: readonly Pick<WorkflowStage, "id" | "label">[],
  workflow: TaskWorkflow | null | undefined,
  done = false,
): string {
  if (!ticketKey || !stages.length) return title;
  const summary = withoutName(ticketKey, title).replace(TITLE_PREFIX, "").trim() || title.trim();
  const progress = stageProgress(workflow, stages);
  const place = done
    ? `${tx("Done")} ·`
    : !progress
      ? `0/${stages.length}`
      : progress.round > 1 && progress.index < stages.length
        ? `${progress.label} ${superscript(progress.round)}`
        : `${progress.index}/${progress.total}`;
  return `[${ticketKey}] ${place} ${summary}`;
}
