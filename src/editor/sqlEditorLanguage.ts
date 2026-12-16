import { foldInside, foldNodeProp, type LRLanguage } from "@codemirror/language";
import type { SQLDialect } from "@codemirror/lang-sql";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { styleTags, Tag, tags } from "@lezer/highlight";

/** SQL has its own scheme page; its names get their roles from `sqlNames`. */
export const sqlKeyword = Tag.define(tags.keyword);
export const sqlString = Tag.define(tags.string);
export const sqlNumber = Tag.define(tags.number);
export const sqlComment = Tag.define(tags.comment);

/** Fold the SELECT body after its own keyword, including in INSERT … SELECT. */
function foldSelectPart(node: SyntaxNode, state: EditorState) {
  let select: SyntaxNode | null = null;
  for (let child = node.firstChild; child && !select; child = child.nextSibling)
    if (child.name === "Keyword" && state.sliceDoc(child.from, child.to).toLowerCase() === "select") select = child;
  if (!select) return null;
  const line = state.doc.lineAt(select.from);
  return line.to < node.to && line.number !== state.doc.lineAt(node.to).number ? { from: line.to, to: node.to } : null;
}

export function sqlEditorLanguage(dialect: SQLDialect): LRLanguage {
  return dialect.language.configure({
    props: [
      styleTags({
        "Keyword Bool Null": sqlKeyword,
        String: sqlString,
        Number: sqlNumber,
        "LineComment BlockComment": sqlComment,
        // `sqlNames` tells tables from columns.
        "QuotedIdentifier SpecialVar": tags.name,
      }),
      foldNodeProp.add({ Parens: foldInside, Statement: foldSelectPart }),
    ],
  });
}
