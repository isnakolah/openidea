/**
 * Pre-review findings in the editor: the line a finding of an active findings card is about is
 * tinted and ends with "◀ pre-review finding 1", until the finding is fixed or the card is done.
 * The findings cards on screen publish their open findings here; every file editor marks its own.
 */
import { RangeSetBuilder, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { create } from "zustand";
import type { EditorDocContext } from "@/editor/api";
import { tx } from "@/platform/i18n";
import { ipcPath } from "@/platform/paths";
import type { Severity } from "./data";
import styles from "./WorkflowCards.module.css";

export interface FindingMark {
  /** The file, absolute and `/`-separated like the editor's path. */
  path: string;
  /** 1-based. */
  line: number;
  /** The finding's number on its card. */
  n: number;
  severity: Severity;
  text: string;
}

/** The open findings of each findings card on screen, by task and card id. */
export const useFindingMarks = create<{ byCard: ReadonlyMap<string, readonly FindingMark[]> }>(() => ({
  byCard: new Map(),
}));

/** Shows `marks` for card `key` (replacing what it showed); an empty list takes them away. */
export function setFindingMarks(key: string, marks: readonly FindingMark[]): void {
  useFindingMarks.setState((s) => {
    const before = s.byCard.get(key);
    if (!before && !marks.length) return s;
    const byCard = new Map(s.byCard);
    if (marks.length) byCard.set(key, marks);
    else byCard.delete(key);
    return { byCard };
  });
}

/** The marks on `path`'s lines, one per line (the first card's), in line order. */
export function marksFor(byCard: ReadonlyMap<string, readonly FindingMark[]>, path: string): FindingMark[] {
  const target = ipcPath(path);
  const byLine = new Map<number, FindingMark>();
  for (const marks of byCard.values())
    for (const m of marks) if (ipcPath(m.path) === target && !byLine.has(m.line)) byLine.set(m.line, m);
  return [...byLine.values()].sort((a, b) => a.line - b.line);
}

class FindingLabel extends WidgetType {
  constructor(readonly mark: FindingMark) {
    super();
  }

  eq(other: FindingLabel) {
    return other.mark.n === this.mark.n && other.mark.text === this.mark.text;
  }

  toDOM() {
    const span = document.createElement("span");
    span.className = styles.findingLabel!;
    span.textContent = `◀ ${tx`pre-review finding ${this.mark.n}`}`;
    span.title = this.mark.text;
    return span;
  }

  ignoreEvent() {
    return false;
  }
}

function decorations(view: EditorView, marks: readonly FindingMark[]): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const doc = view.state.doc;
  for (const m of marks) {
    if (m.line > doc.lines) continue;
    const line = doc.line(m.line);
    builder.add(line.from, line.from, Decoration.line({ class: styles.findingLine }));
    builder.add(line.to, line.to, Decoration.widget({ widget: new FindingLabel(m), side: 1 }));
  }
  return builder.finish();
}

/** The editor contribution: a file editor marks the lines of the open findings about its file. */
export function findingMarksExtension(ctx: EditorDocContext): Extension {
  if (ctx.virtual || ctx.doc < 0) return [];
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      private readonly off: () => void;

      constructor(readonly view: EditorView) {
        this.decorations = decorations(view, marksFor(useFindingMarks.getState().byCard, ctx.path));
        this.off = useFindingMarks.subscribe((s, prev) => {
          if (s.byCard === prev.byCard) return;
          // Outside the store's update: the view may be in the middle of its own.
          queueMicrotask(() => {
            this.decorations = decorations(this.view, marksFor(useFindingMarks.getState().byCard, ctx.path));
            this.view.dispatch({});
          });
        });
      }

      update(u: ViewUpdate) {
        if (u.docChanged) this.decorations = this.decorations.map(u.changes);
      }

      destroy() {
        this.off();
      }
    },
    { decorations: (v) => v.decorations },
  );
}
