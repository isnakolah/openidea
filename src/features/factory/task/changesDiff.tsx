/**
 * What a task adds to the diff viewer: the threads under their lines, coverage of the changed
 * lines, and asking the team about a line (gutter, context menu, action).
 */
import { getChunks } from "@codemirror/merge";
import { RangeSet, StateEffect, StateField, type EditorState, type Extension, type Range } from "@codemirror/state";
import { EditorView, GutterMarker, gutter } from "@codemirror/view";
import type { DiffData } from "@/features/vcs/diffInput";
import type {
  DiffPaneInfo,
  DiffPaneSide,
  DiffViewerContribution,
  DiffViewerHost,
  DiffViewerProvider,
} from "@/features/vcs/diffViewerProviders";
import { tx, useTx } from "@/platform/i18n";
import type { FileCoverage, LineCoverage } from "@/platform/ipc";
import { iconMarkup } from "@/ui";
import { useLineCoverage } from "@/workbench/contributions";
import { defineLineInlays, type LineInlay } from "@/workbench/review/lineInlays";
import { CommentCard } from "../shared/CommentCard";
import { useFactory } from "../store";
import { askTeamAboutLine } from "./askLine";
import { changesThreads, type AgentLine, type ChangesThread } from "./changesThreads";
import { useChangesView } from "./changesView";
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

function Exchange({ lines }: { lines: readonly AgentLine[] }) {
  const t = useTx();
  return (
    <details className={styles.exchange}>
      <summary>
        {lines.length === 1
          ? t("What the agents told each other, 1 line")
          : t`What the agents told each other, ${lines.length} lines`}
      </summary>
      <div>
        {lines.map((l) => (
          <p key={l.id}>
            <span>{l.who}</span> {l.text}
          </p>
        ))}
      </div>
    </details>
  );
}

function Thread({ thread }: { thread: ChangesThread }) {
  return (
    <div className={styles.thread} data-thread={thread.view.id}>
      <CommentCard view={thread.view}>{thread.talk.length > 0 && <Exchange lines={thread.talk} />}</CommentCard>
    </div>
  );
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
  const lineAt = (pos: number) => doc.lineAt(Math.min(pos, doc.length)).number - 1;
  const changed = (getChunks(state)?.chunks ?? [])
    .filter((c) => c.fromB !== c.toB)
    .map((c) => [lineAt(c.fromB), lineAt(c.endB)] as const);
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
    mark.title = tx("Ask the Team About This Line");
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

/** The diff built last, for the action without a line of its own. */
/** The diff that is on the screen. */
const shown: { diff: ChangesDiff | null } = { diff: null };

class ChangesDiff implements DiffViewerContribution {
  private host: DiffViewerHost | null = null;
  private readonly inlays = defineLineInlays();
  private readonly off: (() => void)[];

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
    const { details, factory } = useFactory.getState();
    const detail = details.get(task);
    if (!detail || !useChangesView.getState().comments) return [];
    return changesThreads(detail, letter, files, factory?.members).filter((t) => t.path === path);
  }

  private coverage(): FileCoverage | null {
    const { checkout, path } = this.context;
    if (!checkout || !useChangesView.getState().coverage) return null;
    return useLineCoverage.getState().of?.(`${checkout}/${path}`) ?? null;
  }

  private push() {
    const { host } = this;
    if (!host) return;
    const last = host.doc("right").lines - 1;
    const threads = this.threads().flatMap((thread) => {
      const at = host.locate("right", Math.max(0, Math.min(thread.line - 1, last)));
      return at ? [{ thread, ...at }] : [];
    });
    for (const { side, view } of host.panes()) {
      const inlays = threads
        .filter((t) => t.pane.view === view)
        .map(({ thread, line }): LineInlay => ({ key: thread.view.id, line, content: <Thread thread={thread} /> }));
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
