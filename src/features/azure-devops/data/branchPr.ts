/**
 * The Azure DevOps pull request of the checked-out branch, with its threads, checks and pushes:
 * looked up again when the branch or the connection changes, reloaded after every write the user
 * makes from a button (reply, resolve, vote). The editor threads and the PR cards read it here.
 */
import { create } from "zustand";
import type { AdoIteration, AdoPrChange, AdoPrChecks, AdoPrDetails, AdoThread, AdoThreadStatus } from "@/platform/ipc";
import { call, commands, onIdeEvent } from "@/platform/ipc";
import { useVcs, type VcsState } from "@/features/vcs/store";
import { connectedRoot, refreshConnection, useAdoConnection } from "./connection";

export interface BranchPrState {
  /** The repository and branch the pull request was looked up for. */
  root: string | null;
  branch: string | null;
  pr: AdoPrDetails | null;
  threads: AdoThread[] | null;
  checks: AdoPrChecks | null;
  iterations: AdoIteration[] | null;
  changes: AdoPrChange[] | null;
  loading: boolean;
  error: string | null;
}

const EMPTY: BranchPrState = {
  root: null,
  branch: null,
  pr: null,
  threads: null,
  checks: null,
  iterations: null,
  changes: null,
  loading: false,
  error: null,
};

export const useBranchPr = create<BranchPrState>(() => EMPTY);

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The current branch of `root`, as the VCS store knows it. */
export function headOf(s: VcsState, root: string | null): string | null {
  if (!root) return null;
  return s.heads[root]?.head ?? (s.branchRoot === root ? (s.branch?.head ?? null) : null);
}

let seq = 0;

/** Looks up the branch's pull request and loads what the views need. */
export async function reloadBranchPr(): Promise<void> {
  const root = connectedRoot();
  const branch = headOf(useVcs.getState(), root);
  const ready = useAdoConnection.getState().availability?.kind === "ready";
  const n = ++seq;
  if (!root || !branch || !ready) {
    useBranchPr.setState({ ...EMPTY, root, branch });
    return;
  }
  const same = useBranchPr.getState().root === root && useBranchPr.getState().branch === branch;
  useBranchPr.setState(same ? { loading: true } : { ...EMPTY, root, branch, loading: true });
  try {
    const summary = await call(commands.adoPrForBranch(root, branch));
    if (n !== seq) return;
    if (!summary || summary.status !== "active") {
      useBranchPr.setState({ ...EMPTY, root, branch });
      return;
    }
    const iterations = await call(commands.adoPrIterations(root, summary.id));
    // Threads as of the latest push: their lines are that push's.
    const latest = iterations.at(-1)?.id ?? null;
    const [pr, threads, checks, changes] = await Promise.all([
      call(commands.adoPrGet(root, summary.id)),
      call(commands.adoPrThreads(root, summary.id, latest)),
      call(commands.adoPrChecks(root, summary.id)).catch(() => null),
      latest === null ? null : call(commands.adoPrChanges(root, summary.id, latest)).catch(() => null),
    ]);
    if (n !== seq) return;
    useBranchPr.setState({ root, branch, pr, threads, checks, iterations, changes, loading: false, error: null });
  } catch (e) {
    if (n === seq) useBranchPr.setState({ loading: false, error: message(e) });
  }
}

/** Reloads the threads alone (after a reply or a status change). */
export async function reloadThreads(): Promise<void> {
  const { root, pr, iterations } = useBranchPr.getState();
  if (!root || !pr) return;
  const threads = await call(commands.adoPrThreads(root, pr.pr.id, iterations?.at(-1)?.id ?? null));
  if (useBranchPr.getState().pr?.pr.id === pr.pr.id) useBranchPr.setState({ threads });
}

/** The pull request `id`'s repository: the current branch's, else the connected one. */
function rootFor(): string {
  const root = useBranchPr.getState().root ?? connectedRoot();
  if (!root) throw new Error("The project has no Azure DevOps repository");
  return root;
}

/** Posts `text` in thread `thread` of pull request `id`; with `resolve`, marks the thread fixed too. */
export async function replyToThread(id: number, thread: number, text: string, resolve: boolean): Promise<void> {
  const root = rootFor();
  await call(commands.adoThreadReply(root, id, thread, text));
  if (resolve) await call(commands.adoThreadSetStatus(root, id, thread, "fixed"));
  await reloadThreads().catch(() => undefined);
}

export async function setThreadStatus(id: number, thread: number, status: AdoThreadStatus): Promise<void> {
  await call(commands.adoThreadSetStatus(rootFor(), id, thread, status));
  await reloadThreads().catch(() => undefined);
}

/** The commit of the latest push, whose lines the threads are on. */
export function pushedCommit(s: BranchPrState): string | null {
  return s.iterations?.at(-1)?.sourceCommit ?? s.pr?.sourceCommit ?? null;
}

/** The open threads people wrote on files, in file and line order. */
export function openFileThreads(threads: readonly AdoThread[] | null): AdoThread[] {
  return (threads ?? [])
    .filter((t) => !t.system && t.anchor && (t.status === "active" || t.status === "pending"))
    .sort(
      (a, b) =>
        a.anchor!.path.localeCompare(b.anchor!.path) ||
        (a.anchor!.right?.line ?? a.anchor!.left?.line ?? 0) - (b.anchor!.right?.line ?? b.anchor!.left?.line ?? 0),
    );
}

/**
 * Follows the current branch: connects when the project has an Azure DevOps remote, and looks
 * the pull request up again when the branch, the connection or the refs change.
 */
export function trackBranchPr(): () => void {
  let key = "";
  const sync = () => {
    const root = connectedRoot();
    const next = `${root}\n${headOf(useVcs.getState(), root)}\n${useAdoConnection.getState().availability?.kind}`;
    if (next === key) return;
    key = next;
    void reloadBranchPr();
  };
  const unsubs = [
    useVcs.subscribe(sync),
    useAdoConnection.subscribe((s, prev) => {
      // Connect once the remotes are known: the editor's threads need the connection.
      if (s.detected && !prev.detected && s.remotes.length && !s.availability && !s.connecting)
        void refreshConnection();
      sync();
    }),
    // A push or a fetch may have created the pull request or moved it: look again, at most every 30 s.
    onIdeEvent("vcsChanged", () => {
      if (timer) return;
      const wait = Math.max(2000, last + 30_000 - Date.now());
      timer = setTimeout(() => {
        timer = undefined;
        last = Date.now();
        key = "";
        sync();
      }, wait);
    }),
  ];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = 0;
  sync();
  return () => {
    clearTimeout(timer);
    unsubs.forEach((u) => u());
    useBranchPr.setState(EMPTY);
  };
}
