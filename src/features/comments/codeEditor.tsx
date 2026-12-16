/**
 * Comments in code editors and the editable side of diffs: threads under their last line (the
 * code review inlays), the comment icon and "+" in a gutter column, and the comment box there.
 * The column is installed only in editors of files with threads or an open box, so an editor
 * without comments looks as before; a comment starts from the editor's context menu (Comment…)
 * and then from the column. Lines follow edits (`locateLines`); a thread whose line is gone
 * says so and moves only on Move to new text.
 */
import { Compartment, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { EditorDocContext } from "@/editor/api";
import { defineLineInlays, type LineInlay } from "@/workbench/review/lineInlays";
import {
  EMPTY_REVIEW_GUTTER,
  reviewGutter,
  setReviewGutterState,
  type ReviewGutterState,
} from "@/workbench/review/reviewGutter";
import { lineTarget, locateLines } from "./anchor";
import { sendToClaude } from "./claude";
import { CommentBox } from "./CommentBox";
import { type CommentThread, goesToClaude, isOpen, newId } from "./model";
import { closeComposer, dispatch, openComposer, setActive, updateComposer, useComments } from "./store";
import { ThreadCard } from "./ThreadCard";
import styles from "./Comments.module.css";

/** The composer view id of code editors and diffs (one box at a time across them). */
export const CODE_VIEW = "editor";

/** What a new comment box starts with (as in rendered documents). */
const CLAUDE_PREFIX = "@Claude ";

const compartment = new Compartment();
// Comment threads under their lines; a review in the same editor keeps its own.
const commentInlays = defineLineInlays();

function linesOf(view: EditorView): string[] {
  return view.state.doc.toString().split("\n");
}

/** Opens the comment box under lines `start`–`end` (0-based) of `path`'s editor. */
export function openCodeComposer(view: EditorView, path: string, start: number, end: number) {
  openComposer(
    {
      path,
      target: lineTarget(linesOf(view), start, end),
      section: [],
      text: CLAUDE_PREFIX,
      view: CODE_VIEW,
      returnFocus: view.contentDOM,
    },
    true,
  );
}

class CodeComments {
  private installed = false;
  private hidden = new Set<string>();
  private frame = 0;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly view: EditorView,
    private readonly path: string,
  ) {
    this.unsubscribe = useComments.subscribe((s, prev) => {
      if (s.threads !== prev.threads || s.composers !== prev.composers || s.active !== prev.active) this.schedule();
    });
    this.schedule();
  }

  update(u: ViewUpdate) {
    if (u.docChanged) this.schedule();
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.unsubscribe();
  }

  /** Dispatching isn't allowed during an update: sync on the next frame. */
  private schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.sync();
    });
  }

  private sync() {
    const { threads: all, composers } = useComments.getState();
    const threads = all.filter((t) => t.path === this.path && t.target.kind === "line");
    const composer = composers.find((c) => c.view === CODE_VIEW && c.path === this.path && c.target.kind === "line");
    const wanted = threads.length > 0 || !!composer;
    if (!wanted && !this.installed) return;
    const effects = [];
    if (wanted !== this.installed) {
      this.installed = wanted;
      effects.push(compartment.reconfigure(wanted ? this.extensions() : []));
    }
    if (wanted) {
      const lines = linesOf(this.view);
      const inlays: LineInlay[] = [];
      const withComments = new Set<number>();
      const withInlays = new Set<number>();
      for (const t of threads) {
        if (t.target.kind !== "line") continue;
        const at = locateLines(lines, t.target);
        const line = at.status === "found" ? at.end : Math.min(t.target.end, lines.length - 1);
        // Resolved threads leave the code; the Comments tool window still lists them.
        if (!isOpen(t)) continue;
        withComments.add(line);
        if (this.hidden.has(t.id)) continue;
        withInlays.add(line);
        inlays.push({ key: t.id, line, content: this.threadContent(t, at) });
      }
      const newLines = new Set<number>();
      if (composer && composer.target.kind === "line") {
        const line = Math.min(composer.target.end, lines.length - 1);
        newLines.add(line);
        withInlays.add(line);
        inlays.push({
          key: composer.id,
          line,
          content: (
            <div className={styles.inlay}>
              <div className={styles.card}>
                <CommentBox
                  key={composer.id}
                  initialText={composer.text}
                  autoFocus={composer.focus > 0}
                  focusRequest={composer.focus}
                  returnFocus={composer.returnFocus}
                  onTextChange={(text) => updateComposer(composer.id, { text })}
                  onSubmit={(text) => this.submit(text)}
                  onCancel={() => closeComposer(composer.id)}
                />
              </div>
            </div>
          ),
        });
      }
      const gutter: ReviewGutterState = {
        ...EMPTY_REVIEW_GUTTER,
        linesWithComments: withComments,
        linesWithNewComments: newLines,
        linesWithInlays: withInlays,
        commentable: [{ start: 0, end: lines.length }],
      };
      effects.push(commentInlays.set(inlays), setReviewGutterState.of(gutter));
    }
    if (effects.length) this.view.dispatch({ effects });
  }

  private threadContent(t: CommentThread, at: ReturnType<typeof locateLines>) {
    const moved =
      at.status === "gone"
        ? {
            nearest: at.nearest?.text.trim() || null,
            move: at.nearest
              ? () => {
                  const target = lineTarget(linesOf(this.view), at.nearest!.start, at.nearest!.end);
                  dispatch({ type: "retarget", id: t.id, target, section: t.section, at: Date.now() });
                }
              : undefined,
          }
        : null;
    return (
      <div className={styles.inlay}>
        <ThreadCard
          thread={t}
          moved={moved}
          onCollapse={() => {
            this.hidden.add(t.id);
            this.schedule();
          }}
        />
      </div>
    );
  }

  private async submit(text: string) {
    const c = useComments.getState().composers.find((x) => x.view === CODE_VIEW && x.path === this.path);
    if (!c) return;
    const now = Date.now();
    const thread: CommentThread = {
      id: newId("t"),
      path: this.path,
      target: c.target,
      section: c.section,
      messages: [{ id: newId("m"), author: "user", text, at: now }],
      status: "draft",
      createdAt: now,
      updatedAt: now,
    };
    closeComposer(c.id);
    dispatch({ type: "add", thread });
    setActive(thread.id);
    if (goesToClaude(text)) await sendToClaude([thread.id]);
  }

  private extensions(): Extension {
    return [
      commentInlays.extension,
      reviewGutter({
        requestNewComment: (range) => openCodeComposer(this.view, this.path, range.start, range.end),
        cancelNewComment: () => {
          const c = useComments.getState().composers.find((x) => x.view === CODE_VIEW && x.path === this.path);
          if (c) closeComposer(c.id);
        },
        toggleComments: (line) => {
          const lines = linesOf(this.view);
          const here = useComments
            .getState()
            .threads.filter((t) => t.path === this.path && t.target.kind === "line")
            .filter((t) => {
              const at = locateLines(lines, t.target as Extract<CommentThread["target"], { kind: "line" }>);
              return (at.status === "found" ? at.end : t.target.kind === "line" && t.target.end) === line;
            });
          const show = here.some((t) => this.hidden.has(t.id));
          for (const t of here) {
            if (show) this.hidden.delete(t.id);
            else this.hidden.add(t.id);
          }
          this.schedule();
        },
      }),
    ];
  }
}

/** The editor contribution's extensions for one editor. */
export function codeCommentsExtensions(ctx: EditorDocContext): Extension {
  // Library sources and other virtual documents have no file to keep comments on.
  if (ctx.virtual || (ctx.readOnly && ctx.doc !== -1)) return [];
  return [compartment.of([]), ViewPlugin.define((view) => new CodeComments(view, ctx.path))];
}
