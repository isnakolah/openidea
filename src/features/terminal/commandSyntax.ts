/**
 * Syntax colouring of the command typed at a shell prompt (Settings › Tools › Terminal ›
 * Colour typed commands): command names, flags, strings, operators and variables. A small
 * POSIX-shell-ish tokenizer; it never fails, and an unterminated string runs to the end.
 */
export type CommandTokenKind = "command" | "flag" | "string" | "operator" | "variable" | "comment";

/** `[start, end)` UTF-16 offsets into the command text. */
export interface CommandToken {
  start: number;
  end: number;
  kind: CommandTokenKind;
}

/** Operators after which the next word is a command. */
const COMMAND_SEPARATORS = new Set(["|", "||", "&&", "|&", ";", "&", "$(", "(", "`", "{", "!"]);
const OPERATOR_RE = /^(?:\d?>>?&?\d?-?|&>>?|<<<?|<\(|>\(|\|\||\|&|&&|\$\(|[|;&()<>`{}!])/;
const VARIABLE_RE = /^\$(?:\{[^}]*\}?|[A-Za-z_]\w*|[0-9?$!#@*-])/;
const ASSIGNMENT_RE = /^[A-Za-z_]\w*(?=\+?=)/;
const MAX_LENGTH = 4000;

/** Coloured tokens of `text`, sorted; plain arguments get no token. */
export function tokenizeCommand(text: string): CommandToken[] {
  if (text.length > MAX_LENGTH) return [];
  const out: CommandToken[] = [];
  let i = 0;
  let atCommand = true;
  // Per open `$(`/`(`: whether its `)` returns to a command position (`A=$(…) cmd`).
  const groups: boolean[] = [];
  let valueIsSubstitution = false;
  const push = (start: number, end: number, kind: CommandTokenKind) => {
    if (end > start) out.push({ start, end, kind });
  };
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i++;
      continue;
    }
    const rest = text.slice(i);
    if (ch === "#") {
      push(i, text.length, "comment");
      break;
    }
    // `2>&1`, `|`, `$(`: a digit only starts an operator when a redirection follows it.
    const op = OPERATOR_RE.exec(rest);
    if (op && (!/^\d/.test(op[0]) || /^\d>/.test(op[0])) && !(ch === "!" && !atCommand)) {
      push(i, i + op[0].length, "operator");
      if (op[0] === "$(" || op[0] === "(") groups.push(valueIsSubstitution);
      valueIsSubstitution = false;
      if (op[0] === ")") atCommand = groups.pop() ?? false;
      else if (COMMAND_SEPARATORS.has(op[0])) atCommand = true;
      i += op[0].length;
      continue;
    }
    // One word: runs of quoted and unquoted text up to a space or an operator.
    const wordStart = i;
    const assignment = ASSIGNMENT_RE.exec(rest);
    if (assignment) {
      push(i, i + assignment[0].length, "variable");
      i += assignment[0].length + (text[i + assignment[0].length] === "+" ? 2 : 1);
    }
    let plainStart = i;
    const isFlag = !atCommand && !assignment && ch === "-";
    let quoted = false;
    const flushPlain = (end: number) => {
      if (end <= plainStart) return;
      if (isFlag) push(plainStart, end, "flag");
      else if (atCommand && !assignment) push(plainStart, end, "command");
    };
    while (i < text.length) {
      const c = text[i]!;
      if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === ";" || c === "|" || c === "&") break;
      if ((c === ")" || c === "`" || c === "<" || c === ">") && !quoted) break;
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === '"' || c === "'") {
        flushPlain(i);
        const close = text.indexOf(c, i + 1);
        const end = close < 0 ? text.length : close + 1;
        push(i, end, "string");
        i = end;
        plainStart = i;
        quoted = true;
        continue;
      }
      if (c === "$") {
        if (text[i + 1] === "(") break;
        const v = VARIABLE_RE.exec(text.slice(i));
        if (v) {
          flushPlain(i);
          push(i, i + v[0].length, "variable");
          i += v[0].length;
          plainStart = i;
          continue;
        }
      }
      i++;
    }
    flushPlain(Math.min(i, text.length));
    if (i === wordStart) i++;
    // An assignment before the command keeps the command position; any other word ends it.
    if (assignment && atCommand) valueIsSubstitution = text.startsWith("$(", i);
    else atCommand = false;
  }
  return out;
}
