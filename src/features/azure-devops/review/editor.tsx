/**
 * Azure DevOps threads in the regular editor: for a file of the current branch's pull request,
 * each thread a person wrote shows under its line with its comments and a "Suggested reply"
 * (`ThreadInlay`). The threads are on lines of the pull request's latest push; they are carried
 * to the document through the diff of the pushed text and the document, again as it changes.
 * A thread on deleted lines goes where those lines were, when the base text can be read.
 * The inlays have their own owner (`defineLineInlays`), so comments and other reviews in the same
 * editor keep theirs.
 *
 * A pull request's file opened at its latest push (`ado-pr:` documents, read-only) shows that pull
 * request's threads on its lines as they are, whatever branch is checked out.
 */
import { Compartment, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { EditorDocContext } from "@/editor/api";
import { defineLineInlays, type LineInlay } from "@/workbench/review/lineInlays";
import { call, commands, type LineHunk } from "@/platform/ipc";
import { baseCommit, pushedCommit, useBranchPr } from "../data/branchPr";
import { loadPullRequest, usePullRequests } from "../data/pullRequest";
import { prFileOf, type PrFileTarget } from "../pr/model";
import { baseHunksFor, placeThreads, relativeTo } from "./anchors";
import { ThreadInlay } from "./ThreadInlay";

/** The threads under their lines; one owner for every editor (each view keeps its own state). */
export const adoThreadInlays = defineLineInlays();

const compartment = new Compartment();
const editors = new Map<EditorView, { reveal(threadId: number): boolean }>();

class ThreadsEditor {
  private installed = false;
  /** The pushed text of the file, by commit. */
  private head: { commit: string; text: string | null } | null = null;
  private hunks: LineHunk[] | null = null;
  /** The pull request's base text of the file → the pushed text, for threads on deleted lines. */
  private baseHunks: LineHunk[] | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private seq = 0;
  private scheduled = false;
  private destroyed = false;
  private readonly unsubscribe: () => void;

  constructor(
    readonly view: EditorView,
    readonly path: string,
  ) {
    editors.set(view, this);
    this.unsubscribe = useBranchPr.subscribe((s, prev) => {
      if (s.threads !== prev.threads || s.pr !== prev.pr || s.root !== prev.root || s.iterations !== prev.iterations)
        this.schedule();
    });
    this.schedule();
  }

  update(u: ViewUpdate) {
    if (!u.docChanged || !this.head?.text) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.diff(), 200);
  }

  destroy() {
    this.destroyed = true;
    clearTimeout(this.timer);
    editors.delete(this.view);
    this.unsubscribe();
  }

  private schedule() {
    if (this.scheduled || this.destroyed) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      if (!this.destroyed) void this.sync();
    });
  }

  private rel(): string | null {
    return relativeTo(useBranchPr.getState().root, this.path);
  }

  private async sync() {
    const s = useBranchPr.getState();
    const rel = this.rel();
    const commit = pushedCommit(s);
    const hasThreads = !!rel && !!s.threads?.some((t) => !t.system && t.anchor?.path === rel);
    if (!s.pr || !commit || !hasThreads) {
      this.show([]);
      return;
    }
    if (this.head?.commit !== commit) {
      this.head = { commit, text: null };
      this.hunks = null;
      this.baseHunks = null;
      let pushed = "";
      try {
        const text = await call(commands.vcsFileAt(this.path, commit));
        if (this.destroyed || this.head?.commit !== commit) return;
        pushed = (text ?? "").replace(/\r\n?/g, "\n");
      } catch {
        // Not fetched yet: the lines of the document stand in for the pushed ones.
      }
      const baseHunks = pushed ? await baseHunksFor(s.threads, rel ?? "", this.path, baseCommit(s), pushed) : null;
      if (this.destroyed || this.head?.commit !== commit) return;
      this.head = { commit, text: pushed };
      this.baseHunks = baseHunks;
    }
    if (this.hunks === null) await this.diff();
    else this.render();
  }

  /** The document's changes against the pushed text. */
  private async diff() {
    const head = this.head?.text;
    if (head == null) return;
    const seq = ++this.seq;
    const doc = this.view.state.doc.toString();
    let hunks: LineHunk[] = [];
    if (head && head !== doc) {
      try {
        hunks = await commands.vcsDiffHunks(head, doc);
      } catch {
        hunks = [];
      }
    }
    if (seq !== this.seq || this.destroyed) return;
    this.hunks = hunks;
    this.render();
  }

  private render() {
    const s = useBranchPr.getState();
    const rel = this.rel();
    const prId = s.pr?.pr.id;
    if (!rel || prId == null) return this.show([]);
    const placed = placeThreads(s.threads ?? [], rel, this.hunks ?? [], this.view.state.doc.lines, this.baseHunks);
    this.show(
      placed.map(({ thread, line }) => ({
        key: `ado:${thread.id}`,
        line,
        content: <ThreadInlay prId={prId} threadId={thread.id} />,
      })),
    );
  }

  private show(inlays: LineInlay[]) {
    if (!inlays.length && !this.installed) return;
    const effects = [];
    if (!this.installed) {
      this.installed = true;
      effects.push(compartment.reconfigure(adoThreadInlays.extension));
    }
    effects.push(adoThreadInlays.set(inlays));
    this.view.dispatch({ effects });
  }

  /** Scrolls to the thread's line and puts the caret in its reply box. */
  reveal(threadId: number): boolean {
    return revealIn(this.view, threadId);
  }
}

/** Scrolls to a thread drawn in `view` and puts the caret in its reply box. */
function revealIn(view: EditorView, threadId: number): boolean {
  const dom = view.dom.querySelector<HTMLElement>(`[data-ado-thread="${threadId}"]`);
  if (!dom) return false;
  dom.scrollIntoView({ block: "center" });
  dom.querySelector("textarea")?.focus({ preventScroll: true });
  return true;
}

/** The threads of a pull request's file at its latest push: on their lines as they are. */
class PrRevisionThreads {
  private installed = false;
  private readonly unsubscribe: () => void;

  constructor(
    readonly view: EditorView,
    readonly target: PrFileTarget,
  ) {
    editors.set(view, this);
    this.unsubscribe = usePullRequests.subscribe((s, prev) => {
      if (s.prs[target.pr]?.threads !== prev.prs[target.pr]?.threads) queueMicrotask(() => this.render());
    });
    void loadPullRequest(target.pr);
    queueMicrotask(() => this.render());
  }

  update() {}

  destroy() {
    editors.delete(this.view);
    this.unsubscribe();
  }

  reveal(threadId: number): boolean {
    return revealIn(this.view, threadId);
  }

  private render() {
    if (!editors.has(this.view)) return;
    const { pr, path } = this.target;
    const threads = usePullRequests.getState().prs[pr]?.threads ?? [];
    const placed = placeThreads(threads, path, [], this.view.state.doc.lines);
    if (!placed.length && !this.installed) return;
    const effects = [];
    if (!this.installed) {
      this.installed = true;
      effects.push(compartment.reconfigure(adoThreadInlays.extension));
    }
    effects.push(
      adoThreadInlays.set(
        placed.map(({ thread, line }) => ({
          key: `ado:${thread.id}`,
          line,
          content: <ThreadInlay prId={pr} threadId={thread.id} />,
        })),
      ),
    );
    this.view.dispatch({ effects });
  }
}

/** Focuses thread `threadId` in an editor that shows it; false when none does yet. */
export function revealThread(threadId: number): boolean {
  for (const e of editors.values()) if (e.reveal(threadId)) return true;
  return false;
}

/** The editor contribution: every file editor shows the threads of its file. */
export function adoThreadsEditorExtension(ctx: EditorDocContext): Extension {
  const target = prFileOf(ctx.path);
  if (target) return [compartment.of([]), ViewPlugin.define((view) => new PrRevisionThreads(view, target))];
  if (ctx.virtual || ctx.doc < 0) return [];
  return [compartment.of([]), ViewPlugin.define((view) => new ThreadsEditor(view, ctx.path))];
}
