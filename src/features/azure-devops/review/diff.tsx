/**
 * Azure DevOps threads in diffs whose new side is the working file (the local changes, Changes
 * to push, a comparison with a branch): the same inlays as the editor, under the new side's
 * lines, through the vcs diff viewer provider point.
 */
import type { Extension } from "@codemirror/state";
import type { DiffData } from "@/features/vcs/diffInput";
import type {
  DiffPaneInfo,
  DiffViewerContribution,
  DiffViewerHost,
  DiffViewerProvider,
} from "@/features/vcs/diffViewerProviders";
import type { LineInlay } from "@/workbench/review/lineInlays";
import { call, commands, type LineHunk } from "@/platform/ipc";
import { baseCommit, pushedCommit, useBranchPr } from "../data/branchPr";
import { baseHunksFor, placeThreads, relativeTo } from "./anchors";
import { adoThreadInlays } from "./editor";
import { ThreadInlay } from "./ThreadInlay";

class ThreadsDiff implements DiffViewerContribution {
  private host: DiffViewerHost | null = null;
  private head: { commit: string; text: string; baseHunks: LineHunk[] | null } | null = null;
  private seq = 0;
  private readonly unsubscribe: () => void;

  constructor(private readonly data: DiffData) {
    this.unsubscribe = useBranchPr.subscribe((s, prev) => {
      if (s.threads !== prev.threads || s.pr !== prev.pr || s.iterations !== prev.iterations) void this.push();
    });
  }

  extensions(pane: DiffPaneInfo): Extension {
    return pane.unified || pane.side === "right" ? adoThreadInlays.extension : [];
  }

  attach(host: DiffViewerHost) {
    this.host = host;
    void this.push();
    return () => {
      if (this.host === host) this.host = null;
    };
  }

  dispose() {
    this.unsubscribe();
    this.host = null;
  }

  private async push() {
    const host = this.host;
    if (!host) return;
    const s = useBranchPr.getState();
    const rel = relativeTo(s.root, this.data.path);
    const commit = pushedCommit(s);
    const prId = s.pr?.pr.id;
    const seq = ++this.seq;
    let inlays: Array<{ pane: number; inlay: LineInlay }> = [];
    if (rel && commit && prId != null && s.threads?.some((t) => !t.system && t.anchor?.path === rel)) {
      if (this.head?.commit !== commit) {
        const text = await call(commands.vcsFileAt(this.data.path, commit)).catch(() => null);
        const pushed = (text ?? "").replace(/\r\n?/g, "\n");
        const baseHunks = pushed ? await baseHunksFor(s.threads, rel, this.data.path, baseCommit(s), pushed) : null;
        this.head = { commit, text: pushed, baseHunks };
      }
      const doc = host.doc("right");
      const now = doc.toString();
      let hunks: LineHunk[] = [];
      if (this.head.text && this.head.text !== now)
        hunks = await commands.vcsDiffHunks(this.head.text, now).catch(() => []);
      if (seq !== this.seq || this.host !== host) return;
      const panes = host.panes();
      inlays = placeThreads(s.threads ?? [], rel, hunks, doc.lines, this.head.baseHunks).flatMap(({ thread, line }) => {
        const at = host.locate("right", line);
        const pane = at ? panes.findIndex((p) => p.view === at.pane.view) : -1;
        return at && pane >= 0
          ? [
              {
                pane,
                inlay: {
                  key: `ado:${thread.id}`,
                  line: at.line,
                  content: <ThreadInlay prId={prId} threadId={thread.id} />,
                },
              },
            ]
          : [];
      });
    }
    if (seq !== this.seq || this.host !== host) return;
    host.panes().forEach((pane, i) => {
      if (pane.side !== "right" && host.mode !== "unified") return;
      pane.view.dispatch({ effects: adoThreadInlays.set(inlays.filter((x) => x.pane === i).map((x) => x.inlay)) });
    });
  }
}

/** Diffs of a working file in the current branch's pull request. */
export const adoThreadsDiffProvider: DiffViewerProvider = {
  id: "azureDevOps.threads",
  create: (data) => (data.right.type === "worktree" && !data.middle ? new ThreadsDiff(data) : null),
};
