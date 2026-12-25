/**
 * What a request changed in the database, read from the database itself: the tables an endpoint
 * wrote last time are read before and after it is sent. The first time there is no before, so
 * only new values show. Read only; nothing is asked when the API has no data source here.
 */
import { create } from "zustand";
import { call, commands, nextRequestId, type DataSource, type DbTablePage } from "@/platform/ipc";
import { isBookkeeping, type SqlQuery, type TableChange } from "@/platform/serverLog";

/** Rows read per table. A change in a bigger table is found among its newest rows. */
const LIMIT = 300;
const MAX_TABLES = 4;
const WATCH_KEY = "openidea.api.watchedTables.v1";

export interface TableRef {
  source: string;
  schema: string;
  table: string;
}

export interface RowsOf extends TableRef {
  columns: string[];
  key: string[];
  rows: (string | null)[][];
}

export interface ColumnChange {
  column: string;
  before: string | null;
  after: string | null;
}

export interface RowChange {
  table: TableRef;
  kind: TableChange["kind"];
  /** The row's key, `Id = 42`. */
  key: string;
  /** The same as values, to find the row again. */
  keyValues: Readonly<Record<string, string | null>>;
  columns: ColumnChange[];
  /** The table wasn't read before the request: `before` says nothing. */
  unknown?: true;
}

export interface RowChanges {
  /** False the first time a table is watched: `before` values aren't known. */
  compared: boolean;
  changes: RowChange[];
  /** Why the database couldn't be read. */
  problem?: string;
}

/** By the exchange's trace id. */
export const useRowChanges = create<{ byTrace: Readonly<Record<string, RowChanges>> }>(() => ({ byTrace: {} }));

function watched(): Record<string, string[]> {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(WATCH_KEY) ?? "{}") as Record<string, string[]>;
  } catch {
    return {};
  }
}

/** Remembers the tables `route` wrote, so the next send has a before. */
export function watch(route: string, changes: readonly TableChange[]): void {
  const tables = [...new Set(changes.map((c) => c.table))].slice(0, MAX_TABLES);
  if (!tables.length) return;
  try {
    globalThis.localStorage?.setItem(WATCH_KEY, JSON.stringify({ ...watched(), [route]: tables }));
  } catch {
    // The next send then shows new values only.
  }
}

export const watchedTables = (route: string): string[] => watched()[route] ?? [];

/** The data source the setup names, by name. */
export async function apiSource(name: string | undefined): Promise<DataSource | null> {
  if (!name) return null;
  const sources = await call(commands.dbSources()).catch(() => []);
  return (sources as DataSource[]).find((s) => s.name === name) ?? null;
}

const tableCache = new Map<string, Promise<TableRef[]>>();

/** Every schema's table of that name; the server's own schemas left out. */
async function findTable(source: string, table: string, again = true): Promise<TableRef | null> {
  let all = tableCache.get(source);
  const read = !all;
  if (!all) {
    all = (async () => {
      const schemas = await call(commands.dbSchemas(source));
      const own = schemas.filter((s) => !/^(?:information_schema|pg_|sys|mysql|performance_schema)/i.test(s));
      const lists = await Promise.all(own.map((s) => call(commands.dbTables(source, s)).catch(() => [])));
      return lists.flatMap((tables, i) => tables.map((t) => ({ source, schema: own[i]!, table: t.name })));
    })();
    all.catch(() => tableCache.delete(source));
    tableCache.set(source, all);
  }
  const found = (await all).find((t) => t.table.toLowerCase() === table.toLowerCase());
  if (found || read || !again) return found ?? null;
  // A migration may have added it since the list was read.
  tableCache.delete(source);
  return findTable(source, table, false);
}

const keyOf = (page: DbTablePage): string[] => {
  const keys = page.details.columns.filter((c) => c.primaryKey).map((c) => c.name);
  return keys.length ? keys : page.result.columns.slice(0, 1).map((c) => c.name);
};

/** Null when the data source answers, else what it said. */
export const unreadable = (source: string): Promise<string | null> =>
  call(commands.dbSchemas(source)).then(
    () => null,
    (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e)),
  );

async function readRows(ref: TableRef): Promise<RowsOf | null> {
  try {
    const page = await call(
      commands.dbTablePage(nextRequestId(), ref.source, ref.schema, ref.table, null, [], 0, LIMIT, null),
    );
    let rows = page.result.rows;
    const key = keyOf(page);
    // Only the first rows were read: the newest ones matter more.
    if (page.result.hasMore) {
      const recent = page.result.columns.find((c) => /created|updated|modified|inserted/i.test(c.name))?.name ?? key[0];
      if (recent) {
        const newest = await call(
          commands.dbTablePage(
            nextRequestId(),
            ref.source,
            ref.schema,
            ref.table,
            null,
            [{ column: recent, descending: true }],
            0,
            LIMIT,
            null,
          ),
        );
        rows = newest.result.rows;
      }
    }
    return { ...ref, columns: page.result.columns.map((c) => c.name), key, rows };
  } catch {
    return null;
  }
}

export async function snapshot(source: string, tables: readonly string[]): Promise<RowsOf[]> {
  const refs = await Promise.all(tables.slice(0, MAX_TABLES).map((t) => findTable(source, t).catch(() => null)));
  return (await Promise.all(refs.filter((r) => r !== null).map(readRows))).filter((r) => r !== null);
}

const namedBy = (table: RowsOf, row: (string | null)[]): Pick<RowChange, "key" | "keyValues"> => {
  const values = table.key.map((k): [string, string | null] => [k, row[table.columns.indexOf(k)] ?? null]);
  return {
    key: values.map(([k, v]) => `${k} = ${v ?? "null"}`).join(", "),
    keyValues: Object.fromEntries(values),
  };
};

/** The rows that differ between two readings of a table. */
export function diffRows(before: RowsOf | undefined, after: RowsOf): RowChange[] {
  if (!before) return [];
  const at = after.key.map((k) => after.columns.indexOf(k));
  const id = (row: (string | null)[]) => at.map((i) => row[i] ?? "").join("\u0000");
  const named = (row: (string | null)[]) => namedBy(after, row);
  const table = { source: after.source, schema: after.schema, table: after.table };
  const old = new Map(before.rows.map((r) => [id(r), r]));
  const now = new Map(after.rows.map((r) => [id(r), r]));
  const out: RowChange[] = [];
  for (const [key, row] of now) {
    const was = old.get(key);
    const columns = after.columns.flatMap((column, i): ColumnChange[] => {
      const [b, a] = [was ? (was[i] ?? null) : null, row[i] ?? null];
      return (was ? b !== a : a !== null) ? [{ column, before: b, after: a }] : [];
    });
    if (!was && before.rows.length < LIMIT) out.push({ table, kind: "added", ...named(row), columns });
    else if (was && columns.length) {
      columns.sort((a, b) => Number(isBookkeeping(a.column)) - Number(isBookkeeping(b.column)));
      out.push({ table, kind: "updated", ...named(row), columns });
    }
  }
  if (before.rows.length < LIMIT && after.rows.length < LIMIT)
    for (const [key, row] of old)
      if (!now.has(key))
        out.push({
          table,
          kind: "removed",
          ...named(row),
          columns: after.columns.map((column, i) => ({ column, before: row[i] ?? null, after: null })),
        });
  return out;
}

/** The columns an `UPDATE` of `table` set; null for one that can't be read. */
function columnsSet(queries: readonly SqlQuery[], table: string): Set<string> | null {
  const out = new Set<string>();
  for (const q of queries) {
    if (q.verb !== "UPDATE" || q.tables[0]?.replace(/^.*\./, "").toLowerCase() !== table.toLowerCase()) continue;
    const list = /\bSET\b([\s\S]*?)(?:\bWHERE\b|\bRETURNING\b|\bFROM\b|$)/i.exec(q.sql)?.[1] ?? "";
    for (const m of list.matchAll(/(?:^|,)\s*(?:\w+\.)?["`[]?(\w+)["`\]]?\s*=/g)) out.add(m[1]!.toLowerCase());
  }
  return out.size ? out : null;
}

const TIMESTAMP = /created|updated|modified|inserted|(?:_at|_on|At|On)$/;

/**
 * What a first send wrote, when nobody had read the table before it: its newest rows, and of an
 * updated one the columns the statement set. Nothing when the table doesn't say which are newest.
 */
export function newValues(after: RowsOf, change: TableChange, queries: readonly SqlQuery[]): RowChange[] {
  if (change.kind === "removed") return [];
  const dated = after.columns.flatMap((c, i) => (TIMESTAMP.test(c) ? [i] : []));
  const when = (row: (string | null)[]) => Math.max(...dated.map((i) => Date.parse(row[i] ?? "") || 0), 0);
  const newest = after.rows
    .filter((r) => when(r) > 0)
    .toSorted((a, b) => when(b) - when(a))
    .slice(0, Math.min(change.rows, 5));
  const set = change.kind === "updated" ? columnsSet(queries, after.table) : null;
  if (change.kind === "updated" && !set) return [];
  return newest.map((row) => ({
    table: { source: after.source, schema: after.schema, table: after.table },
    kind: change.kind,
    ...namedBy(after, row),
    columns: after.columns
      .flatMap((column, i) =>
        (set ? set.has(column.toLowerCase()) : row[i] !== null)
          ? [{ column, before: null, after: row[i] ?? null }]
          : [],
      )
      .toSorted((a, b) => Number(isBookkeeping(a.column)) - Number(isBookkeeping(b.column))),
    unknown: true,
  }));
}

/** `after` without the words it shares with the start of `before`: "…, v2". */
export function shortAfter(before: string | null, after: string): string {
  if (!before) return after;
  let same = 0;
  while (same < before.length && before[same] === after[same]) same++;
  // Cut between words only, and only when it saves something.
  if (same < before.length) same = after.lastIndexOf(" ", same - 1) + 1;
  return same >= 12 && same < after.length ? `…${after.slice(same)}` : after;
}

/** A name that holds a secret: its value is never shown or sent to Claude. */
export const isSecretColumn = (name: string) => /pass|secret|token|hash|salt|api_?key/i.test(name);
