/**
 * The `ticket` card's data (posted by the agent with `workflow_card`), read defensively, and the
 * pure parts of Start task: the message the agent gets, the stage a started task enters, the
 * status a workflow step moves the ticket to, and the JQL the ticket pickers search with.
 */
import type { WorkflowCard } from "@/bindings";

export type WorkMode = "guided" | "pair" | "solo";

export const WORK_MODES: readonly { value: WorkMode; label: string; name: string }[] = [
  { value: "guided", label: "Guided", name: "Guided" },
  { value: "pair", label: "Pair", name: "Pair" },
  { value: "solo", label: "Solo", name: "Solo" },
];

export interface TicketView {
  key: string;
  summary: string;
  type: string | null;
  status: string | null;
  priority: string | null;
  components: string[];
  labels: string[];
  assignee: string | null;
  parent: string | null;
  url: string | null;
  description: string | null;
  acceptance: string[];
  questions: string[];
  /** What the agent read besides the ticket: Confluence pages, code, other tickets. */
  found: FoundSource[];
}

/** A source the agent found: a web page (`url`) or a file of the session (`file`, a 1-based `line`). */
export interface FoundSource {
  label: string;
  url: string | null;
  file: { path: string; line: number | null } | null;
}

function foundSources(v: unknown): FoundSource[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((item): FoundSource[] => {
    if (typeof item !== "object" || item === null) return [];
    const o = item as Record<string, unknown>;
    const url = str(o.url);
    const f = typeof o.file === "object" && o.file !== null ? (o.file as Record<string, unknown>) : null;
    const path = str(f?.path) ?? (typeof o.file === "string" ? str(o.file) : null);
    const line = typeof f?.line === "number" && f.line > 0 ? Math.floor(f.line) : null;
    const file = path ? { path, line } : null;
    const web = url && /^https?:\/\//i.test(url) ? url : null;
    const label = str(o.label) ?? str(o.title) ?? web ?? path;
    if (!label || (!web && !file)) return [];
    return [{ label, url: web, file: web ? null : file }];
  });
}

const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;

export const isIssueKey = (s: string) => ISSUE_KEY.test(s);

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const strings = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()) : [];

/** The card's ticket, or null when its data has no key or summary. */
export function ticketView(card: WorkflowCard): TicketView | null {
  const d = typeof card.data === "object" && card.data !== null ? (card.data as Record<string, unknown>) : {};
  const key = str(d.key)?.toUpperCase() ?? null;
  const summary = str(d.summary);
  if (!key || !isIssueKey(key) || !summary) return null;
  return {
    key,
    summary,
    type: str(d.type),
    status: str(d.status),
    priority: str(d.priority),
    components: strings(d.components),
    labels: strings(d.labels),
    assignee: str(d.assignee),
    parent: str(d.parent),
    url: str(d.url),
    description: str(d.description),
    acceptance: strings(d.acceptance),
    questions: strings(d.questions),
    found: foundSources(d.found),
  };
}

/** How many criteria the card shows before "Show all n criteria". */
export const CRITERIA_SHOWN = 3;

/** The status colour of a status name: to do, in progress or done. */
export function statusTone(status: string | null): "todo" | "progress" | "done" {
  const s = (status ?? "").toLowerCase();
  if (/done|closed|resolved|complete|cancel/.test(s)) return "done";
  if (/progress|review|testing|develop|doing/.test(s)) return "progress";
  return "todo";
}

/** The `workflow.toml` stages a started task can enter: the stage after `ticket`, else `plan`. */
export function startStage(stages: readonly { id: string }[] | null | undefined): string | null {
  if (!stages?.length) return "plan";
  if (stages.some((s) => s.id === "plan")) return "plan";
  const at = stages.findIndex((s) => s.id === "ticket");
  return stages[at + 1]?.id ?? stages[0]!.id;
}

export interface StartChoices {
  mode: WorkMode;
  worktree: boolean;
  transition: boolean;
}

/** Start task's value: the choices, read by `workflow.card.ticket.start`. */
export type StartValue = StartChoices & { key: string; summary: string; issueType: string | null };

/** The action "Read the full ticket in the editor" runs, with `{ key, url }`. */
export const OPEN_TICKET_ACTION = "jira.ticket.open";

/** What the agent is told Start task chose (in English: it is for the agent). */
export function startNote(key: string, c: StartChoices, inProgress: string): string {
  const mode = WORK_MODES.find((m) => m.value === c.mode)?.name ?? "Guided";
  const parts = [
    `Work on ${key} in ${mode} mode.`,
    c.worktree ? "The IDE moves this session into the ticket's worktree." : "Work in the current checkout.",
    c.transition ? `The IDE moves ${key} to ${inProgress} in Jira.` : "The Jira status stays as it is.",
    "Plan the work next.",
  ];
  return parts.join(" ");
}

/** The statuses the workflow steps move to when `workflow.toml` names none. */
const DEFAULT_TRANSITIONS: Record<string, string> = {
  start: "In Progress",
  review: "Review",
  merged: "Testing",
};

/** The status `step` (`start`, `review`, `merged`…) moves a ticket to. */
export function transitionTarget(transitions: Record<string, string> | null | undefined, step: string): string | null {
  return transitions?.[step]?.trim() || DEFAULT_TRANSITIONS[step] || null;
}

const quoted = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/**
 * The JQL a ticket picker searches with: the key when the query is one, else the summary's words
 * (prefix-matched) in the workflow's project, most recently updated first.
 */
export function searchJql(query: string, project: string | null): string {
  const q = query.trim();
  const upper = q.toUpperCase();
  if (isIssueKey(upper)) return `key = ${upper}`;
  const inProject = project ? `project = ${quoted(project)}` : null;
  const words = q.replace(/["\\*?~^[\](){}+\-!&|:]/g, " ").trim();
  const text = words ? `summary ~ ${quoted(`${words}*`)}` : null;
  const where = [inProject, text].filter(Boolean).join(" AND ");
  return `${where ? `${where} ` : ""}ORDER BY updated DESC`;
}

/** Items with keys made from their text (repeated text gets `#2`, `#3`…), for React lists. */
export function keyed<T extends string>(items: readonly T[]): { key: string; value: T }[] {
  const seen = new Map<string, number>();
  return items.map((value) => {
    const n = (seen.get(value) ?? 0) + 1;
    seen.set(value, n);
    return { key: n > 1 ? `${value}#${n}` : value, value };
  });
}
