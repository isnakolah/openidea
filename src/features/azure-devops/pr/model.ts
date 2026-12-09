/**
 * Pure helpers of the pull request tab: its editor input, the read-only document of a file at the
 * pull request's revision, Azure DevOps pull request links, thread filters and titles.
 */
import type { AdoChangeKind, AdoThread, AdoThreadStatus } from "@/platform/ipc";
import type { EditorInput } from "@/workbench/contributions";

export const PR_KIND = "azureDevOps.pr";

/** The action that opens a pull request's tab: `{ id, thread?, url? }`. */
export const OPEN_PR_ACTION = "azureDevOps.pullRequest.open";

/** `DiffData.context.kind` of a pull request file's diff. */
export const PR_DIFF_CONTEXT = "azureDevOps.pullRequest";

export type PrTabId = "overview" | "threads" | "files";

export interface PrInputData {
  id: number;
}

export function prInput(id: number): EditorInput {
  return { kind: PR_KIND, key: `${PR_KIND}:${id}`, data: { id } satisfies PrInputData };
}

export function prIdOfInput(input: EditorInput): number | null {
  const id = (input.data as Partial<PrInputData> | undefined)?.id;
  return typeof id === "number" && Number.isInteger(id) && id > 0 ? id : null;
}

/** A positive integer from a number or a string (`8768`, `"8768"`, `"!8768"`, `"#8768"`). */
export function positiveInt(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.trim().replace(/^[!#]/, "")) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** What `azureDevOps.pullRequest.open` takes. */
export interface OpenPrArgs {
  id: number;
  /** Focus this thread in the Threads tab. */
  thread?: number | null;
  /** The pull request's page; opened in the browser when it is not the project's repository. */
  url?: string | null;
}

/** The action's argument: `{id, thread?, url?}`, a number, or a pull request URL. */
export function parseOpenPrArgs(arg: unknown): OpenPrArgs | null {
  const direct = positiveInt(arg);
  if (direct) return { id: direct };
  if (typeof arg === "string") {
    const link = parsePrUrl(arg);
    return link ? { id: link.id, thread: link.thread, url: arg } : null;
  }
  if (!arg || typeof arg !== "object") return null;
  const a = arg as Record<string, unknown>;
  const url = typeof a.url === "string" ? a.url : null;
  const fromUrl = url ? parsePrUrl(url) : null;
  const id = positiveInt(a.id) ?? positiveInt(a.pr) ?? fromUrl?.id ?? null;
  if (!id) return null;
  return { id, thread: positiveInt(a.thread) ?? fromUrl?.thread ?? null, url };
}

export interface PrUrl {
  org: string;
  project: string;
  repo: string;
  id: number;
  /** `?discussionId=` */
  thread: number | null;
}

/** An Azure DevOps pull request page: `https://dev.azure.com/<org>/<project>/_git/<repo>/pullrequest/<id>`. */
export function parsePrUrl(url: string): PrUrl | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  let segs = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  let org: string | undefined;
  const host = u.hostname.toLowerCase();
  if (host === "dev.azure.com") org = segs.shift();
  else if (host.endsWith(".visualstudio.com")) org = host.slice(0, -".visualstudio.com".length);
  else return null;
  if (segs[0]?.toLowerCase() === "defaultcollection") segs = segs.slice(1);
  const git = segs.findIndex((s) => s === "_git");
  if (!org || git < 1 || segs[git + 2]?.toLowerCase() !== "pullrequest") return null;
  const id = positiveInt(segs[git + 3]);
  if (!id) return null;
  return {
    org,
    project: segs[git - 1]!,
    repo: segs[git + 1]!,
    id,
    thread: positiveInt(u.searchParams.get("discussionId")),
  };
}

const sameName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;

/** Whether a pull request page is in the repository `repo` (names compare without case). */
export function isPrOfRepo(link: PrUrl, repo: { org: string; project: string; repo: string }): boolean {
  return sameName(link.org, repo.org) && sameName(link.project, repo.project) && sameName(link.repo, repo.repo);
}

/** `feature/x` for `refs/heads/feature/x`. */
export const branchName = (ref: string) => ref.replace(/^refs\/heads\//, "");

export const fileName = (path: string) => path.split("/").pop() ?? path;

// ---------------------------------------------------------------------------
// A file at the pull request's revision

export interface PrFileTarget {
  /** The repository root. */
  repo: string;
  pr: number;
  commit: string;
  /** Relative to the repository root. */
  path: string;
}

const PR_FILE_SCHEME = "ado-pr:";

/** The read-only document of a pull request's file: `ado-pr:<hex of its JSON>/<file name>`. */
export function prFileUri(t: PrFileTarget): string {
  const json = JSON.stringify({ repo: t.repo, pr: t.pr, commit: t.commit, path: t.path });
  const hex = Array.from(new TextEncoder().encode(json), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${PR_FILE_SCHEME}${hex}/${encodeURIComponent(fileName(t.path))}`;
}

export function prFileOf(uri: string): PrFileTarget | null {
  if (!uri.startsWith(PR_FILE_SCHEME)) return null;
  const hex = /^ado-pr:([0-9a-fA-F]+)\//.exec(uri)?.[1];
  if (!hex || hex.length % 2) return null;
  try {
    const bytes = Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16));
    const v = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    const pr = positiveInt(v.pr);
    return typeof v.repo === "string" && pr && typeof v.commit === "string" && typeof v.path === "string"
      ? { repo: v.repo, pr, commit: v.commit, path: v.path }
      : null;
  } catch {
    return null;
  }
}

/** The tab title of a pull request's file: `ScopeExtensions.cs @ PR 8768`. */
export const prFileTitle = (t: Pick<PrFileTarget, "pr" | "path">) => `${fileName(t.path)} @ PR ${t.pr}`;

// ---------------------------------------------------------------------------
// Threads

export type ThreadFilter = "active" | "all";

export const isOpenThread = (t: Pick<AdoThread, "status">) => t.status === "active" || t.status === "pending";

/** The 0-based line a thread is shown at: the last line it covers, on the new side, else the old side. */
export function anchorLine(t: AdoThread): number | null {
  const a = t.anchor;
  return a?.right?.endLine ?? a?.left?.endLine ?? null;
}

/** The threads people wrote, open ones only for `active`: general comments first, then by file and line. */
export function visibleThreads(threads: readonly AdoThread[] | null, filter: ThreadFilter): AdoThread[] {
  return (threads ?? [])
    .filter((t) => !t.system && t.comments.length > 0 && (filter === "all" || isOpenThread(t)))
    .sort((a, b) => {
      const pa = a.anchor?.path ?? "";
      const pb = b.anchor?.path ?? "";
      return pa.localeCompare(pb) || (anchorLine(a) ?? -1) - (anchorLine(b) ?? -1) || a.id - b.id;
    });
}

/** Consecutive threads of {@link visibleThreads} grouped by file; `path` null for general comments. */
export function groupByFile(threads: readonly AdoThread[]): Array<{ path: string | null; threads: AdoThread[] }> {
  const out: Array<{ path: string | null; threads: AdoThread[] }> = [];
  for (const t of threads) {
    const path = t.anchor?.path ?? null;
    const last = out.at(-1);
    if (last && last.path === path) last.threads.push(t);
    else out.push({ path, threads: [t] });
  }
  return out;
}

/** Open threads per file path. */
export function openThreadCounts(threads: readonly AdoThread[] | null): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of threads ?? [])
    if (!t.system && t.anchor && isOpenThread(t)) out.set(t.anchor.path, (out.get(t.anchor.path) ?? 0) + 1);
  return out;
}

/** The statuses the status menu offers, in Azure DevOps' order. */
export const THREAD_STATUSES: readonly AdoThreadStatus[] = [
  "active",
  "pending",
  "fixed",
  "wontFix",
  "closed",
  "byDesign",
];

/** A thread status the agent wrote in words (`Active`, `resolved`, `won't fix`…). */
export function parseThreadStatus(v: unknown): AdoThreadStatus | null {
  if (typeof v !== "string") return null;
  const s = v
    .trim()
    .toLowerCase()
    .replace(/[\s_'-]/g, "");
  if (!s) return null;
  if (s === "active" || s === "open" || s === "inprogress") return "active";
  if (s === "pending") return "pending";
  if (s === "fixed" || s === "resolved") return "fixed";
  if (s === "wontfix") return "wontFix";
  if (s === "closed") return "closed";
  if (s === "bydesign") return "byDesign";
  return null;
}

/** The letter of a changed file's kind, as the changes views show it. */
export function changeLetter(kind: AdoChangeKind): string {
  switch (kind) {
    case "added":
      return "A";
    case "deleted":
      return "D";
    case "renamed":
      return "R";
    case "modified":
      return "M";
  }
}

/** The title split into text and Jira keys (`CRT-719`), so the keys can be links. */
export function splitIssueKeys(text: string): Array<string | { key: string }> {
  const out: Array<string | { key: string }> = [];
  const re = /\b[A-Z][A-Z0-9]+-\d+\b/g;
  let at = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push({ key: m[0] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}
