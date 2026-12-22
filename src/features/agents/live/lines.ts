/** The marks of a step in a read-only editor: lines it wrote, lines it took away, and who works there. */
import {
  Prec,
  RangeSet,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  GutterMarker,
  WidgetType,
  gutterLineClass,
  lineNumberWidgetMarker,
  type DecorationSet,
} from "@codemirror/view";
import { AgentCaret, agentCaretTheme, revealMove } from "../follow/editor";
import type { CodePage, Lines } from "./code";

/** Whose caret is in the page, at the end of `line` (0-based). */
export interface Writer {
  line: number;
  /** On its flag; "" shows the caret alone. */
  name: string;
  /** Colour token. */
  color: string;
}

export interface StepMarks {
  page: CodePage;
  writer: Writer | null;
}

const showMarks = StateEffect.define<StepMarks>();

/** Lines a step took away, as they were. */
class Removed extends WidgetType {
  constructor(
    readonly from: number,
    readonly lines: readonly string[],
  ) {
    super();
  }
  override eq(other: Removed) {
    return other.from === this.from && other.lines.join("\n") === this.lines.join("\n");
  }
  override toDOM() {
    const box = document.createElement("div");
    box.className = "cm-openidea-liveRemoved";
    for (const line of this.lines) {
      const row = document.createElement("div");
      row.textContent = line || "\u200b";
      box.appendChild(row);
    }
    return box;
  }
}

/** Their numbers, one beside each. */
class RemovedNumbers extends GutterMarker {
  constructor(
    readonly from: number,
    readonly count: number,
  ) {
    super();
  }
  override elementClass = "cm-openidea-liveRemovedNumbers";
  override eq(other: GutterMarker) {
    return other instanceof RemovedNumbers && other.from === this.from && other.count === this.count;
  }
  override toDOM() {
    const box = document.createElement("div");
    for (let i = 0; i < this.count; i++) {
      const row = document.createElement("div");
      row.textContent = String(this.from + i + 1);
      box.appendChild(row);
    }
    return box;
  }
}

const lineMark = (cls: string) => ({
  line: Decoration.line({ class: cls }),
  gutter: new (class extends GutterMarker {
    override elementClass = `${cls}Gutter`;
  })(),
});
const ADDED = lineMark("cm-openidea-liveAdded");
const GONE = lineMark("cm-openidea-liveGone");
const HERE = lineMark("cm-openidea-liveHere");

interface Shown {
  deco: DecorationSet;
  gutter: RangeSet<GutterMarker>;
}

const NOTHING: Shown = { deco: Decoration.none, gutter: RangeSet.empty };

function draw({ doc }: EditorState, { page, writer }: StepMarks): Shown {
  const deco: Range<Decoration>[] = [];
  const gutter: Range<GutterMarker>[] = [];
  const mark = ({ from, to }: Lines, { line, gutter: beside }: typeof ADDED) => {
    for (let n = from; n <= to && n < doc.lines; n++) {
      const at = doc.line(n + 1).from;
      deco.push(line.range(at));
      gutter.push(beside.range(at));
    }
  };
  for (const lines of page.added) mark(lines, ADDED);
  if (page.state === "deleted") mark({ from: 0, to: doc.lines - 1 }, GONE);
  for (const r of page.removed) {
    const end = r.at >= doc.lines;
    const widget = new Removed(r.from, r.lines);
    deco.push(
      Decoration.widget({ widget, block: true, side: end ? 1 : -1 }).range(end ? doc.length : doc.line(r.at + 1).from),
    );
  }
  if (writer && writer.line < doc.lines) {
    mark({ from: writer.line, to: writer.line }, HERE);
    const widget = new AgentCaret(writer.name, writer.color);
    deco.push(Decoration.widget({ widget, side: 1 }).range(doc.line(writer.line + 1).to));
  }
  return { deco: Decoration.set(deco, true), gutter: RangeSet.of(gutter, true) };
}

const marksField = StateField.define<Shown>({
  create: () => NOTHING,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(showMarks)) return draw(tr.state, e.value);
    if (!tr.docChanged) return value;
    return { deco: value.deco.map(tr.changes), gutter: value.gutter.map(tr.changes) };
  },
  provide: (f) => [EditorView.decorations.from(f, (v) => v.deco), gutterLineClass.from(f, (v) => v.gutter)],
});

const ROW = "var(--openidea-editor-line-height, var(--lh-code))";
const ADDED_BG = "color-mix(in srgb, var(--gutter-added) 22%, transparent)";
const REMOVED_BG = "color-mix(in srgb, var(--danger) 12%, transparent)";

const theme = EditorView.baseTheme({
  ".cm-openidea-liveAdded": { backgroundColor: ADDED_BG },
  ".cm-openidea-liveAddedGutter": { backgroundColor: ADDED_BG, boxShadow: "inset -3px 0 0 var(--gutter-added)" },
  ".cm-openidea-liveGone, .cm-openidea-liveGoneGutter, .cm-openidea-liveRemoved, .cm-openidea-liveRemovedNumbers": {
    backgroundColor: REMOVED_BG,
  },
  ".cm-openidea-liveRemoved": {
    paddingInlineStart: "var(--space-2)",
    color: "var(--fg-secondary)",
    whiteSpace: "pre",
    overflow: "hidden",
    userSelect: "text",
  },
  ".cm-openidea-liveRemoved > div, .cm-openidea-liveRemovedNumbers > div > div": { height: ROW, lineHeight: ROW },
  ".cm-openidea-liveHere, .cm-openidea-liveHereGutter": { backgroundColor: "var(--bg-current-line)" },
});

/** Room for the bar between the numbers and the code. */
const room = Prec.highest(
  EditorView.theme({
    ".cm-lineNumbers .cm-gutterElement": { paddingInline: "var(--space-2)" },
    "> .cm-scroller > .cm-content > .cm-line": { "--openidea-line-inset": "var(--space-2)" },
    ".cm-gutters": { borderRight: "none" },
  }),
);

export const stepMarks: Extension = [
  marksField,
  theme,
  agentCaretTheme,
  room,
  lineNumberWidgetMarker.of((_view, widget) =>
    widget instanceof Removed ? new RemovedNumbers(widget.from, widget.lines.length) : null,
  ),
];

/** The one replacement that turns `before` into `after`: what is around it, and the reader's place, stay. */
export function replacement(before: string, after: string): { from: number; to: number; insert: string } | null {
  if (before === after) return null;
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  let end = 0;
  while (end < most - start && before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end))
    end++;
  return { from: start, to: before.length - end, insert: after.slice(start, after.length - end) };
}

/** Shows `marks` and their text in `view`, whose reader stays where they are. */
export function showStepMarks(view: EditorView, marks: StepMarks): void {
  const changes = replacement(view.state.doc.toString(), marks.page.text);
  view.dispatch({ ...(changes && { changes }), effects: showMarks.of(marks) });
}

/** A change stays this many lines clear of the edges. */
const MARGIN_LINES = 3;

/** Brings `lines` into view: not at all when they are, from their first line when they are taller than the view. */
export function revealLines(view: EditorView, { from, to }: Lines): void {
  const { doc } = view.state;
  const first = doc.line(Math.min(from + 1, doc.lines));
  const last = doc.line(Math.min(to + 1, doc.lines));
  view.requestMeasure({
    read: () => {
      const rect = view.scrollDOM.getBoundingClientRect();
      const top = rect.top - view.documentTop;
      const margin = Math.min(MARGIN_LINES * view.defaultLineHeight, rect.height / 4);
      const block = { top: view.lineBlockAt(first.from).top, bottom: view.lineBlockAt(last.from).bottom };
      const tall = block.bottom - block.top > rect.height - 2 * margin;
      return { tall, margin, move: revealMove(block, { top, bottom: top + rect.height }, margin) };
    },
    write: ({ tall, margin, move }) => {
      if (move === "none") return;
      const y = tall ? "start" : move;
      // A measure can't change the view: it does right after.
      queueMicrotask(() => {
        if (view.dom.isConnected && first.from <= view.state.doc.length)
          view.dispatch({ effects: EditorView.scrollIntoView(first.from, { y, yMargin: margin }) });
      });
    },
  });
}
