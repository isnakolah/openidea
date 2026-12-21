/** What a search or a query found, read from the call's answer. Pure. */
import type { ToolEntry } from "./model";

export interface Hit {
  file: string;
  /** 1-based; null for a file or a symbol without a place. */
  line: number | null;
  text: string;
}

export interface Rows {
  sql: string;
  columns: string[];
  rows: string[][];
  more: boolean;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function answer(e: ToolEntry): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(e.output ?? "");
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

const cell = (v: unknown): string =>
  v === null || v === undefined ? "NULL" : typeof v === "object" ? JSON.stringify(v) : String(v as string | number);

/** The places a search call found; null when its answer isn't a list of them. */
export function hitsOf(e: ToolEntry): Hit[] | null {
  const items = answer(e)?.items;
  if (!Array.isArray(items)) return null;
  return items.filter(isObject).flatMap((i) =>
    typeof i.filePath === "string"
      ? [
          {
            file: i.filePath,
            line: typeof i.startLine === "number" ? i.startLine : null,
            text: cell(i.lineText ?? i.name ?? "").trim(),
          },
        ]
      : [],
  );
}

/** The table a query answered with; null when it isn't one. */
export function rowsOf(e: ToolEntry): Rows | null {
  const value = answer(e);
  if (!value || !Array.isArray(value.columns) || !Array.isArray(value.rows)) return null;
  return {
    sql: typeof value.statement === "string" ? value.statement : "",
    columns: value.columns.map((c) => (isObject(c) ? cell(c.name) : cell(c))),
    rows: value.rows.map((r) => (Array.isArray(r) ? r.map(cell) : [cell(r)])),
    more: value.hasMore === true || value.truncated === true,
  };
}
