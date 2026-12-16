/** What a result view says about an answer: checks with their values, the saved rows, where a query is from. Pure but for the last part. */
import { tx } from "@/platform/i18n";
import { STATUS_CODES } from "./statusCodes";
import type { HttpExchange, HttpStepResult } from "@/platform/ipc";
import type { SqlQuery, TableChange } from "@/platform/serverLog";
import type { EndpointEntry } from "@/workbench/contributions";
import { checkLabel, pathParts, shownCheck, type Check, type FlowStep } from "./flowFile";
import { readText } from "./files";
import { checkAnswer, operationOf, type OpenApi } from "./openapi";
import type { RowChanges } from "./rows";
import type { Trace } from "./trace";

export const statusLine = (status: number | null, text?: string | null) =>
  status === null ? "" : `${status} ${text || STATUS_CODES[status] || ""}`.trim();

export const jsonOf = (text: string | null | undefined): unknown => {
  try {
    return JSON.parse(text ?? "");
  } catch {
    return undefined;
  }
};

/** The value at `subject` in an answer; undefined when it has none. */
export function valueAt(exchange: HttpExchange | null, subject: string): unknown {
  const r = exchange?.response;
  if (!r) return undefined;
  if (subject === "status") return r.status;
  const header = /^header\.(.+)$/.exec(subject)?.[1];
  if (header) return r.headers.find(([k]) => k.toLowerCase() === header.toLowerCase())?.[1];
  let at = jsonOf(r.body);
  if (subject === "body" || !subject) return at;
  for (const part of pathParts(subject)) {
    if (typeof at !== "object" || at === null) return undefined;
    const field = (from: unknown): unknown => (from as Record<string, unknown> | null | undefined)?.[part];
    at = part === "*" ? Object.values(at).flat() : Array.isArray(at) && !/^\d+$/.test(part) ? at.map(field) : field(at);
  }
  return at;
}

const show = (v: unknown) =>
  v === undefined ? tx("not in the answer") : typeof v === "string" ? v : JSON.stringify(v);

export interface CheckLine {
  label: string;
  passed: boolean;
  message: string | null;
  /** The form's check; null for one written by hand. */
  check: Check | null;
  expected: string | null;
  actual: string | null;
}

/** The answer's checks, with what each expected and got. */
export function checkLines(
  result: Pick<HttpStepResult, "checks" | "uses">,
  step: Pick<FlowStep, "checks" | "body"> | null,
  exchange: HttpExchange | null,
): CheckLine[] {
  return result.checks.map((c) => {
    const check = step?.checks.find((s) => checkLabel(s) === c.name) ?? null;
    const label = check && step ? shownCheck(check, step) : c.name;
    if (!check || c.passed) return { label, passed: c.passed, message: c.message, check, expected: null, actual: null };
    const actual = valueAt(exchange, check.subject);
    const variable = /^\{\{\s*([\w.-]+)\s*\}\}$/.exec(check.value)?.[1];
    const wanted = variable
      ? (result.uses.find((u) => u.name === variable)?.value ?? check.value)
      : check.value.replace(/^"(.*)"$/s, "$1");
    const words: Partial<Record<Check["op"], string>> = {
      isNot: tx`not ${wanted}`,
      isSet: tx("a value"),
      isNotSet: tx("no value"),
      contains: tx`contains ${wanted}`,
      matches: tx`matches ${wanted}`,
      greater: tx`over ${wanted}`,
      less: tx`under ${wanted}`,
      count: tx`${wanted} items`,
    };
    const status = check.subject === "status" && check.op === "is";
    return {
      label,
      passed: false,
      message: c.message,
      check,
      expected: status ? statusLine(Number(check.value)) : (words[check.op] ?? wanted),
      actual:
        check.subject === "status"
          ? statusLine(exchange?.response?.status ?? null, exchange?.response?.statusText)
          : check.op === "count" && Array.isArray(actual)
            ? tx`${actual.length} items`
            : show(actual),
    };
  });
}

/** How the answer compares with the API's own document; null when it says nothing. */
export function schemaResult(
  doc: OpenApi | null,
  method: string,
  route: string | null,
  exchange: HttpExchange | null,
): string[] | null {
  if (!doc || !route || !exchange?.response) return null;
  const op = operationOf(doc, method, route);
  return op ? checkAnswer(doc, op, exchange.response.status, exchange.response.body) : null;
}

/** `title` and the like, named in a rejected request's answer (`errors: { Title: [...] }`). */
export function rejectedFields(exchange: HttpExchange | null): Record<string, string> {
  const r = exchange?.response;
  if (!r || r.status < 400 || r.status >= 500) return {};
  const body = jsonOf(r.body);
  const out: Record<string, string> = {};
  const add = (name: string, message: unknown) => {
    // `$.addresses[0].city` as `addresses.0.city`.
    const path = name.replace(/^\$\.?|^body\.?/i, "").replace(/\[(\d+)\]/g, ".$1");
    const field = path.split(".").at(-1) ?? name;
    const text = Array.isArray(message) ? message.map(String).join(" ") : typeof message === "string" ? message : "";
    if (path.includes(".")) out[path.toLowerCase()] = text;
    // One inside a list item isn't the field of that name at the top.
    if (field && !/\.\d+\./.test(path)) out[field.toLowerCase()] = text;
  };
  const walk = (node: unknown, depth: number) => {
    if (depth > 3 || typeof node !== "object" || node === null) return;
    if (Array.isArray(node)) {
      // `[{ field, message }]`, FastAPI's `[{ loc: ["body", "title"], msg }]`.
      for (const item of node as Record<string, unknown>[]) {
        if (typeof item !== "object" || item === null) continue;
        const name =
          item.field ??
          item.property ??
          item.propertyName ??
          item.path ??
          item.pointer ??
          (Array.isArray(item.loc) ? item.loc.join(".") : undefined);
        if (typeof name === "string")
          add(
            name.replace(/^\/(?:data\/(?:attributes\/)?)?/, "").replaceAll("/", "."),
            item.message ?? item.msg ?? item.detail ?? item.errorMessage ?? "",
          );
      }
      return;
    }
    for (const [key, value] of Object.entries(node)) {
      if (/^(?:errors|fieldErrors|violations|validationErrors|invalidParams|details|detail|failures)$/i.test(key)) {
        if (Array.isArray(value)) walk(value, depth + 1);
        else if (typeof value === "object" && value !== null) for (const [f, m] of Object.entries(value)) add(f, m);
      } else if (typeof value === "object") walk(value, depth + 1);
    }
  };
  walk(body, 0);
  return out;
}

/** `request.invalid`, when the answer carries an error code. */
export function errorCode(exchange: HttpExchange | null): string | null {
  const body = jsonOf(exchange?.response?.body);
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  const inner = typeof b.error === "object" && b.error !== null ? (b.error as Record<string, unknown>) : null;
  const code =
    b.code ?? b.errorCode ?? b.error_code ?? inner?.code ?? (typeof b.error === "string" ? b.error : undefined);
  return typeof code === "string" ? code : null;
}

/** `1 row added to Todo`. */
export function changeText(c: TableChange): string {
  const rows = c.rows === 1 ? tx("1 row") : tx`${c.rows} rows`;
  return c.kind === "added"
    ? tx`${rows} added to ${c.table}`
    : c.hidden
      ? tx`${rows} marked deleted in ${c.table}`
      : c.kind === "updated"
        ? tx`${rows} updated in ${c.table}`
        : tx`${rows} removed from ${c.table}`;
}

/** Every change in one line, the first and a count when there are many; null when nothing was written. */
export function savedText(changes: readonly TableChange[]): string | null {
  if (!changes.length) return null;
  if (changes.length > 2) return tx`${changeText(changes[0]!)}, ${changes.length - 1} more changes`;
  return changes.map(changeText).join(", ");
}

/** The code the checks expect a refusal to have. */
const refusal = (checks: readonly Check[]): string | null => {
  const is = (subject: RegExp) => checks.find((c) => c.op === "is" && subject.test(c.subject))?.value;
  if (!(Number(is(/^status$/)) >= 400)) return null;
  return is(/(?:^|\.)(?:code|error_?code)$/i)?.replace(/^"|"$/g, "") ?? null;
};

/** What a step did in the room its row has: "1 row added", "read only", "todo.not_found"; empty when no database was seen. */
export function effectOf(method: string, checks: readonly Check[], trace: Trace | null): string {
  const code = refusal(checks);
  if (code) return code;
  if (!trace?.lines) return "";
  const [c, ...more] = trace.changes;
  if (!c)
    return /^(?:GET|HEAD|OPTIONS)$/.test(method) ? tx("read only") : trace.queries.length ? tx("nothing changed") : "";
  const rows = c.rows === 1 ? tx("1 row") : tx`${c.rows} rows`;
  const did =
    c.kind === "added"
      ? tx`${rows} added`
      : c.hidden
        ? tx`${rows} marked deleted`
        : c.kind === "updated"
          ? tx`${rows} updated`
          : tx`${rows} removed`;
  return more.length ? `${did} +${more.length}` : did;
}

const plain = (name: string) => name.toLowerCase().replace(/[_\s-]/g, "");
const variants = (column: string) => {
  const c = plain(column);
  return [
    c,
    c.replace(/^is/, ""),
    c.replace(/on$/, "at"),
    c.replace(/^lastupdated(?:on|at)$/, "updatedat"),
    c.replace(/^lastmodified(?:on|at)$/, "updatedat"),
  ];
};

/** A failed check in one line, for a narrow view: "Expected 201, got 400". Null when its values don't fit one. */
export function failedInBrief(c: {
  label: string;
  expected: string | null;
  actual: string | null;
}): { text: string; whole: boolean } | null {
  if (c.expected === null || c.actual === null) return null;
  // "201 Created" under "Status is 201": the number says it, and the label adds nothing.
  const status = /^[1-5]\d\d\b/.exec(c.expected);
  const now = /^[1-5]\d\d\b/.exec(c.actual);
  const whole = !!status && !!now && c.label.includes(status[0]);
  const [expected, actual] = whole ? [status[0], now[0]] : [c.expected || '""', c.actual || '""'];
  if (expected.length + actual.length > 60 || /\n/.test(expected + actual)) return null;
  return { text: tx`Expected ${expected}, got ${actual}`, whole };
}

/** The answer's field that holds a column (`CompletedOn` → `completedAt`); null when it has none. */
export function fieldForColumn(column: string, body: unknown): string | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const names = variants(column);
  for (const name of names) {
    const found = Object.keys(body).find((k) => plain(k) === name);
    if (found) return found;
  }
  return null;
}

/** Whether a database value and a JSON one are the same: `t`/`true`, `2026-12-15 19:41:20` and its ISO form. */
export function sameValue(column: string | null, json: unknown): boolean {
  if (column === null || json === null || json === undefined)
    return column === null && (json === null || json === undefined);
  if (typeof json === "boolean") return /^(?:t|true|1|b'1')$/i.test(column) === json;
  if (typeof json === "number") return Number(column) === json;
  if (typeof json === "object") return true;
  if (column === json) return true;
  const date = (v: string) =>
    Date.parse(
      v
        .replace(/^(\d{4}-\d\d-\d\d) /, "$1T")
        .replace(/([T ][\d:.]+)$/, "$1Z")
        .replace(/([+-]\d\d)$/, "$1:00"),
    );
  const [a, b] = [date(column), date(String(json))];
  return /^\d{4}-\d\d-\d\d/.test(column) && Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1000;
}

/** Whether the answer says what was saved: null when they share no field. */
export function matchesSaved(
  changes: RowChanges | null,
  exchange: HttpExchange | null,
): { ok: boolean; field: string | null } | null {
  const body = jsonOf(exchange?.response?.body);
  let compared = 0;
  for (const change of changes?.changes ?? []) {
    if (change.kind === "removed") continue;
    for (const c of change.columns) {
      const field = fieldForColumn(c.column, body);
      // An encoded ID (`ndOMmvVmA2z` for 42) isn't a mismatch.
      if (!field || /id$/i.test(field)) continue;
      compared++;
      if (!sameValue(c.after, (body as Record<string, unknown>)[field])) return { ok: false, field };
    }
  }
  return compared ? { ok: true, field: null } : null;
}

// ---------------------------------------------------------------------------
// Where a query is from

export interface QuerySource {
  path: string;
  /** 0-based. */
  line: number;
  loop: boolean;
}

const LOOP = /\b(?:foreach|for|while)\s*\(|\bfor\s+\w+\s+in\b|\.(?:Select|ForEach|map|forEach)\(\s*async\b|\.each\b/;

/** Whether a loop runs the line `at`: one opened on it, or above it and less indented. */
export function inLoop(lines: readonly string[], at: number): boolean {
  const indent = (l: string) => /^\s*/.exec(l)![0].length;
  if (LOOP.test(lines[at] ?? "")) return true;
  let own = indent(lines[at] ?? "");
  for (let i = at - 1; i >= Math.max(0, at - 40) && own > 0; i--) {
    const line = lines[i]!;
    if (/^[\s{}()]*$/.test(line) || indent(line) >= own) continue;
    own = indent(line);
    if (LOOP.test(line)) return true;
  }
  return false;
}

/** The line of `text` that reads or writes `table`, and whether a loop runs it. */
export function queryLine(
  text: string,
  query: Pick<SqlQuery, "tables" | "verb">,
): { line: number; loop: boolean } | null {
  const lines = text.split("\n");
  const table = query.tables[0];
  if (!table) return null;
  const noun = table.replace(/^.*\./, "").replace(/_/g, "");
  const stem = noun.replace(/(?:ies|y)$/i, "(?:y|ies)").replace(/s$/i, "");
  const mention = new RegExp(
    String.raw`\b(?:db|_?\w*[cC]ontext|_?\w*[rR]epository|objects|session|prisma|[A-Z]\w*)\b[^;]*\.?${stem}s?\b`,
    "i",
  );
  const at = lines.findIndex(
    (l) => mention.test(l) && !/^\s*(?:using|import|from|\/\/|#|\*|namespace|public|private|class)\b/.test(l),
  );
  if (at < 0) return null;
  return { line: at, loop: inLoop(lines, at) };
}

/** EF Core's `TagWithCallSite`, Rails' and others' `-- File: path:line`, else the handler's own line. */
export async function sourceOfQuery(query: SqlQuery, entry: EndpointEntry | null): Promise<QuerySource | null> {
  if (query.source) {
    const text = await readText(query.source.path);
    return { ...query.source, loop: !!text && inLoop(text.split("\n"), query.source.line) };
  }
  const tag = /--\s*(?:File:\s*)?(\/\S+?):(\d+)\b/.exec(query.sql);
  if (tag) return { path: tag[1]!, line: Number(tag[2]) - 1, loop: false };
  if (!entry) return null;
  const text = await readText(entry.path);
  const found = text && queryLine(text, query);
  return found ? { path: entry.path, ...found } : null;
}
