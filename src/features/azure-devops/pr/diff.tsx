/**
 * Threads in the diff of a pull request's file (opened from the pull request tab): both sides are
 * the texts of the latest push and its base, so each thread goes under its own line as Azure
 * DevOps has it: new-side threads on the right, threads on deleted lines on the left.
 */
import type { Extension } from "@codemirror/state";
import type { DiffData } from "@/features/vcs/diffInput";
import type { DiffViewerContribution, DiffViewerHost, DiffViewerProvider } from "@/features/vcs/diffViewerProviders";
import type { LineInlay } from "@/workbench/review/lineInlays";
import type { AdoThread } from "@/platform/ipc";
import { loadPullRequest, usePullRequests } from "../data/pullRequest";
import { adoThreadInlays } from "../review/editor";
import { ThreadInlay } from "../review/ThreadInlay";
import { PR_DIFF_CONTEXT, positiveInt } from "./model";

/** Where a thread goes in the pull request's diff: the side and 0-based line of that side. */
export function threadSide(t: AdoThread): { side: "left" | "right"; line: number } | null {
  const a = t.anchor;
  if (a?.right) return { side: "right", line: a.right.endLine };
  if (a?.left) return { side: "left", line: a.left.endLine };
  return null;
}

class PrThreadsDiff implements DiffViewerContribution {
  private host: DiffViewerHost | null = null;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly id: number,
    private readonly path: string,
  ) {
    this.unsubscribe = usePullRequests.subscribe((s, prev) => {
      if (s.prs[id]?.threads !== prev.prs[id]?.threads) this.push();
    });
    void loadPullRequest(id);
  }

  extensions(): Extension {
    return adoThreadInlays.extension;
  }

  attach(host: DiffViewerHost) {
    this.host = host;
    this.push();
    return () => {
      if (this.host === host) this.host = null;
    };
  }

  dispose() {
    this.unsubscribe();
    this.host = null;
  }

  private push() {
    const host = this.host;
    if (!host) return;
    const threads = usePullRequests.getState().prs[this.id]?.threads ?? [];
    const panes = host.panes();
    const byPane = panes.map((): LineInlay[] => []);
    for (const t of threads) {
      if (t.system || t.anchor?.path !== this.path) continue;
      const at = threadSide(t);
      if (!at) continue;
      const max = host.doc(at.side).lines - 1;
      const found = host.locate(at.side, Math.max(0, Math.min(at.line, max)));
      const pane = found ? panes.findIndex((p) => p.view === found.pane.view) : -1;
      if (!found || pane < 0) continue;
      byPane[pane]!.push({
        key: `ado:${t.id}`,
        line: found.line,
        content: <ThreadInlay prId={this.id} threadId={t.id} />,
      });
    }
    panes.forEach((pane, i) => pane.view.dispatch({ effects: adoThreadInlays.set(byPane[i]!) }));
  }
}

/** The diffs the pull request tab opens (`context.kind` {@link PR_DIFF_CONTEXT}). */
export const adoPrDiffProvider: DiffViewerProvider = {
  id: "azureDevOps.pullRequestThreads",
  create: (data: DiffData) => {
    const c = data.context;
    if (c?.kind !== PR_DIFF_CONTEXT || typeof c.path !== "string") return null;
    const id = positiveInt(c.id);
    return id ? new PrThreadsDiff(id, c.path) : null;
  },
};
