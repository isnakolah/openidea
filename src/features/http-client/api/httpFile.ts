/**
 * A `.http` file read with the place of everything in it, so that a change of one thing is an edit
 * of that thing (`httpEdit.ts`) and the rest of the text stays byte for byte. What counts as a
 * request, a header or a script is `ide-http::parse`'s to say; this follows it. Offsets are UTF-16.
 */
import { tx } from "@/platform/i18n";
import { scanScript, variablesIn, type Check, type FlowStep, type PassOn } from "./flowParts";
import { INLINE_SCRIPT, METHODS } from "../scriptScan";

/** `to` is exclusive. */
export interface Span {
  from: number;
  to: number;
}

export interface HttpCheck extends Check {
  /** The name of its `client.test`, as written. */
  name: string;
  line: number;
  /** Its statement. */
  span: Span;
  /** The name with its quotes, and the condition in `client.assert(…)`. */
  at: { name: Span; condition: Span };
}

export interface HttpPass extends PassOn {
  line: number;
  span: Span;
  at: { name: Span; value: Span };
}

export interface HeaderAt {
  line: number;
  name: Span;
  value: Span;
}

/** A `> {% … %}` below the request line. */
export interface ScriptAt {
  firstLine: number;
  lastLine: number;
  /** What is between `{%` and `%}`. */
  inner: Span;
  closed: boolean;
}

/** Where the parts of a step are, for `httpEdit.ts`. */
export interface StepAt {
  /** Its `###` line; null for a first request without one. */
  separator: number | null;
  /** The title in the `###` line; empty at the end of the `#`s without one. */
  title: Span | null;
  /** First line that is the step's own: what is above it belongs to the file (`@host = …`, `run`). */
  ownLine: number;
  tags: { name: TagAt[]; needs: TagAt[]; as: TagAt[] };
  /** Null when the line is only an address, which is a GET. */
  method: Span | null;
  /** The address: one piece, or several on indented lines. */
  url: Span[];
  lastUrlLine: number;
  headers: HeaderAt[];
  /** Body text between scripts; one piece nearly always. */
  body: Span[];
  scripts: ScriptAt[];
  /** Last line with something in it. */
  lastLine: number;
}

export interface TagAt {
  line: number;
  value: Span;
}

export interface HttpStep extends FlowStep {
  request: number;
  /** From its `###` to the next one. */
  span: Span;
  /** The request line without its line break. */
  requestSpan: Span;
  checks: HttpCheck[];
  passes: HttpPass[];
  /** Every variable its scripts set, also those the form can't show. */
  sets: { name: string; line: number }[];
  /** Every `{{name}}` it reads, in order; dynamic ones (`$uuid`) left out. */
  uses: { name: string; line: number; span: Span }[];
  /** `>> file`, `<> file` and `> handler.js` lines. */
  after: string[];
  /** What the form doesn't show: comments, scripts and `after`. */
  carries: string[];
  at: StepAt;
}

/** `run other.http` or `run #name`. */
export interface RunLine {
  request: number;
  target: string;
  line: number;
  span: Span;
}

/** `@name = value`. */
export interface FileVariable {
  name: string;
  value: string;
  line: number;
  span: Span;
}

export interface HttpProblem {
  span: Span;
  line: number;
  message: string;
  /** The whole file is refused when it is sent: the form can't be shown. */
  blocks: boolean;
}

export interface HttpFile {
  text: string;
  eol: "\n" | "\r\n";
  /** `# @flow`; null for a plain request file. */
  title: string | null;
  /** `# @as` above the first `###`. */
  as: string | null;
  tags: { flow: TagAt | null; as: TagAt | null };
  /** Everything above the first step, as written. */
  head: string;
  steps: HttpStep[];
  runs: RunLine[];
  variables: FileVariable[];
  problems: HttpProblem[];
  /** Per line, where it starts, and where it ends without its line break. */
  lines: readonly Span[];
}

const TAG = /^\s*(?:#|\/\/)\s*@(name|needs|as|flow)[ \t=]+(?=\S)/;
const COMMENT = /^\s*(?:#|\/\/)/;
const SEPARATOR = /^\s*###/;
const VARIABLE = /^\s*@([\p{L}\p{N}_.-]+)\s*=\s*(.*)$/u;
const IMPORT = /^\s*import\s+\S+\.(?:http|rest)\s*$/i;
const RUN = /^\s*run\s+(?=\S)/;
const KNOWN = new Set(METHODS);
const CUSTOM = /^[A-Z][A-Z0-9_-]*$/;
const ADDRESS = /^(?:https?:\/\/|\{\{|\/)/;
const SET = /(?:client\.global|request\.variables)\.set\(\s*(["'])([^"']+)\1/g;

/** Where the address ends: before ` HTTP/1.1`. */
const withoutVersion = (text: string) => text.replace(/\s+HTTP\/\S*$/, "").trimEnd();

/** The method and address of a request line; offsets are into `text`. */
export function requestLine(text: string): { method: Span | null; url: Span } | null {
  const from = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  if (from >= end) return null;
  const word = /^\S+/.exec(text.slice(from))![0];
  const target = from + word.length + /^\s*/.exec(text.slice(from + word.length))![0].length;
  const rest = text.slice(target, end);
  const url = (at: number) => ({ from: at, to: at + withoutVersion(text.slice(at, end)).length });
  if (rest && (KNOWN.has(word) || (CUSTOM.test(word) && ADDRESS.test(rest))))
    return { method: { from, to: from + word.length }, url: url(target) };
  if (KNOWN.has(word) || COMMENT.test(text) || !ADDRESS.test(text.slice(from))) return null;
  return { method: null, url: url(from) };
}

/** `text` cut into lines, a `\r` before the line break left out. */
function linesOf(text: string): Span[] {
  const out: Span[] = [];
  let from = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (;;) {
    const end = text.indexOf("\n", from);
    if (end < 0) {
      out.push({ from, to: text.length });
      return out;
    }
    out.push({ from, to: end > from && text.charCodeAt(end - 1) === 13 ? end - 1 : end });
    from = end + 1;
  }
}

class Reader {
  readonly lines: Span[];
  readonly file: HttpFile;
  private entries = 0;
  private readonly needed: { name: string; at: TagAt }[] = [];
  private imports = false;

  constructor(readonly text: string) {
    this.lines = linesOf(text);
    this.file = {
      text,
      eol: /\r\n/.test(text.slice(0, (this.lines[0]?.to ?? 0) + 2)) ? "\r\n" : "\n",
      title: null,
      as: null,
      tags: { flow: null, as: null },
      head: "",
      steps: [],
      runs: [],
      variables: [],
      problems: [],
      lines: this.lines,
    };
  }

  line(i: number): string {
    return this.text.slice(this.lines[i]!.from, this.lines[i]!.to);
  }

  /** `a` to `b` (inclusive) as text with plain line breaks. */
  joined(a: number, b: number): string {
    return b < a ? "" : this.text.slice(this.lines[a]!.from, this.lines[b]!.to).replace(/\r\n/g, "\n");
  }

  problem(line: number, message: string, blocks = false) {
    const text = this.line(line);
    const at = this.lines[line]!.from;
    const from = at + (text.length - text.trimStart().length);
    this.file.problems.push({ line, span: { from, to: Math.max(from, at + text.trimEnd().length) }, message, blocks });
  }

  read(): HttpFile {
    const { lines, file } = this;
    let start = 0;
    let separator: number | null = null;
    for (let i = 0; i <= lines.length; i++) {
      if (i < lines.length && !SEPARATOR.test(this.line(i))) continue;
      this.block(separator, start, i - 1);
      separator = i;
      start = i + 1;
    }
    this.names();
    file.problems.sort((a, b) => a.line - b.line);
    return file;
  }

  /** What `# @needs` names has to be there, once. */
  private names() {
    const count = new Map<string, number>();
    for (const s of this.file.steps) {
      const name = s.id ?? (s.at.title && this.text.slice(s.at.title.from, s.at.title.to));
      if (name) count.set(name, (count.get(name) ?? 0) + 1);
    }
    for (const { name, at } of this.needed) {
      const n = count.get(name) ?? 0;
      if (n > 1) this.problem(at.line, tx`More than one request is called ${name}`);
      // One in an imported file can't be seen from here.
      else if (!n && !this.imports) this.problem(at.line, tx`No request here is called ${name}`);
    }
  }

  /** Where the script opened on `line` ends: the line, and the offset of its `%}`. */
  private script(line: number, end: number): ScriptAt {
    const text = this.line(line);
    const from = this.lines[line]!.from + INLINE_SCRIPT.exec(text)![0].length;
    const close = this.text.indexOf("%}", from);
    if (close < 0 || close >= this.lines[end]!.to)
      return { firstLine: line, lastLine: end, inner: { from, to: this.lines[end]!.to }, closed: false };
    let last = line;
    while (this.lines[last]!.to < close) last++;
    return { firstLine: line, lastLine: last, inner: { from, to: close }, closed: true };
  }

  /** A `< {% … %}`: one that isn't closed cleanly could be sent as text, so the file is refused. */
  private before(line: number, end: number, afterRequest: boolean): ScriptAt {
    const s = this.script(line, end);
    const inner = this.text.slice(s.inner.from, s.inner.to);
    const lastPart = inner.slice(inner.lastIndexOf("\n") + 1);
    if (!s.closed) this.problem(line, tx("This script is not closed: add a line with %}"), true);
    else if (this.text.slice(s.inner.to + 2, this.lines[s.lastLine]!.to).trim())
      this.problem(s.lastLine, tx("Nothing can follow the %} of a script on its line"), true);
    else if (
      afterRequest &&
      (/(?:^|[^:])\/\//.test(lastPart) || lastPart.lastIndexOf("/*") > lastPart.lastIndexOf("*/"))
    )
      this.problem(s.lastLine, tx("The %} that closes a script can't stand in a comment"), true);
    return s;
  }

  private block(separator: number | null, start: number, end: number) {
    const { file } = this;
    const first = separator === null;
    const tags: StepAt["tags"] = { name: [], needs: [], as: [] };
    const own: { line: number; last: number }[] = [];
    const preamble: { line: number; text: string }[] = [];
    const sets: HttpStep["sets"] = [];
    let ownLine = start;
    let scripted: number | null = null;
    let odd: number | null = null;
    let request: ReturnType<typeof requestLine> = null;
    let i = start;
    /** Lines that are the file's, not the step's, stay above it. */
    const files = () => {
      ownLine = i + 1;
      preamble.length = 0;
      own.length = 0;
    };
    for (; i <= end; i++) {
      const line = this.line(i);
      if (!line.trim()) continue;
      if (INLINE_SCRIPT.test(line)) {
        const above = line.trimStart().startsWith("<");
        const s = above ? this.before(i, end, false) : this.script(i, end);
        if (above) scripted ??= i;
        own.push({ line: i, last: s.lastLine });
        for (let n = i; n <= s.lastLine; n++) preamble.push({ line: n, text: this.line(n) });
        this.setsIn(s.inner, sets);
        i = s.lastLine;
        continue;
      }
      const tag = TAG.exec(line);
      if (tag) {
        const from = this.lines[i]!.from + tag[0].length;
        const at: TagAt = { line: i, value: { from, to: this.lines[i]!.from + line.trimEnd().length } };
        const value = this.text.slice(at.value.from, at.value.to);
        const kind = tag[1] as "name" | "needs" | "as" | "flow";
        if (kind === "flow" || (kind === "as" && first)) {
          if (first) {
            file.tags[kind] = at;
            if (kind === "flow") file.title = value;
            else file.as = value;
            files();
          } else preamble.push({ line: i, text: line });
          continue;
        }
        tags[kind].push(at);
        own.push({ line: i, last: i });
        continue;
      }
      const variable = VARIABLE.exec(line);
      if (variable) {
        file.variables.push({ name: variable[1]!, value: variable[2]!.trim(), line: i, span: this.lines[i]! });
        files();
        continue;
      }
      if (COMMENT.test(line)) {
        preamble.push({ line: i, text: line });
        continue;
      }
      if (IMPORT.test(line)) {
        this.imports = true;
        files();
        continue;
      }
      const run = RUN.exec(line);
      if (run) {
        file.runs.push({
          request: this.entries++,
          target: line.slice(run[0].length).trimEnd(),
          line: i,
          span: this.lines[i]!,
        });
        files();
        continue;
      }
      request = requestLine(line);
      if (request) break;
      preamble.push({ line: i, text: line });
      // `< setup.js` is a script of its own file.
      if (/^\s*< \s*\S/.test(line)) scripted ??= i;
      else odd ??= i;
    }
    if (odd !== null) {
      const word = this.line(odd).trim();
      this.problem(
        odd,
        KNOWN.has(word) ? tx`Type a path after ${word}` : tx("This line is no request, and it is not sent"),
      );
    }
    for (const at of tags.needs)
      for (const name of namesOf(this.text.slice(at.value.from, at.value.to))) this.needed.push({ name, at });
    if (!request) {
      if (scripted !== null) this.problem(scripted, tx("This script has no request below it"), true);
      if (first) file.head = this.joined(start, end).trim();
      return;
    }
    if (first) {
      ownLine = this.firstOwn(ownLine, i, own);
      file.head = this.joined(start, ownLine - 1).trim();
    }
    this.step(separator, end, i, request, { tags, ownLine, sets, preamble: preamble.filter((p) => p.line >= ownLine) });
  }

  /**
   * Without a `###`, what is above the first request is the file's or the request's: a paragraph
   * that names it, or stands right above it, is the request's.
   */
  private firstOwn(from: number, request: number, own: readonly { line: number }[]): number {
    let at = request;
    while (at > from && this.line(at - 1).trim()) at--;
    const named = own.find((o) => o.line >= from)?.line;
    if (named === undefined || named >= at) return at;
    at = named;
    while (at > from && this.line(at - 1).trim()) at--;
    return at;
  }

  private setsIn(inner: Span, out: HttpStep["sets"]) {
    const code = this.text.slice(inner.from, inner.to);
    for (const m of code.matchAll(SET)) out.push({ name: m[2]!, line: this.lineAt(inner.from + m.index) });
  }

  lineAt(offset: number): number {
    return lineAt(this.lines, offset);
  }

  private step(
    separator: number | null,
    end: number,
    requestAt: number,
    request: NonNullable<ReturnType<typeof requestLine>>,
    above: { tags: StepAt["tags"]; ownLine: number; sets: HttpStep["sets"]; preamble: { text: string }[] },
  ) {
    const { file, lines, text } = this;
    const { tags, sets } = above;
    const base = lines[requestAt]!.from;
    const shift = (s: Span): Span => ({ from: s.from + base, to: s.to + base });
    const url = [shift(request.url)];
    const value = (s: Span) => text.slice(s.from, s.to);
    let written = value(url[0]!);
    let i = requestAt + 1;
    for (; i <= end; i++) {
      const line = this.line(i);
      const t = withoutVersion(line.trim());
      if (!/^[ \t]/.test(line) || !t || INLINE_SCRIPT.test(line)) break;
      if (!/[?&]$/.test(written) && !/^[?&/]/.test(t)) break;
      const from = lines[i]!.from + (line.length - line.trimStart().length);
      url.push({ from, to: from + t.length });
      written += t;
    }
    const lastUrlLine = i - 1;
    const headers: HeaderAt[] = [];
    const scripts: ScriptAt[] = [];
    const handler = () => {
      const s = this.script(i, end);
      if (!s.closed) this.problem(i, tx("This script is not closed: add a line with %}"));
      scripts.push(s);
      return s;
    };
    for (; i <= end; i++) {
      const line = this.line(i);
      if (INLINE_SCRIPT.test(line)) {
        i = (line.trimStart().startsWith("<") ? this.before(i, end, true) : handler()).lastLine;
        continue;
      }
      if (!line.trim()) {
        i++;
        break;
      }
      if (COMMENT.test(line)) continue;
      const colon = line.indexOf(":");
      const name = line.slice(0, Math.max(0, colon)).trim();
      if (!name || /\s/.test(name)) {
        this.problem(i, tx("This is no header. Leave an empty line above the body."));
        continue;
      }
      const from = lines[i]!.from;
      const nameFrom = from + line.indexOf(name);
      const rest = line.slice(colon + 1);
      const valueFrom = from + colon + 1 + (rest.trim() ? rest.length - rest.trimStart().length : 0);
      headers.push({
        line: i,
        name: { from: nameFrom, to: nameFrom + name.length },
        value: { from: valueFrom, to: valueFrom + rest.trim().length },
      });
    }
    const body: Span[] = [];
    const bodyLines: string[] = [];
    const after: string[] = [];
    const aside: string[] = [];
    let open = false;
    let lastLine = requestAt;
    for (let n = i - 1; n > requestAt; n--)
      if (n <= end && this.line(n).trim()) {
        lastLine = n;
        break;
      }
    for (; i <= end; i++) {
      const line = this.line(i);
      if (INLINE_SCRIPT.test(line)) {
        const below = line.trimStart().startsWith("<");
        const s = below ? this.before(i, end, true) : handler();
        if (below) aside.push(this.joined(i, s.lastLine));
        i = s.lastLine;
        lastLine = i;
        open = false;
        continue;
      }
      if (line.trim()) lastLine = i;
      if (/^\s*(?:<>|>>|> )/.test(line)) {
        after.push(line.trim());
        open = false;
        continue;
      }
      bodyLines.push(line);
      if (!line.trim()) continue;
      const from = lines[i]!.from + (line.length - line.trimStart().length);
      const to = lines[i]!.from + line.trimEnd().length;
      if (open) body.at(-1)!.to = to;
      else body.push({ from, to });
      open = true;
    }

    const checks: HttpCheck[] = [];
    const passes: HttpPass[] = [];
    const rest: string[] = [];
    for (const s of scripts) {
      const code = text.slice(s.inner.from, s.inner.to);
      const read = scanScript(code);
      const at = (p: Span): Span => ({ from: p.from + s.inner.from, to: p.to + s.inner.from });
      for (const c of read.checks) {
        const span = at(c.span);
        checks.push({
          ...c.check,
          name: c.name,
          line: this.lineAt(span.from),
          span,
          at: { name: at(c.at.name), condition: at(c.at.condition) },
        });
      }
      for (const p of read.passes) {
        const span = at(p.span);
        passes.push({
          ...p.pass,
          line: this.lineAt(span.from),
          span,
          at: { name: at(p.at.name), value: at(p.at.value) },
        });
      }
      if (read.rest) rest.push(read.rest);
      this.setsIn(s.inner, sets);
    }

    const uses: HttpStep["uses"] = [];
    const reads = (s: Span) => {
      for (const m of value(s).matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)) {
        const from = s.from + m.index;
        uses.push({ name: m[1]!, line: this.lineAt(from), span: { from, to: from + m[0].length } });
      }
    };
    for (const s of url) reads(s);
    for (const h of headers) reads(h.value);
    for (const s of body) reads(s);
    for (const c of checks) for (const name of variablesIn(c.value)) uses.push({ name, line: c.line, span: c.span });

    const last = tags.name.at(-1);
    const id = last ? value(last.value) : null;
    const profile = tags.as.at(-1);
    let title: Span | null = null;
    if (separator !== null) {
      const line = this.line(separator);
      const hashes = /^\s*#+\s*/.exec(line)![0].length;
      const from = lines[separator]!.from + Math.min(hashes, line.length);
      title = { from, to: Math.max(from, lines[separator]!.from + line.trimEnd().length) };
    }
    const method = request.method ? value(shift(request.method)) : "GET";
    const script = rest.join("\n");
    const kept = above.preamble.map((p) => p.text);
    const line = separator ?? 0;
    file.steps.push({
      title: (title && value(title)) || (id ?? `${method} ${written}`),
      id,
      needs: tags.needs.flatMap((t) => namesOf(value(t.value))),
      as: profile ? value(profile.value) : null,
      method,
      url: written,
      headers: headers.map((h) => [value(h.name), value(h.value)]),
      body: bodyLines.join("\n").trim(),
      checks,
      passes,
      script,
      preamble: kept,
      line,
      requestLine: requestAt,
      endLine: end,
      request: this.entries++,
      span: {
        from: lines[separator ?? above.ownLine]!.from,
        to: end + 1 < lines.length ? lines[end + 1]!.from : text.length,
      },
      requestSpan: lines[requestAt]!,
      sets,
      uses,
      after,
      carries: [...kept, ...aside, ...(script ? [script] : []), ...after],
      at: {
        separator,
        title,
        ownLine: above.ownLine,
        tags,
        method: request.method && shift(request.method),
        url,
        lastUrlLine,
        headers,
        body,
        scripts,
        lastLine,
      },
    });
  }
}

/** `a, #b` as names. */
export const namesOf = (text: string): string[] =>
  text
    .split(/[\s,]+/)
    .map((s) => s.replace(/^#+/, ""))
    .filter(Boolean);

/** The line (0-based) `offset` is in. */
export function lineAt(lines: readonly Span[], offset: number): number {
  let low = 0;
  let high = lines.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (lines[mid]!.from <= offset) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** Reads any text; what is no request is left out of `steps` and named in `problems`. */
export const parseHttp = (text: string): HttpFile => new Reader(text).read();

/** Why the form can't show `file`; null when it can. */
export const formProblem = (file: HttpFile): HttpProblem | null => file.problems.find((p) => p.blocks) ?? null;

/** The step at `offset`, -1 above the first one. */
export function stepAt(file: HttpFile, offset: number): number {
  let at = -1;
  for (const [i, s] of file.steps.entries()) {
    if (s.span.from > offset) break;
    at = i;
  }
  return at;
}
