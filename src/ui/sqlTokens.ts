/**
 * SQL wherever it is shown: the Run, Debug and Python consoles, the terminal, an agent's command
 * output, a request's queries, and the table / column / parameter roles in the SQL editor.
 * The colours are the Color Scheme's own (Settings › Editor › Color Scheme › SQL), so every
 * place follows the scheme.
 *
 * Output has no grammar around its SQL: `sqlInOutput` finds a statement's first line, follows
 * the lines that can only continue it, and leaves ordinary sentences alone.
 */

export type SqlTokenKind = "keyword" | "string" | "number" | "table" | "column" | "parameter" | "comment";

/** `[start, end)` UTF-16 offsets into the line. */
export interface SqlTokenRange {
  start: number;
  end: number;
  kind: SqlTokenKind;
}

/** The scheme variable of each kind. */
export const SQL_TOKEN_VARS: Record<SqlTokenKind, string> = {
  keyword: "--syn-sql-keyword",
  string: "--syn-sql-string",
  number: "--syn-sql-number",
  table: "--syn-sql-table",
  column: "--syn-sql-column",
  parameter: "--syn-sql-parameter",
  comment: "--syn-sql-comment",
};

const words = (text: string) => new Set(text.split(" "));

const KEYWORDS = words(
  "ADD ALL ALTER ANALYZE AND ANY AS ASC BEGIN BETWEEN BY CASCADE CASE CAST CHECK COLLATE COLUMN COMMIT CONFLICT " +
    "CONSTRAINT CREATE CROSS CURRENT_DATE CURRENT_TIMESTAMP DATABASE DECLARE DEFAULT DELETE DESC DISTINCT DO DROP ELSE " +
    "END ESCAPE EXCEPT EXEC EXISTS EXPLAIN FALSE FETCH FILTER FIRST FOR FOREIGN FROM FULL FUNCTION GO GRANT GROUP " +
    "HAVING IF ILIKE IN INDEX INNER INSERT INTERSECT INTERVAL INTO IS JOIN KEY LAST LATERAL LEFT LIKE LIMIT LOCK " +
    "LOCKED MATCHED MERGE MODIFY NATURAL NEXT NOT NOTHING NOWAIT NULL NULLS OF OFFSET ON ONLY OR ORDER OUTER OUTPUT " +
    "OVER PARTITION PRIMARY PROCEDURE RECURSIVE REFERENCES RELEASE RENAME REPLACE RETURNING RIGHT ROLLBACK ROW ROWS " +
    "SAVEPOINT SCHEMA SELECT SEQUENCE SET SHARE SKIP START TABLE TEMPORARY THEN TO TOP TRANSACTION TRIGGER TRUE " +
    "TRUNCATE UNION UNIQUE UPDATE USING VACUUM VALUES VIEW WHEN WHERE WINDOW WITH WITHIN",
);

/** Keywords a table name follows. */
const BEFORE_TABLE = words("FROM JOIN INTO UPDATE TABLE TRUNCATE");
/** Keywords that end a list of tables (`FROM a, b WHERE`). */
const LIST_GOES_ON = words("AS ONLY LATERAL");

/** What a line leaves open for the next one. */
export interface SqlState {
  /** Inside a block comment or a string that spans lines: the text that closes it. */
  open: "*/" | "'" | null;
  /** The next name is a table's. */
  table: boolean;
  /** In a list of tables: a comma is followed by another one. */
  list: boolean;
  /** Parentheses left open. */
  depth: number;
  /** The depths a query stands at in place of a table: the list of tables goes on after it. */
  derived: readonly number[];
  /** The line can't be the statement's last: it ends in a keyword, a comma or an operator. */
  unfinished: boolean;
  /** The statement ended with `;`, at this offset of the line. */
  endedAt: number | null;
}

export const SQL_START: SqlState = {
  open: null,
  table: false,
  list: false,
  depth: 0,
  derived: [],
  unfinished: false,
  endedAt: null,
};

// Comment, string, quoted name, bracketed name (not `[]` / `[1]`), parameter, `::`, number, word, punctuation.
const TOKEN =
  /(--[^\n]*)|(\/\*)|(')|("(?:[^"]|"")*"|`[^`]*`|\[[A-Za-z_][^\]\n]*\])|([@:$][A-Za-z_]\w*|\$\d+|\?\d*|%\(\w+\)s|%s)|(::)|(\d+(?:\.\d+)?(?![\w.]))|([A-Za-z_][\w$]*)|([.,;()]|[=<>!+*/%|-]+)/g;

function closeOf(text: string, from: number, open: "*/" | "'"): number {
  if (open === "*/") {
    const at = text.indexOf("*/", from);
    return at < 0 ? -1 : at + 2;
  }
  for (let i = from; i < text.length; i++) {
    if (text[i] !== "'") continue;
    if (text[i + 1] === "'") i++;
    else return i + 1;
  }
  return -1;
}

/** The coloured ranges of one line of SQL (or of a whole statement), and what it leaves open. */
export function sqlTokens(text: string, from = 0, before: SqlState = SQL_START): [SqlTokenRange[], SqlState] {
  const ranges: SqlTokenRange[] = [];
  const s: SqlState = { ...before, endedAt: null, unfinished: false };
  let at = from;
  if (s.open) {
    const end = closeOf(text, at, s.open);
    const kind = s.open === "'" ? "string" : "comment";
    ranges.push({ start: at, end: end < 0 ? text.length : end, kind });
    if (end < 0) return [ranges, s];
    s.open = null;
    at = end;
  }
  // The text before the last token, to tell `t."Id"` from `"Id"`.
  let dotted = false;
  TOKEN.lastIndex = at;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    const start = m.index;
    const [whole, comment, block, quote, quotedName, parameter, , number, word, punctuation] = m;
    const push = (kind: SqlTokenKind, end = start + whole.length) => ranges.push({ start, end, kind });
    const wasDotted = dotted;
    dotted = false;
    if (comment !== undefined) {
      push("comment");
      continue;
    }
    if (block !== undefined || quote !== undefined) {
      const open = block !== undefined ? "*/" : "'";
      const end = closeOf(text, start + whole.length, open);
      push(open === "'" ? "string" : "comment", end < 0 ? text.length : end);
      if (end < 0) {
        s.open = open;
        return [ranges, s];
      }
      TOKEN.lastIndex = end;
      if (open === "'") s.unfinished = false;
      continue;
    }
    s.unfinished = false;
    if (quotedName !== undefined || word !== undefined) {
      const upper = word?.toUpperCase();
      if (upper && !wasDotted && KEYWORDS.has(upper)) {
        push("keyword");
        s.unfinished = true;
        if (BEFORE_TABLE.has(upper)) [s.table, s.list] = [true, true];
        else if (!LIST_GOES_ON.has(upper)) [s.table, s.list] = [false, false];
        continue;
      }
      // `public."Todo"`: the last part names the table.
      const qualifies = /^\s*\./.test(text.slice(start + whole.length, start + whole.length + 8));
      if (s.table) {
        push("table");
        if (!qualifies) s.table = false;
      }
      // A quoted name beside a table is its alias, plain like `t`.
      else if (!qualifies && (wasDotted || (quotedName !== undefined && !s.list))) push("column");
      continue;
    }
    if (parameter !== undefined) push("parameter");
    else if (number !== undefined) push("number");
    else if (punctuation === ".") dotted = true;
    else if (punctuation === ",") {
      s.unfinished = true;
      if (s.list) s.table = true;
    } else if (punctuation === "(") {
      if (s.table) s.derived = [...s.derived, s.depth];
      s.depth++;
      // A derived table, or the columns of `INSERT INTO t (…)`.
      [s.table, s.list] = [false, false];
      s.unfinished = true;
    } else if (punctuation === ")") {
      s.depth = Math.max(0, s.depth - 1);
      s.list = s.derived.at(-1) === s.depth;
      s.table = false;
      if (s.list) s.derived = s.derived.slice(0, -1);
    } else if (punctuation === ";") {
      s.endedAt = start + 1;
      [s.depth, s.derived, s.table, s.list] = [0, [], false, false];
      break;
    } else if (punctuation !== undefined && punctuation !== "*") s.unfinished = true;
  }
  return [ranges, s];
}

// ---------------------------------------------------------------------------
// Finding SQL in output

/** A new log entry: never part of the statement before it. */
const LOG_ENTRY =
  /^\s*(?:\[?\d{1,4}[-:/]\d{2}[-:/T ]|\[(?:\d{2}:|[A-Z][\w.]*\]|(?:INF|ERR|WRN|DBG|VRB|FTL|INFO|WARN|ERROR|DEBUG|TRACE)\b)|(?:info|warn|fail|dbug|crit|trce|INFO|WARN|ERROR|DEBUG|TRACE)\b\s*:?|\w+Error:|at\s+\S+\()/;

/** A database shell's prompt: `shop=# `, `shop-# `, `mysql> `, `sqlite> `, `   -> `. */
const PROMPT = /^(?:[\w.@:-]*[=\-('"*^!]{0,2}[#>]|\s*->)\s+/;

const VERB =
  /(?<verb>SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|MERGE\s+INTO|WITH|CREATE\s+(?:(?:UNIQUE|TEMPORARY|OR\s+REPLACE)\s+)*(?:TABLE|INDEX|VIEW|SCHEMA|SEQUENCE)|ALTER\s+(?:TABLE|INDEX|SEQUENCE)|DROP\s+(?:TABLE|INDEX|VIEW|SCHEMA)|TRUNCATE\s+TABLE)(?![\w.:=-])/gi;

const NAME = String.raw`(?:(?:"[^"]+"|\`[^\`]+\`|\[[^\]]+\]|[\w$]+)\.)*(?:"[^"]+"|\`[^\`]+\`|\[[^\]]+\]|[\w$]+)`;
const re = (source: string) => new RegExp(source, "i");

/** What follows the verb in a sentence rather than a statement: "select a file", "update the list". */
const SENTENCE =
  /^(?:a|an|the|this|that|these|your|my|our|one|any|all the|which|what|whether|it|at least)\s+(?!from\b)[a-z]/i;

/** What has to follow each verb for the line to be a statement. */
const AFTER: { verb: RegExp; body: RegExp }[] = [
  {
    verb: /^SELECT/i,
    body: re(
      String.raw`^(?:(?:DISTINCT|ALL|TOP\s*\(?\d+\)?)\s+)*(?:\*|\d|'|[@:$?]\w|\(\s*SELECT\b|CASE\b|EXISTS\b|NULL\b|[\w$]+\s*\(|${NAME}\.\*|${NAME}\s*(?:,|$|;|(?:AS\s+)?${NAME}\s*(?:,|$)|(?:(?:AS\s+)?${NAME}\s+)?FROM\s+(?!the\b|your\b|a\b)\S))`,
    ),
  },
  { verb: /^INSERT/i, body: re(String.raw`^${NAME}\s*(?:\(|VALUES\b|SELECT\b|DEFAULT\b|AS\b|$)`) },
  { verb: /^UPDATE/i, body: re(String.raw`^${NAME}(?:\s+(?:AS\s+)?(?!SET\b)\w+)?\s+SET\s+\S+?\s*=`) },
  {
    verb: /^DELETE/i,
    body: re(String.raw`^${NAME}(?:\s+(?:AS\s+)?(?!WHERE\b|USING\b)\w+)?\s*(?:;|$|WHERE\b|USING\b|RETURNING\b)`),
  },
  { verb: /^MERGE/i, body: re(String.raw`^${NAME}`) },
  {
    verb: /^WITH/i,
    body: re(String.raw`^(?:RECURSIVE\s+)?${NAME}\s*(?:\([^)]*\)\s*)?AS\s*(?:(?:NOT\s+)?MATERIALIZED\s*)?\(`),
  },
  {
    verb: /^(?:CREATE|ALTER|DROP|TRUNCATE)/i,
    body: re(
      String.raw`^(?:IF\s+(?:NOT\s+)?EXISTS\s+)?${NAME}\s*(?:\(|;|$|ON\b|AS\b|ADD\b|DROP\b|ALTER\b|RENAME\b|CASCADE\b|OWNER\b|ENABLE\b)`,
    ),
  },
];

/** Marks no sentence has: a lower-case statement needs one, since "select files from src" is also English. */
const SQL_MARKS = /[*=?"`;@]|\w_\w|\w\.\w|\w\(|\$\d|:\w|\bwhere\b/;

/** Where a line's own statement starts, or null. `next` is the line after it. */
export function sqlStart(text: string, next?: string): number | null {
  const prompt = PROMPT.exec(text)?.[0].length ?? 0;
  for (const m of text.matchAll(VERB)) {
    const at = m.index;
    if (at < prompt) continue;
    const before = text.slice(prompt, at);
    const verb = m.groups!.verb!;
    const upper = verb === verb.toUpperCase();
    // In a log line the statement follows a label or a bracket; upper case can follow any word.
    if (before.trim() && !/(?:[:\])>=]|\s)\s+$/.test(before) && !(upper && /\s$/.test(before))) continue;
    if (/["'`]$/.test(before)) continue;
    const rest = text.slice(at + verb.length);
    const body = rest.trim();
    if (!body) {
      // Hibernate's formatted SQL: the verb on its own line, the rest indented under it.
      const indent = (line: string) => line.search(/\S/);
      if (!before.trim() && next !== undefined && next.trim() && indent(next) > indent(text)) return at;
      continue;
    }
    if (!/^\s/.test(rest) && !/^[("*[]/.test(rest)) continue;
    if (SENTENCE.test(body)) continue;
    if (!upper && !prompt && !SQL_MARKS.test(body)) continue;
    const rule = AFTER.find((r) => r.verb.test(verb))!;
    if (rule.body.test(body)) return at;
    // `UPDATE "Todo" AS t` with its SET on the next line.
    if (/^UPDATE$/i.test(verb) && next && /^\s*SET\b/i.test(next) && re(`^${NAME}(?:\\s+(?:AS\\s+)?\\w+)?$`).test(body))
      return at;
  }
  return null;
}

const CLAUSE =
  /^\s*(?:FROM|WHERE|AND|OR|ORDER\s+BY|GROUP\s+BY|HAVING|LIMIT|OFFSET|INNER|LEFT|RIGHT|FULL|CROSS|NATURAL|JOIN|ON|SET|VALUES|RETURNING|UNION|EXCEPT|INTERSECT|CASE|WHEN|THEN|ELSE|END|AS|WITH|SELECT|INSERT\s+INTO|UPDATE|DELETE|USING|FOR|FETCH|WINDOW|OUTPUT|NOT|EXISTS|IN|IS|BETWEEN|LIKE|INTO|BY)\b/i;
const SQL_TEXT = /^[\w\s"'`[\].,$@:?*=<>!()+\-/%|;{}]+$/;

/** A line that reads as part of a statement by how it starts. */
const startsClause = (text: string) => CLAUSE.test(text) || /^\s*(?:[(),]|--)/.test(text) || PROMPT.test(text);

/** A line that may belong to a statement begun above it. */
function mayContinue(text: string): boolean {
  if (!text.trim() || LOG_ENTRY.test(text)) return false;
  return startsClause(text) || SQL_TEXT.test(text);
}

/** A line whose end asks for more: names alone (`    "Title"`) only follow one of these. */
function asksForMore(text: string): boolean {
  if (/[,(=<>+|/-]\s*$/.test(text)) return true;
  const last = /([A-Za-z]+)\s*$/.exec(text)?.[1];
  return last !== undefined && KEYWORDS.has(last.toUpperCase());
}

function continues(text: string, s: SqlState, verbUpper: boolean): boolean {
  if (s.endedAt !== null) return false;
  if (s.open) return true;
  if (!mayContinue(text)) return false;
  if (s.unfinished || s.depth > 0) return true;
  const body = text.replace(PROMPT, "");
  if (/^\s*(?:[),]|--)/.test(body)) return true;
  const clause = CLAUSE.exec(body)?.[0].trim();
  // A sentence after a finished statement starts like a clause too ("and then …"): the case tells.
  return clause !== undefined && (clause === clause.toUpperCase() || !verbUpper);
}

/** The SQL in one line of output: `ranges` colour `[from, to)`; the rest of the line is something else. */
export interface SqlInLine {
  from: number;
  to: number;
  ranges: SqlTokenRange[];
}

const MAX_LINE = 8_000;
/** How far above a line its statement is looked for. */
const MAX_STATEMENT_LINES = 200;

/** The SQL in output line `index`, or null. `line` reads the output's lines (undefined past its ends). */
export function sqlInOutput(index: number, line: (index: number) => string | undefined): SqlInLine | null {
  const text = line(index);
  if (!text || text.length > MAX_LINE) return null;
  if (mayContinue(text)) {
    for (let i = index - 1; i >= 0 && index - i <= MAX_STATEMENT_LINES; i--) {
      const above = line(i);
      if (above === undefined || above.length > MAX_LINE) break;
      if (!startsClause(line(i + 1)!) && !asksForMore(above)) break;
      const start = sqlStart(above, line(i + 1));
      if (start !== null) {
        const found = follow(i, start, index, line);
        if (found) return found;
        break;
      }
      if (!mayContinue(above)) break;
    }
  }
  const own = sqlStart(text, line(index + 1));
  return own === null ? null : follow(index, own, index, line);
}

/** Reads the statement that starts in line `first` at `start`, as far as line `index`. */
function follow(
  first: number,
  start: number,
  index: number,
  line: (index: number) => string | undefined,
): SqlInLine | null {
  const verb = /^\w+/.exec(line(first)!.slice(start))?.[0] ?? "";
  let state = SQL_START;
  for (let i = first; i <= index; i++) {
    const text = line(i)!;
    if (i > first && !continues(text, state, verb === verb.toUpperCase())) return null;
    const from = i === first ? start : (PROMPT.exec(text)?.[0].length ?? 0);
    const [ranges, next] = sqlTokens(text, from, state);
    if (i === index) return { from, to: next.endedAt ?? text.length, ranges };
    state = next;
  }
  return null;
}

const found = new WeakMap<object, { key: string; sql: SqlInLine | null }>();

/**
 * `sqlInOutput` for a console that renders its line objects one by one: the same result object
 * while the line and the one after it are unchanged, so a memoised row stays as it is.
 */
export function sqlInLine<T extends { text: string }>(lines: readonly T[], index: number): SqlInLine | null {
  const line = lines[index];
  if (!line) return null;
  const key = `${line.text.length}/${lines[index + 1]?.text.length ?? -1}`;
  const known = found.get(line);
  if (known?.key === key) return known.sql;
  const sql = sqlInOutput(index, (i) => lines[i]?.text);
  found.set(line, { key, sql });
  return sql;
}
