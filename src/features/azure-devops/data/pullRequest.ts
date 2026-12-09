/**
 * Any Azure DevOps pull request by id, whatever branch is checked out: its details, pushes,
 * threads, checks, changed files and work items, loaded on demand for the pull request tab, the
 * file at the pull request's revision and the review thread cards. The writes (reply, status,
 * comment) run only from a user's click on a button and reload the threads after.
 */
import { create } from "zustand";
import type {
  AdoIteration,
  AdoPrChange,
  AdoPrChecks,
  AdoPrDetails,
  AdoThread,
  AdoThreadStatus,
  AdoWorkItem,
} from "@/platform/ipc";
import { call, commands } from "@/platform/ipc";
import { reloadThreads, useBranchPr } from "./branchPr";
import { connectedRoot } from "./connection";

export interface PrEntry {
  /** The repository the pull request was read from. */
  root: string;
  details: AdoPrDetails | null;
  iterations: AdoIteration[] | null;
  threads: AdoThread[] | null;
  checks: AdoPrChecks | null;
  changes: AdoPrChange[] | null;
  workItems: AdoWorkItem[] | null;
  loading: boolean;
  error: string | null;
}

export const usePullRequests = create<{ prs: Readonly<Record<number, PrEntry>> }>(() => ({ prs: {} }));

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function patch(id: number, p: Partial<PrEntry>) {
  usePullRequests.setState((s) => {
    const prev = s.prs[id];
    if (!prev && !p.root) return s;
    return { prs: { ...s.prs, [id]: { ...(prev ?? emptyEntry(p.root!)), ...p } } };
  });
}

function emptyEntry(root: string): PrEntry {
  return {
    root,
    details: null,
    iterations: null,
    threads: null,
    checks: null,
    changes: null,
    workItems: null,
    loading: false,
    error: null,
  };
}

/** The latest push of the pull request. */
export function latestIteration(e: Pick<PrEntry, "iterations"> | null | undefined): AdoIteration | null {
  return e?.iterations?.at(-1) ?? null;
}

/** The commit of the latest push: the new side of the threads' lines. */
export function sourceCommitOf(e: Pick<PrEntry, "iterations" | "details"> | null | undefined): string | null {
  return latestIteration(e)?.sourceCommit ?? e?.details?.sourceCommit ?? null;
}

/** The commit the latest push is compared with: the old side of its lines. */
export function baseCommitOf(e: Pick<PrEntry, "iterations" | "details"> | null | undefined): string | null {
  const it = latestIteration(e);
  return it?.commonCommit ?? it?.targetCommit ?? e?.details?.targetCommit ?? null;
}

const inFlight = new Map<number, Promise<PrEntry | null>>();

/**
 * Loads pull request `id` (again with `force`); resolves with its entry, or null when the
 * project has no Azure DevOps repository.
 */
export function loadPullRequest(id: number, force = false): Promise<PrEntry | null> {
  const have = usePullRequests.getState().prs[id];
  if (have && !force && (have.details || have.loading)) return inFlight.get(id) ?? Promise.resolve(have);
  const running = inFlight.get(id);
  if (running && !force) return running;
  const root = have?.root ?? connectedRoot();
  if (!root) return Promise.resolve(null);
  const p = (async () => {
    patch(id, { root, loading: true, error: null });
    try {
      const iterations = await call(commands.adoPrIterations(root, id));
      const latest = iterations.at(-1)?.id ?? null;
      const [details, threads, checks, changes, workItems] = await Promise.all([
        call(commands.adoPrGet(root, id)),
        call(commands.adoPrThreads(root, id, latest)),
        call(commands.adoPrChecks(root, id)).catch(() => null),
        latest === null ? null : call(commands.adoPrChanges(root, id, latest)).catch(() => null),
        call(commands.adoPrWorkItems(root, id)).catch(() => null),
      ]);
      patch(id, { root, details, iterations, threads, checks, changes, workItems, loading: false, error: null });
    } catch (e) {
      patch(id, { root, loading: false, error: message(e) });
    } finally {
      inFlight.delete(id);
    }
    return usePullRequests.getState().prs[id] ?? null;
  })();
  inFlight.set(id, p);
  return p;
}

/** Reloads the threads of a loaded pull request (after a reply or a status change). */
export async function reloadPrThreads(id: number): Promise<void> {
  const e = usePullRequests.getState().prs[id];
  if (!e) return;
  const threads = await call(commands.adoPrThreads(e.root, id, latestIteration(e)?.id ?? null));
  patch(id, { threads });
}

/** The thread `threadId` of pull request `prId`, from whichever view has it loaded. */
export function findThread(prId: number, threadId: number): AdoThread | undefined {
  const fromPr = usePullRequests.getState().prs[prId]?.threads?.find((t) => t.id === threadId);
  if (fromPr) return fromPr;
  const b = useBranchPr.getState();
  return b.pr?.pr.id === prId ? b.threads?.find((t) => t.id === threadId) : undefined;
}

/** {@link findThread} as a hook. */
export function useThread(prId: number | null, threadId: number | null): AdoThread | undefined {
  const fromPr = usePullRequests((s) =>
    prId == null || threadId == null ? undefined : s.prs[prId]?.threads?.find((t) => t.id === threadId),
  );
  const fromBranch = useBranchPr((s) =>
    prId == null || threadId == null || s.pr?.pr.id !== prId ? undefined : s.threads?.find((t) => t.id === threadId),
  );
  return fromPr ?? fromBranch;
}

/** The repository of pull request `id`: where it was loaded from, else the connected one. */
export function rootOfPr(id: number): string {
  const root =
    usePullRequests.getState().prs[id]?.root ??
    (useBranchPr.getState().pr?.pr.id === id ? useBranchPr.getState().root : null) ??
    connectedRoot();
  if (!root) throw new Error("The project has no Azure DevOps repository");
  return root;
}

async function afterWrite(id: number) {
  const reloads: Promise<void>[] = [];
  if (useBranchPr.getState().pr?.pr.id === id) reloads.push(reloadThreads());
  if (usePullRequests.getState().prs[id]) reloads.push(reloadPrThreads(id));
  await Promise.all(reloads.map((r) => r.catch(() => undefined)));
}

/** Posts `text` in thread `thread` of pull request `id`; with `resolve`, marks the thread fixed too. */
export async function replyToThread(id: number, thread: number, text: string, resolve: boolean): Promise<void> {
  const root = rootOfPr(id);
  await call(commands.adoThreadReply(root, id, thread, text));
  if (resolve) await call(commands.adoThreadSetStatus(root, id, thread, "fixed"));
  await afterWrite(id);
}

/** Sets the status of thread `thread` (Resolve, Reopen, the status menu). */
export async function setThreadStatus(id: number, thread: number, status: AdoThreadStatus): Promise<void> {
  await call(commands.adoThreadSetStatus(rootOfPr(id), id, thread, status));
  await afterWrite(id);
}

/** Starts a thread on the whole pull request (a general comment). */
export async function postComment(id: number, text: string): Promise<void> {
  await call(commands.adoThreadCreate(rootOfPr(id), id, { content: text, path: null, line: null, endLine: null }));
  await afterWrite(id);
}

/** Casts the user's vote (10, 5, 0, -5, -10) on pull request `id`, then reads it again for the reviewers. */
export async function votePullRequest(id: number, vote: number): Promise<void> {
  await call(commands.adoPrVote(rootOfPr(id), id, vote));
  const e = usePullRequests.getState().prs[id];
  if (e) {
    const details = await call(commands.adoPrGet(e.root, id)).catch(() => null);
    if (details) patch(id, { details });
  }
}

/** A pull request's file at one of its commits; null when the file isn't there. Cached by commit. */
const texts = new Map<string, Promise<string | null>>();

export function prFileText(id: number, path: string, commit: string): Promise<string | null> {
  const key = `${commit}:${path}`;
  let p = texts.get(key);
  if (!p) {
    p = (async () => {
      const text = await call(commands.adoPrFile(rootOfPr(id), id, path, commit));
      return text == null ? null : text.replace(/\r\n?/g, "\n");
    })();
    p.catch(() => texts.delete(key));
    texts.set(key, p);
    if (texts.size > 64) texts.delete(texts.keys().next().value!);
  }
  return p;
}

export function resetPullRequests() {
  inFlight.clear();
  texts.clear();
  usePullRequests.setState({ prs: {} });
}
