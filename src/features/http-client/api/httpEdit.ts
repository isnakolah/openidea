/**
 * Changing one thing in a `.http` file: each function returns the smallest edits for it, against
 * the text of the file it was given. Nothing here prints a file or a step again, so comments, blank
 * lines, line ends and lines the form doesn't know stay as they are. Pure.
 */
import { ChangeSet } from "@codemirror/state";
import { tx } from "@/platform/i18n";
import {
  checkLabel,
  condition,
  oneName,
  printPass,
  printStep,
  readScript,
  subjectExpression,
  type Check,
  type FlowStep,
  type PassOn,
} from "./flowParts";
import {
  lineAt,
  parseHttp,
  requestLine,
  type HttpCheck,
  type HttpFile,
  type HttpPass,
  type HttpStep,
  type Span,
} from "./httpFile";

export interface TextEdit {
  from: number;
  to: number;
  insert: string;
}

/** In order, not overlapping. `null`: it can't be written in this format (`whyNot`). */
export type Edits = TextEdit[] | null;

export function applyEdits(text: string, edits: readonly TextEdit[]): string {
  let out = "";
  let at = 0;
  for (const e of edits) {
    out += text.slice(at, e.from) + e.insert;
    at = e.to;
  }
  return out + text.slice(at);
}

/** Edits made one after the other, each against the text the one before left, as edits of the first text. */
class Chain {
  private changes: ChangeSet;
  constructor(public file: HttpFile) {
    this.changes = ChangeSet.empty(file.text.length);
  }
  do(edits: readonly TextEdit[]): void {
    if (!edits.length) return;
    // As strings: CodeMirror would take a `\r\n` for one line break.
    this.changes = this.changes.compose(changesOf(edits, this.file.text.length));
    this.file = parseHttp(applyEdits(this.file.text, edits));
  }
  edits(before: string): TextEdit[] {
    const out: TextEdit[] = [];
    this.changes.iterChanges((from, to, start, end) => {
      const insert = this.file.text.slice(start, end);
      if (before.slice(from, to) !== insert) out.push({ from, to, insert });
    });
    return out;
  }
}

/** The lengths are what counts: the text is read from the result. */
const changesOf = (edits: readonly TextEdit[], length: number) =>
  ChangeSet.of(
    edits.map((e) => ({ from: e.from, to: e.to, insert: "x".repeat(e.insert.length) })),
    length,
  );

// ---------------------------------------------------------------------------
// Lines

const lineTo = (file: HttpFile, line: number) => file.lines[line]!.to;
const nextLine = (file: HttpFile, line: number) => file.lines[line + 1]?.from ?? file.text.length;
const isBlank = (file: HttpFile, line: number) => {
  const l = file.lines[line];
  return !!l && !file.text.slice(l.from, l.to).trim();
};

/** Takes lines `first` to `last` out, with their line break. */
function dropLines(file: HttpFile, first: number, last: number): TextEdit {
  const end = nextLine(file, last);
  const from = last + 1 < file.lines.length || first === 0 ? file.lines[first]!.from : lineTo(file, first - 1);
  return { from, to: end, insert: "" };
}

const below = (file: HttpFile, line: number, lines: readonly string[]): TextEdit => {
  const at = lineTo(file, line);
  return { from: at, to: at, insert: lines.map((l) => file.eol + l).join("") };
};

const put = (span: Span, insert: string): TextEdit => ({ from: span.from, to: span.to, insert });

const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, " ").trim();

/** The part of `span` that differs from `insert`: the caret and the marks beside it stay. */
function differing(file: HttpFile, span: Span, insert: string): TextEdit[] {
  const old = file.text.slice(span.from, span.to);
  if (old === insert) return [];
  const most = Math.min(old.length, insert.length);
  let head = 0;
  while (head < most && old[head] === insert[head]) head++;
  let tail = 0;
  while (tail < most - head && old[old.length - 1 - tail] === insert[insert.length - 1 - tail]) tail++;
  return [{ from: span.from + head, to: span.to - tail, insert: insert.slice(head, insert.length - tail) }];
}

// ---------------------------------------------------------------------------
// What can't be written

const DIRECTIVE = /^\s*(?:###|>>|<>|>\s|[<>]\s+\{%)/;

/** Why a request can't be written with these values, in a sentence; null when it can. */
export function whyNot(next: Pick<FlowStep, "url" | "headers" | "body">): string | null {
  if (!next.url.trim()) return tx("A request needs a path.");
  if (next.headers.some(([name]) => !/^[^\s:#/][^\s:]*$/.test(name.trim())))
    return tx("A header name has no spaces and no colon.");
  const line = next.body.split(/\r?\n/).find((l) => DIRECTIVE.test(l));
  if (line === undefined) return null;
  const mark = /^\s*(?:###|>>|<>|[<>]\s*(?:\{%)?)/.exec(line)![0].trim();
  return tx`A line of the body can't start with ${mark}: it would end the body there.`;
}

/** The form can show the check after it was written. */
const readable = (c: Check) => readScript(testOf(c, false)).checks.length === 1;

const testOf = (c: Check, long: boolean) => {
  const name = JSON.stringify(checkLabel(c));
  return long
    ? `client.test(${name}, function () {\n  client.assert(${condition(c)});\n});`
    : `client.test(${name}, () => client.assert(${condition(c)}));`;
};

// ---------------------------------------------------------------------------
// One field of a step

type Change = (file: HttpFile, step: HttpStep) => Edits;

/** A `###` for a first request that has none, so that it can have a title or a sign-in of its own. */
function separated(chain: Chain, at: number, title = ""): void {
  const step = chain.file.steps[at]!;
  if (step.at.separator !== null) return;
  const from = chain.file.lines[step.at.ownLine]!.from;
  chain.do([{ from, to: from, insert: `### ${title}`.trimEnd() + chain.file.eol }]);
}

function writeTitle(file: HttpFile, step: HttpStep, title: string): TextEdit[] {
  const { from, to } = step.at.title!;
  const text = oneLine(title);
  return [put({ from, to }, text && file.text[from - 1] === "#" ? ` ${text}` : text)];
}

const ORDER = ["name", "needs", "as"] as const;

/** `# @name`, `# @needs` or `# @as`; an empty value takes it out. */
const writeTag =
  (tag: (typeof ORDER)[number], value: string): Change =>
  (file, step) => {
    const { tags, separator, ownLine } = step.at;
    const own = tags[tag];
    const text = oneLine(value);
    if (own.length) {
      const [first, ...more] = tag === "needs" ? own : [own.at(-1)!, ...own.slice(0, -1)];
      const extra = tag === "needs" || !text ? more.map((t) => dropLines(file, t.line, t.line)) : [];
      const main = text ? put(first!.value, text) : dropLines(file, first!.line, first!.line);
      return [main, ...extra].sort((a, b) => a.from - b.from);
    }
    if (!text) return [];
    const line = `# @${tag} ${text}`;
    const before = ORDER.slice(0, ORDER.indexOf(tag)).flatMap((t) => tags[t].map((x) => x.line));
    const after = before.length ? Math.max(...before) : separator;
    if (after !== null) return [below(file, after, [line])];
    const from = file.lines[ownLine]!.from;
    return [{ from, to: from, insert: line + file.eol }];
  };

const writeMethod =
  (method: string): Change =>
  (file, step) => {
    if (requestLine(`${method} /`)?.method == null) return null;
    if (step.at.method) return differing(file, step.at.method, method);
    const at = step.at.url[0]!.from;
    return [{ from: at, to: at, insert: `${method} ` }];
  };

/** An address on several lines keeps them: only the pieces the change touches are written. */
const writeUrl =
  (url: string): Change =>
  (file, step) => {
    const next = oneLine(url);
    if (!next) return null;
    const pieces = step.at.url;
    const [edit] = differing({ ...file, text: step.url }, { from: 0, to: step.url.length }, next);
    if (!edit) return [];
    let start = 0;
    let from = -1;
    let to = -1;
    for (const p of pieces) {
      const length = p.to - p.from;
      if (from < 0 && edit.from <= start + length) from = p.from + edit.from - start;
      if (to < 0 && edit.to <= start + length) to = p.from + edit.to - start;
      start += length;
    }
    const small = { from, to: Math.max(from, to), insert: edit.insert };
    if (
      parseHttp(applyEdits(file.text, [small])).steps.some((s) => s.requestLine === step.requestLine && s.url === next)
    )
      return [small];
    return [{ from: pieces[0]!.from, to: pieces.at(-1)!.to, insert: next }];
  };

/** Old and new lists as: kept at the front, replaced in the middle, kept at the end. */
function middle<A, B>(before: readonly A[], after: readonly B[], same: (a: A, b: B) => boolean) {
  const most = Math.min(before.length, after.length);
  let head = 0;
  while (head < most && same(before[head]!, after[head]!)) head++;
  let tail = 0;
  while (tail < most - head && same(before[before.length - 1 - tail]!, after[after.length - 1 - tail]!)) tail++;
  return { head, old: before.slice(head, before.length - tail), now: after.slice(head, after.length - tail) };
}

const writeHeaders =
  (headers: readonly (readonly [string, string])[]): Change =>
  (file, step) => {
    const { head, old, now } = middle(step.headers, headers, (a, b) => a[0] === b[0] && a[1] === b[1]);
    const at = step.at.headers;
    const edits: TextEdit[] = [];
    const both = Math.min(old.length, now.length);
    for (let i = 0; i < both; i++) {
      const h = at[head + i]!;
      const [name, value] = now[i]!.map(oneLine) as [string, string];
      edits.push(...differing(file, h.name, name));
      const spaced = h.value.from === h.value.to && file.text[h.value.from - 1] === ":" && value ? ` ${value}` : value;
      edits.push(...differing(file, h.value, spaced));
    }
    for (let i = both; i < old.length; i++) edits.push(dropLines(file, at[head + i]!.line, at[head + i]!.line));
    const added = now.slice(both).map(([k, v]) => `${oneLine(k)}: ${oneLine(v)}`.trimEnd());
    if (added.length) {
      const last = at[head + both - 1]?.line ?? step.at.lastUrlLine;
      edits.push(below(file, last, added));
    }
    return edits.sort((a, b) => a.from - b.from);
  };

const writeBody =
  (body: string): Change =>
  (file, step) => {
    const text = body.trim().replace(/\r?\n/g, file.eol);
    const [first, ...more] = step.at.body;
    const { headers, lastUrlLine } = step.at;
    const above = headers.at(-1)?.line ?? lastUrlLine;
    const lineOf = (offset: number) => lineIn(file, offset);
    if (!first) return text ? [below(file, lastHead(file, step, above), ["", text])] : [];
    const drop = (s: Span) => {
      let last = lineOf(s.to);
      const next = last + 1;
      // The blank line below goes too, unless it is all that is left between this and what follows.
      if (next < step.endLine && isBlank(file, next)) last = next;
      return dropLines(file, lineOf(s.from), last);
    };
    if (text) return [...differing(file, first, text), ...more.map(drop)];
    return [first, ...more].map(drop);
  };

/** The last line of the headers, comments among them included. */
function lastHead(file: HttpFile, step: HttpStep, above: number): number {
  let line = above;
  while (line < step.at.lastLine && !isBlank(file, line + 1) && !step.at.scripts.some((s) => s.firstLine === line + 1))
    line++;
  return line;
}

const lineIn = (file: HttpFile, offset: number) => lineAt(file.lines, offset);

/** Statements at the end of the request's last handler, or in one of their own. */
function addStatements(file: HttpFile, step: HttpStep, statements: readonly string[]): Edits {
  const { eol, text } = file;
  const code = statements.join("\n").replace(/\n/g, eol);
  const script = step.at.scripts.at(-1);
  if (!script) return [below(file, step.at.lastLine, ["", "> {%", code, "%}"])];
  if (!script.closed) return null;
  const { from, to } = script.inner;
  const inner = text.slice(from, to);
  const line = inner.lastIndexOf("\n") + 1;
  // `%}` on a line of its own: the statement goes on the line before it.
  if (line > 0 && !inner.slice(line).trim()) return [{ from: from + line, to: from + line, insert: code + eol }];
  return [{ from: to, to, insert: eol + code + eol }];
}

/** Takes a statement out, with its line when nothing else is on it, and its script when that is then empty. */
function dropStatement(file: HttpFile, step: HttpStep, span: Span): TextEdit {
  const { text } = file;
  const script = step.at.scripts.find((s) => span.from >= s.inner.from && span.to <= s.inner.to);
  if (script?.closed && !(text.slice(script.inner.from, span.from) + text.slice(span.to, script.inner.to)).trim()) {
    let first = script.firstLine;
    // The blank line above was its gap to the request, unless something else follows it.
    if (script.lastLine === step.endLine || isBlank(file, script.lastLine + 1))
      while (first - 1 > step.at.lastUrlLine && isBlank(file, first - 1)) first--;
    const last = text.slice(script.inner.to + 2, lineTo(file, script.lastLine)).trim();
    if (!last) return dropLines(file, first, script.lastLine);
  }
  const [a, b] = [lineIn(file, span.from), lineIn(file, span.to)];
  const alone = !text.slice(file.lines[a]!.from, span.from).trim() && !text.slice(span.to, lineTo(file, b)).trim();
  if (alone) return dropLines(file, a, b);
  return { ...span, insert: "" };
}

const sameCheck = (a: Check, b: Check) => a.subject === b.subject && a.op === b.op && a.value === b.value;
const samePass = (a: PassOn, b: PassOn) => a.from === b.from && a.name === b.name;

/** Statements of one kind: changed in place, taken out, or added after the one before. */
function writeList<T extends { span: Span }, N>(
  chain: Chain,
  at: number,
  list: (s: HttpStep) => readonly T[],
  next: readonly N[],
  how: {
    same: (a: T, b: N) => boolean;
    change: (file: HttpFile, old: T, now: N) => TextEdit[];
    print: (now: N) => string;
  },
): boolean {
  const step = () => chain.file.steps[at]!;
  const { head, old, now } = middle(list(step()), next, how.same);
  const both = Math.min(old.length, now.length);
  if (both)
    chain.do(
      now
        .slice(0, both)
        .flatMap((n, i) => how.change(chain.file, old[i]!, n))
        .sort((a, b) => a.from - b.from),
    );
  for (let i = old.length; i > both; i--)
    chain.do([dropStatement(chain.file, step(), list(step())[head + i - 1]!.span)]);
  const added = now.slice(both).map(how.print);
  if (!added.length) return true;
  const { file } = chain;
  const before = list(step())[head + both - 1];
  if (before) {
    const line = file.lines[lineIn(file, before.span.from)]!.from;
    const indent = /^[ \t]*/.exec(file.text.slice(line, before.span.from))![0];
    const code = added.map((s) => s.replace(/^/gm, indent)).join("\n");
    chain.do([{ from: before.span.to, to: before.span.to, insert: file.eol + code.replace(/\n/g, file.eol) }]);
    return true;
  }
  const first = list(step())[0];
  if (first) {
    const code = added.join("\n").replace(/\n/g, file.eol);
    chain.do([{ from: first.span.from, to: first.span.from, insert: code + file.eol }]);
    return true;
  }
  const edits = addStatements(file, step(), added);
  if (edits) chain.do(edits);
  return edits !== null;
}

/** New checks look like the ones the file has. */
const writtenLong = (file: HttpFile) => {
  const [first] = file.steps.flatMap((s) => s.checks);
  return !!first && /\bfunction\b/.test(file.text.slice(first.at.name.to, first.at.condition.from));
};

const changeCheck = (file: HttpFile, old: HttpCheck, now: Check): TextEdit[] => [
  // A name written by hand stays.
  ...(old.name === checkLabel(old) ? [put(old.at.name, JSON.stringify(checkLabel(now)))] : []),
  ...differing(file, old.at.condition, condition(now)),
];

// ---------------------------------------------------------------------------
// A step

const sameNames = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((n, i) => n === b[i]);
const sameHeaders = (a: FlowStep["headers"], b: FlowStep["headers"]) =>
  a.length === b.length && a.every(([k, v], i) => k === b[i]![0] && v === b[i]![1]);

/** Writes whatever differs between step `at` and `next`; scripts and comments the form doesn't show stay. */
export function changeStep(file: HttpFile, at: number, next: FlowStep): Edits {
  const old = file.steps[at];
  if (!old) return null;
  const chain = new Chain(file);
  const step = () => chain.file.steps[at]!;
  const write = (change: Change): boolean => {
    const edits = change(chain.file, step());
    if (edits) chain.do(edits);
    return edits !== null;
  };
  if (next.title !== old.title) {
    separated(chain, at, oneLine(next.title));
    chain.do(writeTitle(chain.file, step(), next.title));
  }
  if (next.as !== old.as && next.as) separated(chain, at);
  if (next.id !== old.id) write(writeTag("name", next.id ?? ""));
  if (!sameNames(next.needs, old.needs)) write(writeTag("needs", next.needs.join(", ")));
  if (next.as !== old.as) write(writeTag("as", next.as ?? ""));
  if (next.method !== old.method && !write(writeMethod(next.method))) return null;
  const headers = next.headers.filter(([k, v]) => k.trim() || v.trim());
  const body = next.body.trim();
  if (next.url !== old.url || !sameHeaders(headers, old.headers) || body !== old.body) {
    if (whyNot({ url: next.url, headers, body: body === old.body ? "" : body })) return null;
    if (next.url !== old.url && !write(writeUrl(next.url))) return null;
    if (!sameHeaders(headers, old.headers)) write(writeHeaders(headers));
    if (body !== old.body) write(writeBody(body));
  }
  const checks = next.checks.map((c) => ({ ...c, subject: oneName(c.subject) }));
  if (checks.length !== old.checks.length || !checks.every((c, i) => sameCheck(old.checks[i]!, c))) {
    if (!checks.every((c) => old.checks.some((o) => sameCheck(o, c)) || readable(c))) return null;
    const long = writtenLong(file);
    if (
      !writeList(chain, at, (s) => s.checks, checks, {
        same: sameCheck,
        change: changeCheck,
        print: (c) => testOf(c, long),
      })
    )
      return null;
  }
  if (next.passes.length !== old.passes.length || !next.passes.every((p, i) => samePass(old.passes[i]!, p))) {
    if (!next.passes.every((p) => p.name && !/["'\\\s]/.test(p.name) && p.from.trim())) return null;
    const ok = writeList(chain, at, (s) => s.passes, next.passes, {
      same: (o: HttpPass, now) => samePass(o, now),
      change: (f, o, now) => [
        ...(o.name === now.name ? [] : [put(o.at.name, JSON.stringify(now.name))]),
        ...(o.from === now.from ? [] : differing(f, o.at.value, subjectExpression(now.from))),
      ],
      print: printPass,
    });
    if (!ok) return null;
  }
  // Whatever was typed, the file has the same requests afterwards, and this one says what was asked.
  const now = step();
  const kept =
    chain.file.steps.length === file.steps.length &&
    now.method === next.method &&
    now.url === oneLine(next.url) &&
    now.body === body.replace(/\r\n/g, "\n") &&
    now.headers.length === headers.length &&
    now.checks.length === checks.length &&
    now.passes.length === next.passes.length;
  return kept ? chain.edits(file.text) : null;
}

const changed = (file: HttpFile, at: number, by: (s: HttpStep) => Partial<FlowStep>): Edits => {
  const step = file.steps[at];
  return step ? changeStep(file, at, { ...step, ...by(step) }) : null;
};

export const setMethod = (file: HttpFile, at: number, method: string) => changed(file, at, () => ({ method }));
export const setUrl = (file: HttpFile, at: number, url: string) => changed(file, at, () => ({ url }));
export const setBody = (file: HttpFile, at: number, body: string) => changed(file, at, () => ({ body }));

/** `null` takes the header out; one that isn't there is added. */
export const setHeader = (file: HttpFile, at: number, name: string, value: string | null) =>
  changed(file, at, ({ headers }) => {
    const i = headers.findIndex(([k]) => k.toLowerCase() === name.trim().toLowerCase());
    if (value === null) return { headers: headers.filter((_, n) => n !== i) };
    return { headers: i < 0 ? [...headers, [name, value]] : headers.with(i, [headers[i]![0], value]) };
  });

export const addCheck = (file: HttpFile, at: number, check: Check) =>
  changed(file, at, (s) => ({ checks: [...s.checks, check] }));
export const removeCheck = (file: HttpFile, at: number, index: number) =>
  changed(file, at, (s) => ({ checks: s.checks.filter((_, i) => i !== index) }));
export const addPass = (file: HttpFile, at: number, pass: PassOn) =>
  changed(file, at, (s) => ({ passes: [...s.passes, pass] }));
export const removePass = (file: HttpFile, at: number, index: number) =>
  changed(file, at, (s) => ({ passes: s.passes.filter((_, i) => i !== index) }));

// ---------------------------------------------------------------------------
// Steps of a file

const lines = (file: HttpFile, step: FlowStep) => printStep(step).replace(/\r?\n/g, file.eol);

/** Text before step `index`, at the end when there is none; `text` starts with its `###`. */
function insertText(file: HttpFile, index: number, text: string): TextEdit[] {
  const { eol } = file;
  const next = file.steps[index];
  if (next) {
    const { separator, ownLine } = next.at;
    const at = file.lines[separator ?? ownLine]!.from;
    return [{ from: at, to: at, insert: text + eol + eol + (separator === null ? `###${eol}` : "") }];
  }
  let end = file.lines.length - 1;
  while (end > 0 && isBlank(file, end)) end--;
  // An empty `###` closes many files: the step goes before it.
  const closing = /^\s*#{3,}\s*$/.test(file.text.slice(file.lines[end]!.from, file.lines[end]!.to));
  if (closing && end > (file.steps.at(-1)?.at.lastLine ?? -1)) {
    const at = file.lines[end]!.from;
    return [{ from: at, to: at, insert: text + eol + eol }];
  }
  if (isBlank(file, end)) return [{ from: file.lines[end]!.from, to: file.text.length, insert: text + eol }];
  // The last line break, or its absence, stays; blank lines at the end become the gap.
  const blank = file.lines.length - 1 - end;
  const at = file.text.length;
  if (blank === 0) return [{ from: at, to: at, insert: eol + eol + text }];
  return [{ from: at, to: at, insert: (blank === 1 ? eol : "") + text + eol }];
}

export const insertAt = (file: HttpFile, index: number, step: FlowStep): TextEdit[] =>
  insertText(file, index, lines(file, step));

/** A step after step `after`; at the end without it, before the first for -1. */
export function addStep(file: HttpFile, step: FlowStep, after = file.steps.length - 1): Edits {
  const body = whyNot(step);
  return body ? null : insertAt(file, after + 1, step);
}

/** The lines that are the step's: `run` and `@name = …` lines above its request stay in the file. */
function ownText(step: HttpStep): { first: number; last: number; separated: boolean } {
  const { separator, ownLine } = step.at;
  const whole = separator !== null && ownLine === separator + 1;
  return { first: whole ? separator : ownLine, last: step.endLine, separated: whole };
}

export function removeStep(file: HttpFile, at: number): TextEdit[] {
  const step = file.steps[at];
  if (!step) return [];
  const { first, last } = ownText(step);
  if (last + 1 < file.lines.length) return [dropLines(file, first, last)];
  // The last one: the blank lines above it were the gap to it.
  let from = first;
  while (from > 0 && isBlank(file, from - 1)) from--;
  if (from === 0) return [{ from: file.lines[0]!.from, to: file.text.length, insert: "" }];
  const end = isBlank(file, file.lines.length - 1) ? file.eol : "";
  return [{ from: lineTo(file, from - 1), to: file.text.length, insert: end }];
}

/** Step `from` to where step `to` is, its text as it was written. */
export function moveStepTo(file: HttpFile, from: number, to: number): TextEdit[] {
  const step = file.steps[from];
  if (!step || !file.steps[to] || from === to) return [];
  const own = ownText(step);
  let last = own.last;
  while (last > own.first && isBlank(file, last)) last--;
  const text = file.text.slice(file.lines[own.first]!.from, lineTo(file, last));
  const chain = new Chain(file);
  chain.do(removeStep(file, from));
  chain.do(insertText(chain.file, to, own.separated ? text : `###${file.eol}${text}`));
  return chain.edits(file.text);
}

/** A step written anew, for a change the form can't make: its scripts or comments are others. */
export function rewriteStep(file: HttpFile, at: number, next: FlowStep): TextEdit[] {
  const step = file.steps[at]!;
  const { first } = ownText(step);
  return [{ from: file.lines[first]!.from, to: lineTo(file, step.at.lastLine), insert: lines(file, next) }];
}

// ---------------------------------------------------------------------------
// The file

/** The flow's name and sign-in, as lines on top; null takes one out, undefined leaves it. */
export function setFlow(file: HttpFile, head: { title?: string | null; as?: string | null }): TextEdit[] {
  const chain = new Chain(file);
  for (const [tag, value] of [
    ["flow", head.title],
    ["as", head.as],
  ] as const) {
    if (value === undefined) continue;
    const { file: now } = chain;
    const at = now.tags[tag];
    const text = oneLine(value ?? "");
    if (at) chain.do([text ? put(at.value, text) : dropLines(now, at.line, at.line)]);
    else if (text) {
      const line = `# @${tag} ${text}`;
      const flow = tag === "as" ? now.tags.flow : null;
      const from = now.lines[0]!.from;
      const gap = isBlank(now, 0) && now.lines.length > 1 ? "" : now.eol;
      chain.do([flow ? below(now, flow.line, [line]) : { from, to: from, insert: line + now.eol + gap }]);
    }
  }
  return chain.edits(file.text);
}

/** "Make a Flow": the file gets a name on top, and nothing else changes. */
export const makeFlow = (file: HttpFile, title: string): TextEdit[] => setFlow(file, { title });
