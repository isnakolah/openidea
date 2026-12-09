/**
 * Opening what belongs to a pull request: its tab (on a thread), a file at a line with its
 * threads, and a changed file's diff. Neither needs the pull request's branch checked out: when
 * the window's checkout is on another branch (decided at the click, since a checkout can switch in
 * place), files open read-only at the pull request's latest push.
 */
import { create } from "zustand";
import type { DiffData } from "@/features/vcs/diffInput";
import { useVcs } from "@/features/vcs/store";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { editorService, notifications, setFileDecorations, type FileDecoration } from "@/workbench/contributions";
import { headOf } from "../data/branchPr";
import { connectedRoot } from "../data/connection";
import {
  baseCommitOf,
  loadPullRequest,
  prFileText,
  rootOfPr,
  sourceCommitOf,
  usePullRequests,
} from "../data/pullRequest";
import { revealThread } from "../review/editor";
import { PR_DIFF_CONTEXT, branchName, fileName, prFileTitle, prFileUri, prInput, type PrTabId } from "./model";

/** A request to the pull request tab to show a tab or focus a thread, consumed by the tab. */
export interface PrFocusRequest {
  id: number;
  tab?: PrTabId;
  thread?: number | null;
  seq: number;
}

export const usePrFocus = create<{ request: PrFocusRequest | null }>(() => ({ request: null }));

let seq = 0;

/** Opens pull request `id`'s tab; on thread `thread` (its Threads tab) when given. */
export async function openPrTab(id: number, opts: { thread?: number | null; tab?: PrTabId } = {}): Promise<void> {
  if (opts.thread != null || opts.tab) usePrFocus.setState({ request: { id, ...opts, seq: ++seq } });
  void loadPullRequest(id);
  await editorService().openInput(prInput(id), { focus: true });
}

const titles = new Map<string, FileDecoration>();

/** Names the tab of a pull request file `ScopeExtensions.cs @ PR 8768`. */
function nameTab(uri: string, title: string) {
  if (titles.get(uri)?.tabTitle === title) return;
  titles.set(uri, { tabTitle: title, tooltip: title });
  setFileDecorations("azureDevOps.prFiles", new Map(titles));
}

export function clearPrFileTitles() {
  titles.clear();
  setFileDecorations("azureDevOps.prFiles", new Map());
}

/** Polls until an editor has drawn thread `threadId`, then focuses its reply box. */
async function revealWhenShown(threadId: number) {
  for (let i = 0; i < 30; i++) {
    if (revealThread(threadId)) return;
    // oxlint-disable-next-line no-await-in-loop -- polls until the editor has drawn the thread
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Whether the window's checkout of the pull request's repository is on its source branch now. */
export function onPrBranch(id: number): boolean {
  const e = usePullRequests.getState().prs[id];
  const root = connectedRoot();
  const source = e?.details ? branchName(e.details.pr.sourceBranch) : null;
  return !!root && !!source && headOf(useVcs.getState(), root) === source;
}

/**
 * Opens `path` (repository-relative) of pull request `id` at 0-based `line`, and focuses thread
 * `threadId` there: the working file when the checkout is on the pull request's branch, else the
 * file as of the pull request's latest push (read-only), with the threads under their lines.
 */
export async function openPrLocation(
  id: number,
  path: string,
  line: number | null,
  threadId: number | null = null,
  { focus = true }: { focus?: boolean } = {},
): Promise<void> {
  const e = await loadPullRequest(id);
  const selection = line == null ? undefined : { line: Math.max(0, line), col: 0 };
  const root = connectedRoot();
  if (root && onPrBranch(id)) {
    await editorService().openFile(`${root}/${path}`, { selection, focus });
  } else {
    const commit = sourceCommitOf(e);
    if (!e || !commit) {
      notifications().notify({
        level: "error",
        title: tx`Couldn't open ${fileName(path)}`,
        body: e?.error ?? tx("The pull request has no pushes yet"),
      });
      return;
    }
    const uri = prFileUri({ repo: e.root, pr: id, commit, path });
    nameTab(uri, prFileTitle({ pr: id, path }));
    await editorService().openFile(uri, { selection, focus });
  }
  // Revealing puts the caret in the reply box: only when the editor may take the focus.
  if (threadId != null && focus) await revealWhenShown(threadId);
}

/**
 * Opens the diff of `path` in pull request `id`: its base text against the latest push, read
 * from the repository or Azure DevOps, with the threads under the lines of both sides.
 */
export async function openPrFileDiff(
  id: number,
  path: string,
  at?: { line: number; side: "left" | "right" },
): Promise<void> {
  const e = await loadPullRequest(id);
  const source = sourceCommitOf(e);
  const base = baseCommitOf(e);
  if (!e || !source) {
    notifications().notify({ level: "error", title: tx`Couldn't open ${fileName(path)}`, body: e?.error ?? "" });
    return;
  }
  const change = e.changes?.find((c) => c.path === path);
  const added = change?.kind === "added";
  const deleted = change?.kind === "deleted";
  try {
    const [left, right] = await Promise.all([
      added || !base ? null : prFileText(id, change?.originalPath ?? path, base),
      deleted ? null : prFileText(id, path, source),
    ]);
    const target = e.details ? branchName(e.details.pr.targetBranch) : tx("Base");
    const data: DiffData = {
      path: `${rootOfPr(id)}/${path}`,
      left: { type: "text", text: left ?? "", label: target, labelDetail: base?.slice(0, 8), absent: left == null },
      right: {
        type: "text",
        text: right ?? "",
        label: tx`PR ${id}`,
        labelDetail: source.slice(0, 8),
        absent: right == null,
      },
      title: prFileTitle({ pr: id, path }),
      context: { kind: PR_DIFF_CONTEXT, id, path },
      ...(at ? { line: at.line, lineSide: at.side } : {}),
    };
    await executeAction("vcs.openDiff", data);
  } catch (err) {
    notifications().notify({
      level: "error",
      title: tx`Couldn't open ${fileName(path)}`,
      body: err instanceof Error ? err.message : String(err),
    });
  }
}
