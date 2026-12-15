/**
 * The declaration around a C# name, read from its source lines: the `///` comment above it and,
 * for a type, how it is written. No parser: the lines between the comment and the name are
 * attributes, modifiers and a return type, and anything else means the name is not a declaration's.
 */

/** Lines of attributes and wrapped modifiers looked through for the comment. */
const MAX_LINES_ABOVE = 60;
/** A type's declaration longer than this is not shown. */
const MAX_DECLARATION = 3000;

export interface Declaration {
  /** The `///` lines, `null` when the declaration has none. */
  comment: { from: number; to: number } | null;
  /** The name is a parameter of the commented declaration (a record's, a method's). */
  parameter: boolean;
  /** A type's declaration without its attributes and body, else null. */
  type: string | null;
}

/** `line` with its strings emptied and its line comment gone, so brackets in them don't count. */
const codeOf = (line: string) =>
  line
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/'(?:[^'\\]|\\.)'/g, "''")
    .replace(/\/\/.*$/, "")
    .trim();

const isDocLine = (line: string | undefined) => !!line && /^\s*\/\/\/(?!\/)/.test(line);

function nesting(code: string): number {
  let depth = 0;
  for (const c of code) {
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
  }
  return depth;
}

/** The declaration whose name is at `line`/`col`, or null when the name there declares nothing documented above it. */
export function declarationAt(lines: readonly string[], line: number, col: number): Declaration | null {
  let comment: Declaration["comment"] = null;
  let first = line;
  let open = 0;
  for (let i = line - 1; i >= 0 && i >= line - MAX_LINES_ABOVE; i--) {
    if (isDocLine(lines[i])) {
      let from = i;
      while (isDocLine(lines[from - 1])) from--;
      comment = { from, to: i };
      break;
    }
    const code = codeOf(lines[i]!);
    // Blank and comment lines, `#region`, `#pragma`.
    if (!code || code.startsWith("#")) continue;
    open -= nesting(code);
    // The end of the previous declaration, unless it is inside an attribute's arguments.
    if (open <= 0 && /[;{}]$/.test(code)) break;
    first = i;
  }
  const before = [...lines.slice(first, line), (lines[line] ?? "").slice(0, col)].map(codeOf).join("\n");
  const head = withoutAttributes(before);
  const { outer, parameter } = splitParameter(head);
  // In the body or the initial value of what the comment documents, not its name.
  if (/[={;]/.test(outer + (parameter ?? "")) || listsSeveral(outer)) return null;
  return {
    comment,
    parameter: parameter !== null,
    type: parameter !== null ? null : typeDeclaration(lines, first, line, col),
  };
}

/** A comma outside brackets: an enum's earlier member, or another field of the same declaration. */
function listsSeveral(head: string): boolean {
  let rest = head;
  for (let before = ""; before !== rest;) {
    before = rest;
    rest = rest.replace(/<[^<>()]*>|\([^<>()]*\)/g, "");
  }
  return rest.includes(",");
}

/** `head` at its open parameter list: the declaration before it, and the parameter it ends in. */
function splitParameter(head: string): { outer: string; parameter: string | null } {
  const opened: number[] = [];
  let comma = -1;
  for (let i = 0; i < head.length; i++) {
    const c = head[i];
    if (c === "(" || c === "[") opened.push(i);
    else if (c === ")" || c === "]") opened.pop();
    else if (c === "," && opened.length === 1) comma = i;
  }
  const open = opened[0];
  if (open === undefined) return { outer: head, parameter: null };
  return { outer: head.slice(0, open), parameter: head.slice(Math.max(open, comma) + 1) };
}

/** `code` less the attributes in front of the declaration or of a parameter. */
function withoutAttributes(code: string): string {
  let out = "";
  for (let i = 0; i < code.length; i++) {
    if (code[i] === "[" && /(?:^|[(,\]])\s*$/.test(out)) {
      let depth = 0;
      let end = i;
      for (; end < code.length; end++) {
        const string = code[end] === '"' && /^"(?:[^"\\]|\\.)*"/.exec(code.slice(end))?.[0];
        if (string) end += string.length - 1;
        else if (code[end] === "[") depth++;
        else if (code[end] === "]" && --depth === 0) break;
      }
      if (end === code.length) return out;
      i = end;
      continue;
    }
    out += code[i]!;
  }
  return out;
}

const TYPE =
  /^(?:(?:public|internal|private|protected|file|static|sealed|abstract|readonly|ref|partial|unsafe|new)\s+)*(?:record\s+struct|record\s+class|record|class|struct|interface|enum)\s+(@?[\p{L}_][\p{L}\p{N}_]*)/u;

/** `public sealed record Query(int Limit) : IRequest`: from the first modifier up to the body. */
function typeDeclaration(lines: readonly string[], first: number, line: number, col: number): string | null {
  const name = /^@?[\p{L}\p{N}_]+/u.exec((lines[line] ?? "").slice(col))?.[0];
  let text = "";
  let depth = 0;
  let done = false;
  for (let i = first; i < lines.length && !done && text.length < MAX_DECLARATION; i++) {
    // Strings stay: they are default values. The brackets in them must not count, though.
    const source = lines[i]!;
    if (isDocLine(source) || /^\s*(?:#|\/\/)/.test(source)) continue;
    let quoted = false;
    for (let j = 0; j < source.length; j++) {
      const c = source[j]!;
      if (c === "\\" && quoted) {
        text += c + (source[++j] ?? "");
        continue;
      }
      if (c === '"') quoted = !quoted;
      else if (!quoted) {
        if (c === "/" && source[j + 1] === "/") break;
        if (c === "(" || c === "[") depth++;
        else if (c === ")" || c === "]") depth--;
        else if (depth === 0 && (c === "{" || c === ";")) {
          done = true;
          break;
        }
      }
      text += c;
    }
    text += "\n";
  }
  if (!done) return null;
  const declaration = withoutAttributes(text)
    .replace(/\s+/g, " ")
    .replace(/([(<]) /g, "$1")
    .replace(/ ([),>])/g, "$1")
    .trim();
  return TYPE.exec(declaration)?.[1] === name ? declaration.replace(/\bpartial /, "") : null;
}
