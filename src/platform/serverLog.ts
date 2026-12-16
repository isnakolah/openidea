/**
 * What a server's log says about one request: its SQL, what that SQL changed, its errors and its
 * own time. Read from the lines a Run session printed with the request's trace id, shared by the
 * browser's Network view and the Endpoints window.
 */

export interface SqlCommand {
  ms: number | null;
  text: string;
}

/** EF Core's `Executed DbCommand (12ms) [Parameters=…]` entries, each with the SQL lines under it. */
export function sqlCommands(lines: readonly string[]): SqlCommand[] {
  const out: SqlCommand[] = [];
  let current: SqlCommand | null = null;
  for (const line of lines) {
    const m = /Executed DbCommand \((\d+(?:\.\d+)?)\s*ms\)/i.exec(line);
    if (m) {
      current = { ms: Number(m[1]), text: line.slice(m.index).trim() };
      out.push(current);
    } else if (current && /^\s/.test(line) && line.trim()) {
      current.text += `\n${line.trim()}`;
    } else {
      current = null;
    }
  }
  return out;
}

export interface LogFrame {
  symbol: string;
  path: string;
  /** 1-based, as the stack trace prints it. */
  line: number;
}

export interface LogError {
  message: string;
  frames: LogFrame[];
}

const ERROR_LINE =
  /\bfail:|\[(?:ERR|Error|FTL|Fatal|Critical)\]|\b(?:ERROR|CRITICAL)\b|"Level"\s*:\s*"(?:Error|Fatal|Critical)"|Exception\b/;
const FRAME = /\bat\s+([\w.<>`[\]+, ]+?)(?:\([^)]*\))?\s+in\s+(.+?):line\s+(\d+)/;

/** The first error in a service's log for a request, with the stack frames in project files. */
export function logError(lines: readonly string[]): LogError | null {
  const at = lines.findIndex((l) => ERROR_LINE.test(l));
  if (at < 0) return null;
  const frames: LogFrame[] = [];
  let message = lines[at]!.trim();
  for (const line of lines.slice(at + 1, at + 80)) {
    const frame = FRAME.exec(line);
    if (frame) {
      frames.push({ symbol: frame[1]!.trim(), path: frame[2]!.trim(), line: Number(frame[3]) });
      continue;
    }
    // The exception's own line (`System.InvalidOperationException: …`) follows the log line.
    if (frames.length === 0 && /^\s*[\w.]+(?:Exception|Error):/.test(line)) message = `${message} ${line.trim()}`;
  }
  return { message, frames: frames.slice(0, 8) };
}

/** `Request finished HTTP/1.1 POST … - 500 - 1180.2ms` (or `in 1180.2ms`): the service's own time. */
export function requestFinishedMs(lines: readonly string[]): number | null {
  for (const line of lines) {
    if (!/Request finished/i.test(line)) continue;
    const m = /(?:\bin\s+|-\s*)(\d+(?:\.\d+)?)\s*ms\b/i.exec(line);
    if (m) return Number(m[1]);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Queries, whatever framework logged them

export interface SqlQuery {
  ms: number | null;
  /** The statement alone, as logged. */
  sql: string;
  /** Bound values as logged (`@p0='42'`); null when the log hides or omits them. */
  values: string | null;
  /** `SELECT`, `INSERT`… in capitals. */
  verb: string;
  /** Tables it reads or writes, the first one the statement's own. */
  tables: string[];
  /** ms since midnight, from the line's timestamp; since 1970 when the API reported the query itself. */
  at: number | null;
  /** The line of the project that ran it, when the API said (0-based). */
  source?: { path: string; line: number } | null;
  /** What the database said when it refused. */
  error?: string | null;
}

const VERB = /\b(SELECT|INSERT|UPDATE|DELETE|MERGE|WITH)\b/i;
/** A statement on the log line itself: Hibernate, Spring JDBC, SQLAlchemy, Django, Prisma, Rails, GORM. */
const INLINE =
  /(?:^Hibernate:\s*|org\.hibernate\.SQL\s*:?\s*|sqlalchemy\.engine\.\S+\s+|prisma:query\s+|django\.db\.backends\S*\s+|\bLoad \([\d.]+ms\)\s+|\b(?:Create|Update|Destroy|SQL) \([\d.]+ms\)\s+|\[[\d.]+ms\]\s*(?:\[rows:\S+\]\s*)?|Executing (?:prepared )?SQL (?:statement|query) \[|^\s*(?:query|Query):\s*)((?:SELECT|INSERT|UPDATE|DELETE|MERGE|WITH)\b.*)$/i;

/** The line's clock time as ms since midnight. */
export function lineTime(line: string): number | null {
  const m = /\b(\d{2}):(\d{2}):(\d{2})(?:[.,](\d{1,6}))?/.exec(line);
  if (!m) return null;
  const fraction = m[4] ? Number(`0.${m[4]}`) * 1000 : 0;
  return (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000 + fraction;
}

const NAME = String.raw`(?:"[^"]+"|\[[^\]]+\]|` + "`[^`]+`" + String.raw`|[\w$]+)`;
const TABLE = new RegExp(String.raw`\b(?:FROM|JOIN|INTO|UPDATE)\s+(?:ONLY\s+)?(${NAME}(?:\s*\.\s*${NAME}){0,2})`, "gi");
const unquote = (name: string) =>
  name
    .split(/\s*\.\s*(?=["[`\w$])/)
    .at(-1)!
    .replace(/^["[`]|["\]`]$/g, "");

export function tablesOf(sql: string): string[] {
  const out: string[] = [];
  for (const m of sql.matchAll(TABLE)) {
    const name = unquote(m[1]!);
    // `ON CONFLICT … DO UPDATE SET`, `FOR UPDATE SKIP`: not tables.
    if (!/^(?:SET|SKIP|NOWAIT|OF|SELECT|LATERAL)$/i.test(name) && !out.includes(name)) out.push(name);
  }
  return out;
}

const query = (sql: string, ms: number | null, values: string | null, at: number | null): SqlQuery => {
  const text = sql.trim().replace(/;\s*$/, "");
  return { ms, sql: text, values, verb: (VERB.exec(text)?.[1] ?? "SQL").toUpperCase(), tables: tablesOf(text), at };
};

/** Statements of one command, split at the `;` that ends a line (EF Core batches its writes). */
const statements = (sql: string) =>
  sql
    .split(/;[ \t]*(?:\n|$)/)
    .map((s) => s.trim())
    .filter((s) => VERB.test(s));

/** The statements of one reported command. Its time belongs to the first: they went in one round trip. */
export const queriesFrom = (
  sql: string,
  ms: number | null,
  at: number,
  more: Pick<SqlQuery, "source" | "error"> & { values?: readonly (readonly [string, string | null])[] },
): SqlQuery[] => {
  const { values = [], ...rest } = more;
  const parts = statements(sql);
  return (parts.length ? parts : [sql]).map((part, i) => {
    // Several statements in one command share its values: each shows its own.
    const own = values.filter(([name]) => name.startsWith("?") || names(part).has(name.replace(/^\W/, "")));
    const text = own.map(([name, value]) => `${name}=${value === null ? "NULL" : `'${value.replace(/'/g, "''")}'`}`);
    return { ...query(part, i ? null : ms, text.join(", ") || null, at), ...rest };
  });
};

const names = (sql: string) => new Set([...sql.matchAll(/(?:[@:$]|%\()(\w+)/g)].map((m) => m[1]));

/** What the backend puts in the place of a secret's value. */
const HIDDEN = "•••";

/**
 * A statement with the values it ran with written in, so it can run again on its own. Hidden and
 * unknown values stay as parameters. Text in quotes and quoted names is left alone.
 */
export function withValues({ sql, values }: Pick<SqlQuery, "sql" | "values">): string {
  const given = new Map<string, string>();
  const places: string[] = [];
  for (const m of (values ?? "").matchAll(/([@:$?%(]*\w*\)?s?)=(NULL|'(?:[^']|'')*')/g)) {
    if (m[2] === `'${HIDDEN}'` || m[2] === "'?'") continue;
    if (m[1]!.startsWith("?")) places.push(m[2]!);
    else given.set(m[1]!.replace(/^\W+|\).*$/g, ""), m[2]!);
  }
  let place = 0;
  return sql.replace(
    /'(?:[^']|'')*'|"[^"]*"|`[^`]*`|\[[^\]]*\]|::\w+|(\b(?:LIMIT|OFFSET|FETCH\s+NEXT|TOP)\s*\(?\s*)?(?:[@:$](\w+)|%\((\w+)\)s|(\?|%s\b))/gi,
    (
      all,
      count: string | undefined,
      name: string | undefined,
      python: string | undefined,
      positional: string | undefined,
    ) => {
      const value = positional ? places[place++] : given.get(name ?? python ?? "");
      if (value === undefined) return all;
      const bare = /^'(true|false)'$/i.exec(value)?.[1]?.toUpperCase() ?? (count && /^'(\d+)'$/.exec(value)?.[1]);
      return (count ?? "") + (bare || value);
    },
  );
}

/** The request's queries in order. EF Core's entries, else statements logged on their own lines. */
export function queriesOf(lines: readonly string[]): SqlQuery[] {
  const out: SqlQuery[] = [];
  let at: number | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    at = lineTime(line) ?? at;
    const ef = /Executed DbCommand \((\d+(?:[.,]\d+)?)\s*ms\)\s*(?:\[Parameters=\[(.*?)\],\s*CommandType)?/i.exec(line);
    if (ef) {
      const body: string[] = [];
      const rest = line.slice(ef.index).replace(/^.*?CommandTimeout='?\d+'?\]\s*/i, "");
      if (VERB.test(rest) && !/^Executed DbCommand/i.test(rest)) body.push(rest);
      while (i + 1 < lines.length && /^\s/.test(lines[i + 1]!) && lines[i + 1]!.trim()) body.push(lines[++i]!.trim());
      const parts = statements(body.join("\n"));
      const ms = Number(ef[1]!.replace(",", "."));
      const values = ef[2] && !/^(?:[^=]+='\?'[^,]*,?\s*)+$/.test(ef[2]) ? ef[2] : null;
      // One round trip: its time belongs to the first statement.
      parts.forEach((sql, j) => out.push(query(sql, j ? null : ms, values, at)));
      continue;
    }
    const inline = INLINE.exec(line);
    if (inline) {
      const ms = /[([](\d+(?:\.\d+)?)\s*ms[)\]]/.exec(line);
      out.push(query(inline[1]!.replace(/\]\s*$/, ""), ms ? Number(ms[1]) : null, null, at));
      continue;
    }
    // A pretty-printed statement on the lines after `Hibernate:`.
    if (/(?:^Hibernate:|org\.hibernate\.SQL\s*:?)\s*$/.test(line)) {
      const body: string[] = [];
      while (i + 1 < lines.length && /^\s/.test(lines[i + 1]!) && lines[i + 1]!.trim()) body.push(lines[++i]!.trim());
      if (body.length) out.push(query(body.join("\n"), null, null, at));
    }
  }
  return out;
}

export interface QueryGroup {
  query: SqlQuery;
  times: number;
  ms: number | null;
}

/** The same statement run again counts once, with how often: the sign of a query in a loop. */
export function groupQueries(queries: readonly SqlQuery[]): QueryGroup[] {
  const groups = new Map<string, QueryGroup>();
  for (const q of queries) {
    const key = q.sql.replace(/\s+/g, " ").replace(/@\w+|\$\d+|:\w+/g, "?");
    const g = groups.get(key);
    if (!g) groups.set(key, { query: q, times: 1, ms: q.ms });
    else {
      g.times++;
      if (q.ms !== null) g.ms = (g.ms ?? 0) + q.ms;
    }
  }
  return [...groups.values()];
}

/** From here on, one query repeated is worth a word. */
export const REPEATED = 5;

const BOOKKEEPING = /(?:updated|modified|changed)_?(?:at|on|by|date|time|utc)|^(?:row_?)?version$/i;

/** Who, when and which version: on every update, and never the news. */
export const isBookkeeping = (column: string) => BOOKKEEPING.test(column);

/** `SELECT … FROM Todo WHERE …`: a statement on one short line. */
export function sqlSummary(q: Pick<SqlQuery, "verb" | "sql" | "tables">): string {
  const table = q.tables[0] ?? "";
  const where = /\bWHERE\b/i.test(q.sql) ? " WHERE …" : "";
  switch (q.verb) {
    case "INSERT": {
      const columns =
        /\(([^()]*)\)/
          .exec(q.sql)?.[1]
          ?.split(",")
          .map((c) => unquote(c.trim())) ?? [];
      const shown = columns.slice(0, 3).join(", ");
      return `INSERT INTO ${table}${shown ? ` (${shown}${columns.length > 3 ? ", …" : ""})` : ""}`;
    }
    case "UPDATE": {
      const list = /\bSET\s+([\s\S]+?)(?:\sWHERE\b|\sRETURNING\b|;|$)/i.exec(q.sql)?.[1] ?? "";
      const columns = [...list.matchAll(/(?:^|,)\s*([^\s=,()]+)\s*=/g)].map((m) => unquote(m[1]!));
      // Who and when is on every update; what changed is worth the room.
      const column = columns.find((c) => !isBookkeeping(c)) ?? columns[0];
      return `UPDATE ${table}${column ? ` SET ${column}${columns.length > 1 ? ", …" : ""}` : ""}${where}`;
    }
    case "DELETE":
      return `DELETE FROM ${table}${where}`;
    case "SELECT":
    case "WITH":
      return table ? `${q.verb} … FROM ${table}${where}` : q.sql.replace(/\s+/g, " ").slice(0, 80);
    default:
      return `${q.verb} ${table}`.trim();
  }
}

const WIDTH = 80;

/** Splits at `, ` and ` AND ` outside quotes and brackets. */
function pieces(line: string): string[] {
  const out: string[] = [];
  let from = 0;
  let depth = 0;
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === "'" || c === '"' || c === "`") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth <= 1 && line[i + 1] === " ") {
      out.push(line.slice(from, i + 1));
      from = i + 2;
    } else if (depth === 0 && / AND /i.test(line.slice(i, i + 5)) && !/\bBETWEEN\s\S+$/i.test(line.slice(from, i))) {
      out.push(line.slice(from, i));
      from = i + 1;
    }
  }
  return [...out, line.slice(from)];
}

/** A long line over several: an assignment or a condition each, and lists filled to the width. */
function wrapped(line: string): string[] {
  if (line.length <= WIDTH || /^\s*SELECT\b/i.test(line)) return [line];
  const parts = pieces(line);
  if (parts.length === 1) return [line];
  const indent = `${/^\s*/.exec(line)![0]}    `;
  const alone = /^\s*(?:SET|WHERE)\b/i.test(line);
  const out = [parts[0]!];
  for (const part of parts.slice(1)) {
    const last = out.at(-1)!;
    if (!alone && last.length + 1 + part.length <= WIDTH) out[out.length - 1] = `${last} ${part}`;
    else out.push(`${indent}${part}`);
  }
  return out;
}

/** One clause per line, and no line much wider than a panel. */
export function formatSql(sql: string): string {
  const clauses = sql.includes("\n")
    ? sql.replace(/^(\s*UPDATE\s.*?)\s+(?=SET\s)/gim, "$1\n")
    : sql.replace(
        /\s+(?=(?:FROM|WHERE|GROUP BY|ORDER BY|HAVING|LIMIT|OFFSET|VALUES|SET|RETURNING|UNION|(?:LEFT|RIGHT|FULL|INNER|CROSS)(?: OUTER)? JOIN)\b)/gi,
        "\n",
      );
  return clauses.split("\n").flatMap(wrapped).join("\n");
}

export interface TableChange {
  table: string;
  kind: "added" | "updated" | "removed";
  rows: number;
  /** An update that only marks the row as deleted. */
  hidden?: true;
}

const MARKS_DELETED = /\b(?:is_?)?deleted(?:_?(?:at|on|date|utc))?\b["`\]]?\s*=(?!\s*(?:NULL|0|false)\b)/i;

/** What the statements wrote, per table. A set-based UPDATE or DELETE counts as one: its log has no row count. */
export function changesOf(queries: readonly SqlQuery[]): TableChange[] {
  const out: TableChange[] = [];
  for (const q of queries) {
    const kind =
      q.verb === "INSERT" ? "added" : q.verb === "UPDATE" ? "updated" : q.verb === "DELETE" ? "removed" : null;
    const table = q.tables[0];
    if (!kind || !table) continue;
    const values = /\bVALUES\b([\s\S]*)$/i.exec(q.sql)?.[1];
    const rows = kind === "added" && values ? Math.max(1, values.match(/\([^()]*\)/g)?.length ?? 1) : 1;
    const set = kind === "updated" ? (/\bSET\s+([\s\S]+?)(?:\sWHERE\b|$)/i.exec(q.sql)?.[1] ?? "") : "";
    const hidden = MARKS_DELETED.test(set);
    const known = out.find((c) => c.table === table && c.kind === kind && !!c.hidden === hidden);
    if (known) known.rows += rows;
    else out.push({ table, kind, rows, ...(hidden && { hidden }) });
  }
  return out;
}

/** The entries a person reads: no SQL, no scope lines, no trace ids. */
export function readableLog(lines: readonly string[]): { time: string; text: string }[] {
  const out: { time: string; text: string }[] = [];
  let sql = false;
  for (const line of lines) {
    if (/Executed DbCommand/i.test(line) || INLINE.test(line)) {
      sql = true;
      continue;
    }
    if (/^\s/.test(line)) {
      if (sql || /=>|\bTraceId\b|\bSpanId\b/.test(line)) continue;
    } else sql = false;
    const time = /\b\d{2}:\d{2}:\d{2}(?:[.,]\d{1,3})?/.exec(line)?.[0].replace(",", ".") ?? "";
    const text = line
      .replace(/^\s*\[?(?:\d{4}-\d{2}-\d{2}[T ])?\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|\s?[+-]\d{2}:?\d{2})?\]?\s*/, "")
      .replace(/\b[0-9a-f]{32}\b/gi, "")
      .replace(/^\s*(?:\[?(?:INF|WRN|ERR|DBG|VRB|FTL|INFO|WARN|ERROR|DEBUG|info|warn|fail|dbug)\]?:?)\s+/, "")
      .trim();
    if (text) out.push({ time, text });
  }
  return out;
}
