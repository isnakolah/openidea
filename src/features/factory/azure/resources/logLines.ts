/**
 * The live log stream of a container app, as pure parts: the ring of lines kept (the newest 5,000,
 * as the log pane keeps), which lines a filter lets through, a line as the pane shows it, and the
 * errors among them.
 */
import type { AzLogLine } from "@/platform/ipc";

/** The most lines kept; older ones drop off the front. */
export const MAX_LOG_LINES = 5000;
/** How often the stream asks for new lines while it runs, and sooner while more are waiting. */
export const POLL_MS = 5000;
export const CATCH_UP_MS = 1000;

/** `ring` with `added` at the end, the oldest dropped beyond `cap`. */
export function appendRing<T>(ring: readonly T[], added: readonly T[], cap = MAX_LOG_LINES): T[] {
  if (added.length >= cap) return added.slice(added.length - cap);
  const next = ring.length + added.length > cap ? ring.slice(ring.length + added.length - cap) : ring.slice();
  next.push(...added);
  return next;
}

export interface LogFilter {
  /** Words that must all appear, in any case, in the message, the revision or the replica. */
  text: string;
  console: boolean;
  system: boolean;
}

/** Whether `line` passes `filter`. */
export function passes(line: AzLogLine, filter: LogFilter): boolean {
  if (line.source === "console" ? !filter.console : !filter.system) return false;
  const words = filter.text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${line.message}\n${line.revision}\n${line.replica}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `10:58:04` in local time; empty when the time does not read. */
export function lineClock(at: string): string {
  const ms = Date.parse(at);
  if (Number.isNaN(ms)) return "";
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** The part of a replica name after its revision's: `ca-x--r7-5d9f-abc` of `ca-x--r7` is `5d9f-abc`. */
export function shortReplica(replica: string, revision: string): string {
  if (revision && replica.startsWith(`${revision}-`)) return replica.slice(revision.length + 1);
  return replica;
}

/**
 * A line as the pane shows it: time, the replica when there are several, and the message. A system
 * line says its level in capitals and `[system]`, so the pane colours it by level like other logs.
 */
export function lineText(line: AzLogLine, withReplica: boolean): string {
  const parts = [lineClock(line.at)];
  if (withReplica && line.replica) parts.push(shortReplica(line.replica, line.revision));
  if (line.source === "system") {
    parts.push(line.level ? `${line.level.toUpperCase()} [system]` : "[system]");
  }
  parts.push(line.message);
  return parts.filter(Boolean).join("  ");
}

const ERROR_WORDS = /\b(?:error|err|fatal|critical|exception|unhandled|fail(?:ed|ure)?)\b/i;

/** Whether a line reports an error: a system line by its level, a console line by its words. */
export function isError(line: AzLogLine): boolean {
  if (line.source === "system") return line.level === "error";
  return ERROR_WORDS.test(line.message);
}

/** A key that tells lines apart, to drop one that a batch repeats. */
export const lineKey = (line: AzLogLine): string =>
  `${line.at}\u0000${line.source}\u0000${line.replica}\u0000${line.message}`;

/** The lines of `batch` that are not among the last lines of `ring` (a batch can overlap the one before). */
export function newLines(ring: readonly AzLogLine[], batch: readonly AzLogLine[], window = 200): AzLogLine[] {
  if (!ring.length) return batch.slice();
  const seen = new Set(ring.slice(-window).map(lineKey));
  return batch.filter((l) => !seen.has(lineKey(l)));
}
