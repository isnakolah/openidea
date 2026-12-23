/** The record of use as the page lists it: newest first, what repeats on a day under one line. */
import type { UsageKind, UsageRecord } from "@/platform/ipc";
import { dateOf } from "./limits";

export interface RecordGroup {
  key: string;
  /** Newest first. */
  lines: UsageRecord[];
  /** What lines of different words have in common; `null` when they all say the same. */
  title: string | null;
  bytes: number | null;
}

/** Things of one kind that are each about another task. */
const TITLES: Partial<Record<UsageKind, string>> = {
  start: "Tasks started",
  wait: "Starts waited in line",
  cleanup: "Finished work was cleaned up",
  peak: "New peaks",
};

/** A limit that is reached again says it with other numbers. */
const repeats = ({ kind, text }: UsageRecord): string =>
  TITLES[kind] ? "" : kind === "limitReached" ? text.replace(/\d+(?:[.,]\d+)?/g, "0") : text;

export function groupRecord(record: readonly UsageRecord[]): RecordGroup[] {
  const groups = new Map<string, UsageRecord[]>();
  for (const line of [...record].sort((a, b) => b.atMs - a.atMs)) {
    const key = `${dateOf(line.atMs)}:${line.kind}:${repeats(line)}`;
    const lines = groups.get(key);
    if (lines) lines.push(line);
    else groups.set(key, [line]);
  }
  return [...groups].map(([key, lines]) => {
    const [first] = lines;
    const same = lines.every((l) => l.text === first!.text);
    const measured = lines.flatMap((l) => (l.bytes === null ? [] : [l.bytes]));
    return {
      key,
      lines,
      title: lines.length > 1 && !same ? (TITLES[first!.kind] ?? null) : null,
      bytes: measured.length ? measured.reduce((n, b) => n + b, 0) : null,
    };
  });
}
