/**
 * A pipeline log read in pages: the tail first, earlier pages on demand, and a running step's new
 * lines merged in. Pure: what to read next and how the pages join.
 */
import type { AdoLogPage } from "@/platform/ipc";

/** Lines one read asks for. */
export const PAGE_LINES = 1000;
/** The most lines kept in the view at once. */
export const MAX_KEPT = 50_000;

export interface LogBuffer {
  /** The number of the first kept line, from 1. */
  first: number;
  lines: string[];
  /** How many lines the log has (what was read when it is not `counted`). */
  total: number;
  counted: boolean;
}

export const fromPage = (page: AdoLogPage): LogBuffer => ({
  first: page.firstLine,
  lines: page.lines,
  total: page.totalLines,
  counted: page.counted,
});

/** The lines before the kept ones to read next; `null` at the start of the log or when the view is full. */
export function earlierRange(buf: LogBuffer, page = PAGE_LINES): { start: number; end: number } | null {
  if (buf.first <= 1 || buf.lines.length >= MAX_KEPT || !buf.counted) return null;
  const end = buf.first - 1;
  return { start: Math.max(1, end - page + 1), end };
}

/** `buf` with an earlier page in front; lines it already has are not doubled. */
export function prepend(buf: LogBuffer, page: AdoLogPage): LogBuffer {
  const pageEnd = page.firstLine + page.lines.length;
  if (page.firstLine >= buf.first || pageEnd < buf.first) return buf;
  const keep = page.lines.slice(0, buf.first - page.firstLine);
  return { ...buf, first: page.firstLine, lines: [...keep, ...buf.lines], total: Math.max(buf.total, page.totalLines) };
}

/** `buf` with a newer read of the tail: joined where they meet, else the tail alone. */
export function mergeTail(buf: LogBuffer, page: AdoLogPage): LogBuffer {
  const end = buf.first + buf.lines.length;
  if (page.firstLine < buf.first || page.firstLine > end) return fromPage(page);
  return {
    first: buf.first,
    lines: [...buf.lines.slice(0, page.firstLine - buf.first), ...page.lines],
    total: Math.max(page.totalLines, page.firstLine - 1 + page.lines.length),
    counted: page.counted,
  };
}

export type LineKind = "error" | "warning" | "section" | "command" | "plain";

const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\s?/;

/** A line without the timestamp Azure DevOps puts in front. */
export const withoutStamp = (line: string): string => line.replace(STAMP, "");

/** What a line is, by Azure DevOps's own markers. */
export function lineKind(line: string): LineKind {
  const text = withoutStamp(line);
  if (text.startsWith("##[error]")) return "error";
  if (text.startsWith("##[warning]")) return "warning";
  if (text.startsWith("##[section]") || text.startsWith("##[group]")) return "section";
  if (text.startsWith("##[command]")) return "command";
  return "plain";
}
