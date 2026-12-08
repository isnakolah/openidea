/**
 * How an agent's question reads in the question card: a short title (the question itself), then
 * one or two sentences of context, with code marked by backticks drawn as chips. The IDE asks the
 * agent for that shape (a title line, a blank line, the context); a plain paragraph still splits
 * after its first question mark.
 */

export interface QuestionText {
  title: string;
  context: string;
}

export function splitQuestion(text: string): QuestionText {
  const trimmed = text.trim();
  const newline = trimmed.indexOf("\n");
  if (newline > 0) return { title: trimmed.slice(0, newline).trim(), context: trimmed.slice(newline + 1).trim() };
  const mark = trimmed.indexOf("? ");
  if (mark > 0 && mark < trimmed.length - 2)
    return { title: trimmed.slice(0, mark + 1), context: trimmed.slice(mark + 2).trim() };
  return { title: trimmed, context: "" };
}

/** `branch`: a branch or other name (blue); `ref`: a commit, path or folder (grey). */
export type CodeKind = "branch" | "ref";

export type TextPart = { text: string; code?: CodeKind };

const SHA = /^[0-9a-f]{7,40}$/;
const FILE = /(^[~./\\])|(\.[A-Za-z0-9]{1,8}(:\d+)?$)/;

export function codeKind(code: string): CodeKind {
  return SHA.test(code) || FILE.test(code) ? "ref" : "branch";
}

/** `text` cut at its backtick-quoted code; an unmatched backtick stays as written. */
export function textParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let rest = text;
  for (;;) {
    const open = rest.indexOf("`");
    const close = open >= 0 ? rest.indexOf("`", open + 1) : -1;
    if (close < 0) break;
    if (open > 0) parts.push({ text: rest.slice(0, open) });
    const code = rest.slice(open + 1, close);
    if (code) parts.push({ text: code, code: codeKind(code) });
    rest = rest.slice(close + 1);
  }
  if (rest) parts.push({ text: rest });
  return parts;
}
