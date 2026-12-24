/**
 * What a task adds to the diff viewer: the threads under their lines, coverage of the changed
 * lines, and asking the team about a line (gutter, context menu, action).
 */
import { getChunks } from "@codemirror/merge";
import { RangeSet, StateEffect, StateField, type EditorState, type Extension, type Range } from "@codemirror/state";
import { EditorView, GutterMarker, ViewPlugin, gutter, type ViewUpdate } from "@codemirror/view";
import type { DiffData } from "@/features/vcs/diffInput";
import type {
  DiffBodyInlay,
  DiffPaneInfo,
  DiffPaneSide,
  DiffViewerContribution,
  DiffViewerHost,
  DiffViewerProvider,
} from "@/features/vcs/diffViewerProviders";
import { tx } from "@/platform/i18n";
import type { FileCoverage, LineCoverage } from "@/platform/ipc";
import { iconMarkup, type MenuItem } from "@/ui";
import { useLineCoverage } from "@/workbench/contributions";
import { defineLineInlays, type LineInlay } from "@/workbench/review/lineInlays";
import { CommentThread } from "../shared/CommentThread";
import { Named } from "../shared/MessageText";
import { People } from "../shared/people";
import { useFactory } from "../store";
import { askTeamAboutLine } from "./askLine";
import { ChangesThreadCard } from "./ChangesThread";
import { changesThreads, isClosed, type ChangesThread } from "./changesThreads";
import { toggleResolved, useChangesView } from "./changesView";
import styles from "./changes.module.css";

export const CHANGES_CONTEXT = "factory.changes";

/** What a diff of the Changes view says about itself (`DiffData.context`): plain JSON. */
export type ChangesContext = {
  kind: typeof CHANGES_CONTEXT;
  task: number;
  letter: string;
  /** The shown file and every changed file, as the change names them. */
  path: string;
  files: string[];
  /** The checkout that holds this candidate: coverage measured there is of these lines. */
  checkout: string | null;
};

/**
 * Reads the comment itself, so that it follows what happens to it while it stands in the editor.
 * `left`: it was closed while it stood here.
 */
function Thread({ task, id, left }: { task: number; id: string; left: boolean }) {
  const detail = useFactory((s) => s.details.get(task));
  const comment = detail?.comments?.find((c) => c.id === id);
  if (!detail || !comment) return null;
  return (
    <div className={styles.thread} data-thread={id}>
      <People.Provider value={detail.people}>
        <Named.Provider value>
          <CommentThread
            detail={detail}
            comment={comment}
            draw={(view, under) => (
              <ChangesThreadCard view={view} undo={left}>
                {under}
              </ChangesThreadCard>
            )}
          />
        </Named.Provider>
      </People.Provider>
    </div>
  );
}

/** Tells the threads how much of the pane the gutters take: they stand beside them and stay in view. */
const gutterWidth = ViewPlugin.fromClass(
  class {
    private readonly measure = {
      key: this,
      read: (view: EditorView) =>
        [...view.scrollDOM.querySelectorAll<HTMLElement>(":scope > .cm-gutters")].reduce(
          (w, g) => w + g.offsetWidth,
          0,
        ),
      write: (width: number, view: EditorView) => view.dom.style.setProperty("--factory-gutters", `${width}px`),
    };
    constructor(view: EditorView) {
      view.requestMeasure(this.measure);
    }
    update(u: ViewUpdate) {
      if (u.geometryChanged) u.view.requestMeasure(this.measure);
    }
  },
);

// The changed lines

/** The first and last line, 0-based, of every block that the change added or rewrote. */
function changedBlocks(state: EditorState): (readonly [from: number, to: number])[] {
  const { doc } = state;
  const lineAt = (pos: number) => doc.lineAt(Math.min(pos, doc.length)).number - 1;
  return (getChunks(state)?.chunks ?? [])
    .filter((c) => c.fromB !== c.toB)
    .map((c) => [lineAt(c.fromB), lineAt(c.endB)] as const);
}

/** Farther than this from its line, a thread no longer reads as being about it: a new file is one block. */
const NEAR = 12;

/** Where a thread about `line` stands: after the block it is in, so that the block reads in one piece. */
function threadLine(state: EditorState, line: number): number {
  const end = changedBlocks(state).find(([from, to]) => from <= line && line <= to)?.[1] ?? line;
  return end - line > NEAR ? line : end;
}

// Coverage

class CoverageMarker extends GutterMarker {
  constructor(
    readonly color: string,
    readonly title: string,
  ) {
    super();
  }
  override eq(other: GutterMarker) {
    return other instanceof CoverageMarker && other.color === this.color && other.title === this.title;
  }
  override toDOM() {
    const bar = document.createElement("div");
    bar.className = "cm-factoryCoverageBar";
    bar.style.background = this.color;
    bar.title = this.title;
    return bar;
  }
}

function coverageMarker(line: LineCoverage): CoverageMarker {
  if (line.hits === 0) return new CoverageMarker("var(--coverage-uncovered)", tx("Not covered by a test"));
  return line.branchesCovered < line.branchesTotal
    ? new CoverageMarker("var(--coverage-partial)", tx("Covered by a test in part"))
    : new CoverageMarker("var(--coverage-covered)", tx("Covered by a test"));
}

/** Coverage of the changed lines alone. */
function coverageMarkers(file: FileCoverage | null, state: EditorState): RangeSet<GutterMarker> {
  if (!file) return RangeSet.empty;
  const { doc } = state;
  const changed = changedBlocks(state);
  const ranges: Range<GutterMarker>[] = [];
  for (const line of file.lines)
    if (line.line < doc.lines && changed.some(([from, to]) => from <= line.line && line.line <= to))
      ranges.push(coverageMarker(line).range(doc.line(line.line + 1).from));
  return RangeSet.of(ranges, true);
}

const setCoverage = StateEffect.define<RangeSet<GutterMarker>>();
const coverageField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update: (value, tr) => tr.effects.reduce((v, e) => (e.is(setCoverage) ? e.value : v), value.map(tr.changes)),
});

// Asking about a line

const ASK = new (class extends GutterMarker {
  override toDOM() {
    const mark = document.createElement("span");
    mark.className = "cm-factoryAsk";
    // Read when the pointer comes: the mark outlives a change of language.
    mark.addEventListener("mouseenter", () => (mark.title = tx("Ask the Team About This Line")));
    mark.innerHTML = iconMarkup("comment-add", 14) ?? "";
    return mark;
  }
})();

const gutterTheme = EditorView.baseTheme({
  ".cm-factoryCoverage": { width: "3px" },
  ".cm-factoryCoverageBar": { width: "3px", height: "100%" },
  ".cm-factoryAskGutter": { width: "18px", cursor: "pointer" },
  ".cm-factoryAskGutter .cm-gutterElement": { display: "flex", alignItems: "center", justifyContent: "center" },
  ".cm-factoryAsk": { display: "flex", color: "var(--fg-muted)", opacity: "0" },
  ".cm-factoryAskGutter .cm-gutterElement:hover .cm-factoryAsk": { opacity: "1" },
});

const askGutter = (ask: (line: number) => void): Extension =>
  gutter({
    class: "cm-factoryAskGutter",
    lineMarker: () => ASK,
    domEventHandlers: {
      mousedown(view, block, event) {
        if ((event as MouseEvent).button !== 0) return false;
        event.preventDefault();
        ask(view.state.doc.lineAt(block.from).number - 1);
        return true;
      },
    },
  });

/** The diff that is on the screen, for the actions without a line of their own. */
const shown: { diff: ChangesDiff | null } = { diff: null };

class ChangesDiff implements DiffViewerContribution {
  private host: DiffViewerHost | null = null;
  private readonly inlays = defineLineInlays();
  private readonly off: (() => void)[];
  /** Threads that stood open here, and those of them that were closed since: they leave a line to take it back. */
  private readonly open = new Set<string>();
  private readonly left = new Set<string>();
  /** The threads again, for a rendered document in place of the panes. */
  private inDocument: readonly DiffBodyInlay[] = [];
  private readonly listeners = new Set<() => void>();
  readonly bodyInlays = {
    get: () => this.inDocument,
    subscribe: (listener: () => void) => {
      this.listeners.add(listener);
      return () => void this.listeners.delete(listener);
    },
  };

  constructor(private readonly context: ChangesContext) {
    this.off = [
      useFactory.subscribe((s, prev) => {
        if (s.details.get(context.task) !== prev.details.get(context.task)) this.push();
      }),
      useChangesView.subscribe(() => this.push()),
      useLineCoverage.subscribe(() => this.push()),
    ];
  }

  extensions({ side }: DiffPaneInfo): Extension {
    return [
      gutterTheme,
      this.inlays.extension,
      gutterWidth,
      side === "right"
        ? [coverageField, gutter({ class: "cm-factoryCoverage", markers: (view) => view.state.field(coverageField) })]
        : [],
      askGutter((line) => this.ask(side, line)),
    ];
  }

  attach(host: DiffViewerHost) {
    this.host = host;
    shown.diff = this;
    this.push();
    return () => {
      if (this.host === host) this.host = null;
      if (shown.diff === this) shown.diff = null;
    };
  }

  contextMenuItems({ side, line }: { side: DiffPaneSide; line: number }) {
    if (line < 0) return [];
    return [{ label: "Ask the Team About This Line", icon: "comment-add", run: () => this.ask(side, line) }];
  }

  settingsItems(): MenuItem[] {
    const { comments, resolved } = useChangesView.getState();
    return [{ id: "resolved", label: "Show Resolved Comments", checked: comments && resolved, run: toggleResolved }];
  }

  dispose() {
    this.off.forEach((f) => f());
    this.host = null;
  }

  askAtCaret() {
    const pane = this.host?.focusedPane();
    if (pane) this.ask(pane.side, pane.view.state.doc.lineAt(pane.view.state.selection.main.head).number - 1);
  }

  private ask(side: DiffPaneSide, line: number) {
    const { task, path } = this.context;
    askTeamAboutLine({ task, path, line: line + 1, before: side === "left" });
  }

  private threads(): ChangesThread[] {
    const { task, letter, files, path } = this.context;
    const detail = useFactory.getState().details.get(task);
    if (!detail || !useChangesView.getState().comments) return [];
    const { resolved } = useChangesView.getState();
    return changesThreads(detail, letter, files, ({ id }) => resolved || this.left.has(id)).filter(
      (t) => t.path === path,
    );
  }

  private follow() {
    const { task, letter, files } = this.context;
    const detail = useFactory.getState().details.get(task);
    if (!detail) return;
    for (const { comment } of changesThreads(detail, letter, files, () => true)) {
      const { id, thread } = comment;
      if (!isClosed(thread)) {
        this.open.add(id);
        this.left.delete(id);
      } else if (this.open.delete(id)) this.left.add(id);
    }
  }

  private coverage(): FileCoverage | null {
    const { checkout, path } = this.context;
    if (!checkout || !useChangesView.getState().coverage) return null;
    return useLineCoverage.getState().of?.(`${checkout}/${path}`) ?? null;
  }

  private push() {
    const { host } = this;
    if (!host) return;
    this.follow();
    const last = host.doc("right").lines - 1;
    const threads = this.threads().flatMap((thread) => {
      const at = host.locate("right", Math.max(0, Math.min(thread.line - 1, last)));
      return at ? [{ thread, ...at }] : [];
    });
    const content = ({ comment: { id } }: ChangesThread) => (
      <Thread task={this.context.task} id={id} left={this.left.has(id)} />
    );
    this.inDocument = threads.map(({ thread }) => ({
      key: thread.comment.id,
      line: Math.max(0, Math.min(thread.line - 1, last)),
      content: <div className={styles.inDocument}>{content(thread)}</div>,
    }));
    this.listeners.forEach((l) => l());
    // A comment on a line that did not change is not folded away with it.
    for (const { pane, line } of threads) host.unfold(pane.side, line);
    for (const { side, view } of host.panes()) {
      const inlays = threads
        .filter((t) => t.pane.view === view)
        .map(({ thread, line }): LineInlay => ({
          key: thread.comment.id,
          line: threadLine(view.state, line),
          content: content(thread),
        }));
      view.dispatch({
        effects: [
          this.inlays.set(inlays),
          ...(side === "right" ? [setCoverage.of(coverageMarkers(this.coverage(), view.state))] : []),
        ],
      });
    }
  }
}

export const canAskAboutLine = () => shown.diff !== null;
export const askAboutLineAtCaret = () => shown.diff?.askAtCaret();

const isContext = (c: DiffData["context"]): c is ChangesContext => c?.kind === CHANGES_CONTEXT;

export const changesDiffProvider: DiffViewerProvider = {
  id: "factory.changes",
  create: ({ context }) => (isContext(context) ? new ChangesDiff(context) : null),
};
