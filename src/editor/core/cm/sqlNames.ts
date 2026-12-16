/**
 * Tables, columns and parameters in SQL editors, coloured as everywhere else SQL is shown
 * (`ui/sqlTokens`). The grammar knows names only, not what they name.
 */
import { syntaxTree } from "@codemirror/language";
import { RangeSetBuilder, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { SQL_TOKEN_VARS, sqlTokens, type SqlTokenKind } from "@/ui/sqlTokens";

const NAMES = ["table", "column", "parameter"] as const;
type NameKind = (typeof NAMES)[number];
const isName = (kind: SqlTokenKind): kind is NameKind => (NAMES as readonly SqlTokenKind[]).includes(kind);

const marks = Object.fromEntries(NAMES.map((kind) => [kind, Decoration.mark({ class: `cm-sql-${kind}` })])) as Record<
  NameKind,
  Decoration
>;

/** Longer statements (a dump's INSERT) keep plain names: they are read whole for each change. */
const MAX_STATEMENT = 50_000;

function build(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const tree = syntaxTree(view.state);
  let done = -1;
  for (const { from, to } of view.visibleRanges)
    tree.iterate({
      from,
      to,
      enter(node) {
        if (node.name !== "Statement") return;
        if (node.from > done && node.to - node.from <= MAX_STATEMENT) {
          const [ranges] = sqlTokens(view.state.sliceDoc(node.from, node.to));
          for (const r of ranges)
            if (isName(r.kind)) builder.add(node.from + r.start, node.from + r.end, marks[r.kind]);
          done = node.from;
        }
        return false;
      },
    });
  return builder.finish();
}

const style = (kind: NameKind) => {
  const name = SQL_TOKEN_VARS[kind];
  return {
    color: `var(${name})`,
    fontWeight: `var(${name}-bold, inherit)`,
    fontStyle: `var(${name}-italic, inherit)`,
    backgroundColor: `var(${name}-bg, transparent)`,
    textDecoration: `var(${name}-effect, none)`,
    WebkitTextDecoration: `var(${name}-effect, none)`,
  };
};

export const sqlNames: Extension = [
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state))
          this.decorations = build(u.view);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  ),
  EditorView.baseTheme(Object.fromEntries(NAMES.map((kind) => [`.cm-sql-${kind}`, style(kind)]))),
];
