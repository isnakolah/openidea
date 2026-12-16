/**
 * Meaning colours for plain program output (Settings › Tools › Terminal › Colour plain output):
 * error words and labels in red, warnings in amber, success in green, hosts, IPs, ports and
 * numbers in teal, quoted strings in green. SQL in it has the Color Scheme's SQL colours
 * (`sqlTokens`). Shared by the terminal (xterm decorations), the
 * Run, Debug and Python consoles and the agent's command output (styled spans).
 *
 * Only lines without colour of their own are coloured; paths and URLs are left to the link
 * providers. Pure and cheap: one pass of a few regular expressions per line.
 */
import type { Span, SpanStyle } from "./ansi";
import { SQL_TOKEN_VARS, sqlInOutput, type SqlInLine } from "./sqlTokens";

export type OutputColorKind = "error" | "errorLabel" | "warn" | "warnLabel" | "success" | "number" | "host" | "string";

/** `[start, end)` UTF-16 offsets into the line. */
export interface OutputColorRange {
  start: number;
  end: number;
  kind: OutputColorKind;
}

const ERROR_WORDS =
  "errors?|fatal|failed|failures?|exceptions?|panic(?:ked)?|denied|refused|aborted|segmentation fault";
const WARN_WORDS = "warn(?:ings?)?|deprecated|deprecation";
const TLDS =
  "com|net|org|io|dev|app|cloud|ai|co|me|sh|uk|de|fr|eu|us|cn|jp|in|ru|nl|info|biz|edu|gov|mil|local|localdomain|internal|lan|home|test|example|invalid";

/** A rule: a regex whose group 1 is a prefix to skip and group 2 the coloured text; null kind consumes without colour. */
interface Rule {
  re: RegExp;
  kind: OutputColorKind | null | ((text: string) => OutputColorKind | null);
}

const HOST_RE = new RegExp(
  `^(?:localhost|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:${TLDS})|\\d{1,3}(?:\\.\\d{1,3}){3})(?::\\d+)?$`,
);

const RULES: readonly Rule[] = [
  // URLs, paths and `key=/path` values: the link providers own these, and their digits aren't numbers.
  { re: /(^|[\s"'(=[{<,])([a-z][\w+.-]*:\/\/\S+|~?[\w.@-]*\/[\w.@~/+:-]*|[A-Za-z]:\\\S*)/g, kind: null },
  // "0 errors", "no warnings": a count of nothing is not a problem.
  { re: new RegExp(`(^|[^\\w-])((?:0|no) (?:${ERROR_WORDS}|${WARN_WORDS}))(?![\\w-])`, "gi"), kind: null },
  // Labels: `error:`, `FATAL:`, `[WARN]`, and `psql: error:` at the start of a line.
  {
    re: new RegExp(`(^\\s*)((?:[\\w.-]+: )?(?:${ERROR_WORDS}|${WARN_WORDS})(?:\\[[\\w-]+\\])?:)`, "gi"),
    kind: (t) => (new RegExp(`(?:^|\\s)(?:${WARN_WORDS})(?:\\[|:)`, "i").test(t) ? "warnLabel" : "errorLabel"),
  },
  {
    re: new RegExp(
      `(^|[^\\w-])(\\[(?:${ERROR_WORDS}|${WARN_WORDS}|err|crit(?:ical)?|severe)\\]|(?:${ERROR_WORDS}|${WARN_WORDS}):)`,
      "gi",
    ),
    kind: (t) => (new RegExp(`^\\[?(?:${WARN_WORDS})`, "i").test(t) ? "warnLabel" : "errorLabel"),
  },
  // Quoted strings; a quoted host name keeps the host colour.
  {
    re: /(^|[\s(=[{:,])("[^"\n]*"|'[^'\n]*')(?![\w])/g,
    kind: (t) => (HOST_RE.test(t.slice(1, -1)) ? "host" : "string"),
  },
  { re: /(^|[^\w.-])((?:[\w$]+\.)*[\w$]*(?:Exception|Error|Panic))(?![\w])/g, kind: "error" },
  { re: new RegExp(`(^|[^\\w-])(${ERROR_WORDS})(?![\\w-])`, "gi"), kind: "error" },
  { re: new RegExp(`(^|[^\\w-])(${WARN_WORDS})(?![\\w-])`, "gi"), kind: "warn" },
  {
    re: /(^|[^\w-])(success(?:ful(?:ly)?)?|succeeded|passed|PASS(?:ED)?|OK|ok|[✓✔])(?![\w-])/g,
    kind: "success",
  },
  // Hosts (lower-case names with a known top-level domain), IPv4 addresses, `localhost`, with a port.
  {
    re: new RegExp(
      `(^|[^\\w.@-])(localhost(?::\\d+)?|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:${TLDS})(?::\\d+)?|\\d{1,3}(?:\\.\\d{1,3}){3}(?::\\d+)?)(?![\\w.-]*[\\w-])`,
      "g",
    ),
    kind: "host",
  },
  // Times and dates (`12:00:01`, `2026-12-09`): log prefixes, not values worth a colour.
  { re: /(^|[^\w.-])(\d{1,4}(?:[-:/]\d{1,4})+(?:[.,]\d+)?Z?)(?![\w-])/g, kind: null },
  // Numbers with an optional unit: `5432`, `10.4s`, `85%`, `1.2.3`.
  {
    re: /(^|[^\w.-])(\d+(?:[.,]\d+)*(?:%|ms|s|m|h|[kKMGT]i?B|[kKMGT]b?)?)(?![\w-]|\.\d)/g,
    kind: "number",
  },
];

const MAX_LINE = 4000;

/** The coloured ranges of one line of output, sorted and non-overlapping. */
export function classifyOutputLine(text: string): OutputColorRange[] {
  if (!text || text.length > MAX_LINE) return [];
  const taken: { start: number; end: number; kind: OutputColorKind | null }[] = [];
  const free = (start: number, end: number) => taken.every((t) => end <= t.start || start >= t.end);
  for (const { re, kind } of RULES) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const body = m[2] ?? "";
      const start = m.index + (m[1]?.length ?? 0);
      const end = start + body.length;
      // A zero-width or prefix-only match would loop; step past it.
      if (m[0].length === 0) re.lastIndex++;
      else if (body.length > 0) re.lastIndex = end;
      if (body.length === 0 || !free(start, end)) continue;
      taken.push({ start, end, kind: typeof kind === "function" ? kind(body) : kind });
    }
  }
  return taken
    .filter((t): t is OutputColorRange => t.kind !== null)
    .sort((a, b) => a.start - b.start)
    .map(({ start, end, kind }) => ({ start, end, kind }));
}

/** ANSI palette colour name of each kind, for terminals (xterm theme keys) and consoles (`--ansi-*`). */
export const OUTPUT_COLOR_ANSI: Record<OutputColorKind, "red" | "yellow" | "green" | "cyan"> = {
  error: "red",
  errorLabel: "red",
  warn: "yellow",
  warnLabel: "yellow",
  success: "green",
  number: "cyan",
  host: "cyan",
  string: "green",
};

export const isLabel = (kind: OutputColorKind) => kind === "errorLabel" || kind === "warnLabel";

function kindStyle(kind: OutputColorKind): SpanStyle {
  return isLabel(kind)
    ? { fg: `var(--ansi-${OUTPUT_COLOR_ANSI[kind]})`, bold: true }
    : { fg: `var(--ansi-${OUTPUT_COLOR_ANSI[kind]})` };
}

const coloured = (s: SpanStyle) => !!(s.fg || s.bg);

interface StyledRange {
  start: number;
  end: number;
  style: SpanStyle;
}

/** The coloured ranges of a line: its SQL's, and the meaning colours of the text around it. */
function styledRanges(text: string, sql: SqlInLine | null): StyledRange[] {
  const styled = (r: OutputColorRange, offset = 0): StyledRange => ({
    start: r.start + offset,
    end: r.end + offset,
    style: kindStyle(r.kind),
  });
  if (!sql) return classifyOutputLine(text).map((r) => styled(r));
  return [
    ...classifyOutputLine(text.slice(0, sql.from)).map((r) => styled(r)),
    ...sql.ranges.map((r) => ({ start: r.start, end: r.end, style: { fg: `var(${SQL_TOKEN_VARS[r.kind]})` } })),
    ...classifyOutputLine(text.slice(sql.to)).map((r) => styled(r, sql.to)),
  ];
}

/**
 * `spans` with meaning colours laid over each line that has no colour of its own. Lines are
 * separated by `\n` inside the spans' text; a line with any coloured span is left as it is.
 * A console that renders one line at a time passes that line's `sql` (`sqlInOutput`), since a
 * statement runs over several; without it, the lines of `spans` are all the output there is.
 */
export function colorPlainSpans(spans: readonly Span[], sql?: SqlInLine | null): Span[] {
  const out: Span[] = [];
  let line: Span[] = [];
  const lines =
    sql === undefined
      ? spans
          .map((s) => s.text)
          .join("")
          .split("\n")
      : null;
  let index = 0;
  const flush = () => {
    if (line.length === 0) return;
    if (line.some(coloured)) out.push(...line);
    else out.push(...colorLine(line, lines ? sqlInOutput(index, (i) => lines[i]) : (sql ?? null)));
    line = [];
  };
  for (const span of spans) {
    const parts = span.text.split("\n");
    parts.forEach((part, i) => {
      if (i > 0) {
        flush();
        index++;
        out.push({ ...span, text: "\n" });
      }
      if (part) line.push({ ...span, text: part });
    });
  }
  flush();
  return out;
}

function colorLine(line: readonly Span[], sql: SqlInLine | null): Span[] {
  const text = line.map((s) => s.text).join("");
  const ranges = styledRanges(text, sql);
  if (ranges.length === 0) return [...line];
  const out: Span[] = [];
  let pos = 0;
  let ri = 0;
  for (const span of line) {
    let offset = 0;
    while (offset < span.text.length) {
      const abs = pos + offset;
      while (ri < ranges.length && ranges[ri]!.end <= abs) ri++;
      const range = ranges[ri];
      let take = span.text.length - offset;
      let style: SpanStyle | undefined;
      if (range && range.start <= abs) {
        style = range.style;
        take = Math.min(take, range.end - abs);
      } else if (range) take = Math.min(take, range.start - abs);
      const piece = span.text.slice(offset, offset + take);
      out.push(style ? { ...span, ...style, text: piece } : { ...span, text: piece });
      offset += take;
    }
    pos += span.text.length;
  }
  return out;
}

/** Plain text as spans with meaning colours (agent command output without escapes). */
export function colorPlainText(text: string): Span[] {
  return colorPlainSpans([{ text }]);
}
