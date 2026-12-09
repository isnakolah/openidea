/**
 * The `data` of the workflow cards this feature draws, read permissively (v1): a missing list
 * is empty, an unknown status falls back to a neutral one and a malformed list item is left
 * out, but a card without what it is about (a decision without its question, a list that is not
 * a list) is unusable, and its renderer shows the plain card instead. The host checks the core
 * fields when the agent posts the card; the extras read here (`verdict`, `output`, `files`,
 * `status`, `ticketKey`…) are optional and pass through it.
 */

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const bool = (v: unknown): boolean => v === true;
const count = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : undefined;

/** Items of `v` that `read` accepts; null when `v` is neither a list nor left out. */
function list<T>(v: unknown, read: (item: unknown, index: number) => T | null): T[] | null {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) return null;
  return v.flatMap((item, i) => {
    const r = read(item, i);
    return r === null ? [] : [r];
  });
}

/** A file and, optionally, its 1-based line. */
export interface FileRef {
  path: string;
  line?: number;
}

const PATH_LINE = /^(.+?):(\d+)$/;

/** `{ path, line? }`, or the text `path:line`. */
export function readFileRef(v: unknown): FileRef | null {
  if (typeof v === "string") {
    const text = v.trim();
    if (!text) return null;
    const m = PATH_LINE.exec(text);
    return m ? { path: m[1]!, line: Math.max(1, Number(m[2])) } : { path: text };
  }
  if (!isObj(v)) return null;
  const path = str(v.path);
  if (!path) return null;
  const line = count(v.line);
  return line ? { path, line } : { path };
}

/** Where a link goes: a web page, or a file of the session's checkout. */
export type Target = { url: string } | { file: FileRef };

const WEB = /^https?:\/\//i;

export function readTarget(v: unknown): Target | null {
  if (typeof v === "string" && WEB.test(v.trim())) return { url: v.trim() };
  if (isObj(v) && typeof v.url === "string" && WEB.test(v.url.trim())) return { url: v.url.trim() };
  const file = readFileRef(v);
  return file ? { file } : null;
}

export interface PrLink {
  id: string;
  url?: string;
}

function readPr(v: unknown): PrLink | undefined {
  if (!isObj(v)) return undefined;
  const id = str(v.id) ?? (typeof v.id === "number" ? String(v.id) : undefined);
  if (!id) return undefined;
  const url = str(v.url);
  return url && WEB.test(url) ? { id, url } : { id };
}

const TICKET_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;

export function readTicketKey(v: unknown): string | undefined {
  const key = str(v);
  return key && TICKET_KEY.test(key) ? key : undefined;
}

// plan

export interface PlanStep {
  /** Unique in the plan, for the list. */
  key: string;
  text: string;
  files: FileRef[];
  done: boolean;
  /** The step the agent is on. */
  current: boolean;
}

export interface PlanData {
  steps: PlanStep[];
  /** The expanded story the plan comes from: a document in the editor, never posted to the tracker. */
  document?: FileRef;
  /** The user approved the plan (the agent records it once told). */
  approved: boolean;
}

export function readPlan(data: unknown): PlanData | null {
  if (!isObj(data)) return null;
  const steps = list(data.steps, (s, i) => {
    const key = String(i);
    if (typeof s === "string") return str(s) ? { key, text: s.trim(), files: [], done: false, current: false } : null;
    if (!isObj(s)) return null;
    const text = str(s.text);
    if (!text) return null;
    const files = list(s.files, readFileRef) ?? [];
    const file = readFileRef(s.file);
    return { key, text, files: file ? [file, ...files] : files, done: bool(s.done), current: bool(s.current) };
  });
  if (!steps || !steps.length) return null;
  const document = readFileRef(data.document) ?? undefined;
  return { steps, approved: bool(data.approved), ...(document && { document }) };
}

// decision

export interface DecisionOption {
  id: string;
  label: string;
  description?: string;
  recommended: boolean;
}

export interface DecisionData {
  question: string;
  options: DecisionOption[];
  chosen?: string;
  /** Which of the plan's questions this is (1-based) and how many there are: "Decision 1 of 2". */
  index?: number;
  total?: number;
}

export function readDecision(data: unknown): DecisionData | null {
  if (!isObj(data)) return null;
  const question = str(data.question);
  const options = list(data.options, (o) => {
    if (!isObj(o)) return null;
    const id = str(o.id);
    const label = str(o.label);
    if (!id || !label) return null;
    return { id, label, description: str(o.description), recommended: bool(o.recommended) };
  });
  if (!question || !options || !options.length) return null;
  const chosen = str(data.chosen);
  const index = count(data.index);
  const total = count(data.total);
  const place = index && total && index <= total ? { index, total } : {};
  return { question, options, chosen: options.some((o) => o.id === chosen) ? chosen : undefined, ...place };
}

// checks

export type CheckStatus = "pending" | "running" | "passed" | "failed" | "skipped";
const CHECK_STATUSES = new Set<string>(["pending", "running", "passed", "failed", "skipped"]);
const CHECK_ALIASES: Record<string, CheckStatus> = { pass: "passed", ok: "passed", fail: "failed", error: "failed" };

export interface Check {
  id: string;
  label: string;
  status: CheckStatus;
  detail?: string;
  output?: Target;
}

export interface ChecksData {
  checks: Check[];
}

function readCheckStatus(v: unknown): CheckStatus {
  const s = typeof v === "string" ? v.toLowerCase() : "";
  return CHECK_STATUSES.has(s) ? (s as CheckStatus) : (CHECK_ALIASES[s] ?? "pending");
}

export function readChecks(data: unknown): ChecksData | null {
  if (!isObj(data)) return null;
  const checks = list(data.checks, (c, i) => {
    if (!isObj(c)) return null;
    const label = str(c.label) ?? str(c.id);
    if (!label) return null;
    return {
      id: str(c.id) ?? String(i),
      label,
      status: readCheckStatus(c.status),
      detail: str(c.detail),
      output: readTarget(c.output) ?? undefined,
    };
  });
  return checks && checks.length ? { checks } : null;
}

// findings

export type Severity = "blocker" | "major" | "minor" | "info";
const SEVERITIES = new Set<string>(["blocker", "major", "minor", "info"]);
const SEVERITY_ALIASES: Record<string, Severity> = {
  critical: "blocker",
  high: "blocker",
  medium: "major",
  low: "minor",
  note: "info",
};

export interface Finding {
  id: string;
  severity: Severity;
  text: string;
  file?: FileRef;
  fixed: boolean;
}

export interface FindingsData {
  findings: Finding[];
  /** One line on the result: "Ready after two fixes. Nothing blocks the PR." */
  verdict?: string;
  /** What the changes were compared with, such as `origin/main`. */
  base?: string;
  /** How many checks the pre-review ran. */
  checkCount?: number;
  /** How many files the work changed: they wait in the Commit tool window. */
  changedFiles?: number;
}

function readSeverity(v: unknown): Severity {
  const s = typeof v === "string" ? v.toLowerCase() : "";
  return SEVERITIES.has(s) ? (s as Severity) : (SEVERITY_ALIASES[s] ?? "info");
}

export function readFindings(data: unknown): FindingsData | null {
  if (!isObj(data)) return null;
  const findings = list(data.findings, (f, i) => {
    if (!isObj(f)) return null;
    const text = str(f.text);
    if (!text) return null;
    return {
      id: str(f.id) ?? String(i + 1),
      severity: readSeverity(f.severity),
      text,
      file: readFileRef(f.file) ?? undefined,
      fixed: bool(f.fixed),
    };
  });
  if (!findings) return null;
  return {
    findings,
    verdict: str(data.verdict),
    base: str(data.base),
    checkCount: count(data.checkCount),
    changedFiles: count(data.changedFiles),
  };
}

// commits

export interface Commit {
  sha?: string;
  subject: string;
  body?: string;
  /** How many files the commit changes. */
  files?: number;
  /** The files a commit not made yet takes, relative to the session folder, when the card lists them. */
  paths?: string[];
}

export interface CommitsData {
  commits: Commit[];
}

/** Whether the card plans a commit not made yet that lists its files, which Commit can make. */
export const plansCommits = (data: CommitsData) => data.commits.some((c) => !c.sha && !!c.paths?.length);

export function readCommits(data: unknown): CommitsData | null {
  if (!isObj(data)) return null;
  const commits = list(data.commits, (c) => {
    if (!isObj(c)) return null;
    const subject = str(c.subject);
    if (!subject) return null;
    const files = Array.isArray(c.files) ? c.files.length : count(c.files);
    const paths = Array.isArray(c.files) ? c.files.flatMap((f) => str(f) ?? []) : undefined;
    return { sha: str(c.sha), subject, body: str(c.body), files, ...(paths && { paths }) };
  });
  return commits && commits.length ? { commits } : null;
}

// checklists (completed, backToBuild)

export type ItemStatus = "done" | "running" | "todo";

export interface ChecklistItem {
  /** Unique in the list. */
  key: string;
  text: string;
  status: ItemStatus;
  link?: Target;
}

function readChecklist(v: unknown): ChecklistItem[] | null {
  return list(v, (item, i) => {
    const key = String(i);
    if (typeof item === "string") return str(item) ? { key, text: item.trim(), status: "todo" } : null;
    if (!isObj(item)) return null;
    const text = str(item.text);
    if (!text) return null;
    const s = str(item.status)?.toLowerCase();
    const status: ItemStatus = s === "done" || s === "running" || s === "todo" ? s : bool(item.done) ? "done" : "todo";
    const link = readTarget(item.file ?? item.url ?? item.link) ?? undefined;
    return { key, text, status, link };
  });
}

// completed

export interface CompletedData {
  pr?: PrLink;
  /** The branch the PR went into, such as `main`. */
  target?: string;
  ticketKey?: string;
  /** The heading over the checklist: "After the next nonprod deploy". */
  checklistTitle?: string;
  checklist: ChecklistItem[];
}

export function readCompleted(data: unknown): CompletedData | null {
  if (data === null || data === undefined) return { checklist: [] };
  if (!isObj(data)) return null;
  const checklist = readChecklist(data.checklist);
  if (!checklist) return null;
  return {
    pr: readPr(data.pr),
    target: str(data.target),
    ticketKey: readTicketKey(data.ticketKey),
    checklistTitle: str(data.checklistTitle),
    checklist,
  };
}

// backToBuild

export interface BackToBuildData {
  round: number;
  checklist: ChecklistItem[];
  pr?: PrLink;
  ticketKey?: string;
}

export function readBackToBuild(data: unknown): BackToBuildData | null {
  if (!isObj(data)) return null;
  const round = count(data.round);
  const checklist = readChecklist(data.checklist);
  if (!round || !checklist) return null;
  return { round, checklist, pr: readPr(data.pr), ticketKey: readTicketKey(data.ticketKey) };
}
