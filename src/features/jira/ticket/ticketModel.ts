/**
 * The ticket tab's pure parts: its editor input, the ticket file split into the title, the body
 * and the side column's sections, the status lane, which rendered blocks changed since Jira's
 * copy ("edited by Claude"), and the line diff "Update in Jira" shows before sending.
 */
import type { EditorInput } from "@/workbench/contributions";
import { isIssueKey } from "./ticketData";

export const TICKET_KIND = "jira.ticket";

export interface TicketInputData {
  key: string;
}

export function ticketInput(key: string): EditorInput {
  const k = key.trim().toUpperCase();
  return { kind: TICKET_KIND, key: `${TICKET_KIND}:${k}`, data: { key: k } satisfies TicketInputData };
}

export function ticketKeyOfInput(input: EditorInput): string | null {
  const key = (input.data as Partial<TicketInputData> | undefined)?.key;
  return typeof key === "string" && isIssueKey(key) ? key : null;
}

/** The chip the agent message gets while the tab is open. */
export const ticketChipLabel = (key: string) => `${key} · ticket`;

export interface TicketParts {
  /** The first `# ` heading: the summary. */
  title: string | null;
  /** The description without the side column's sections. */
  main: string;
  outOfScope: string | null;
  questions: string | null;
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const FENCE = /^\s*(```|~~~)/;
const SIDE: { part: "outOfScope" | "questions"; test: RegExp }[] = [
  { part: "outOfScope", test: /^(out of scope|not in scope|non-goals)\b/i },
  { part: "questions", test: /^open questions?\b/i },
];

/** Splits a ticket file: the title, the body, and the "Out of scope" and "Open questions" sections. */
export function splitTicket(text: string): TicketParts {
  const lines = text.replace(/^﻿/, "").split("\n");
  let title: string | null = null;
  let start = 0;
  while (start < lines.length && !lines[start]!.trim()) start++;
  const first = lines[start] !== undefined ? HEADING.exec(lines[start]!) : null;
  if (first && first[1] === "#") {
    title = first[2]!.trim();
    start++;
  }
  const main: string[] = [];
  const side: Record<"outOfScope" | "questions", string[]> = { outOfScope: [], questions: [] };
  let into: "outOfScope" | "questions" | null = null;
  let level = 0;
  let fenced = false;
  for (const line of lines.slice(start)) {
    if (FENCE.test(line)) fenced = !fenced;
    const h = fenced ? null : HEADING.exec(line);
    if (h) {
      const depth = h[1]!.length;
      if (into && depth <= level) into = null;
      const found = SIDE.find((s) => s.test.test(h[2]!.trim()));
      if (!into && found) {
        into = found.part;
        level = depth;
        continue;
      }
    }
    (into ? side[into] : main).push(line);
  }
  const join = (l: string[]) => l.join("\n").trim() || null;
  return { title, main: join(main) ?? "", outOfScope: join(side.outOfScope), questions: join(side.questions) };
}

/** The ticket file's title (its first `# ` heading) and the description after it, as sent to Jira. */
export function ticketBody(text: string): { title: string | null; body: string } {
  const trimmed = text.replace(/^\uFEFF/, "").replace(/^\s+/, "");
  const nl = trimmed.indexOf("\n");
  const first = nl < 0 ? trimmed : trimmed.slice(0, nl);
  if (first.startsWith("# "))
    return { title: first.slice(2).trim(), body: (nl < 0 ? "" : trimmed.slice(nl + 1)).trim() };
  return { title: null, body: trimmed.trim() };
}

/** The statuses the side column's lane shows, the current one included, in workflow order. */
export function statusLane(
  current: string | null,
  transitions: Record<string, string> | null | undefined,
): { name: string; current: boolean }[] {
  const names = ["To Do", transitions?.start || "In Progress", transitions?.review || "Review"];
  names.push(transitions?.merged || "Testing", "Done");
  const lane: string[] = [];
  for (const n of names) if (!lane.some((l) => l.toLowerCase() === n.toLowerCase())) lane.push(n);
  const now = current?.trim();
  if (now && !lane.some((l) => l.toLowerCase() === now.toLowerCase())) {
    const done = /done|closed|resolved/i.test(now);
    lane.splice(done ? lane.length : 1, 0, now);
  }
  return lane.map((name) => ({ name, current: !!now && name.toLowerCase() === now.toLowerCase() }));
}

const normalized = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Which of `current` blocks (their text, in order) are not among `base`'s: each base text
 * matches one current block at most, so a repeated paragraph added counts as changed.
 */
export function changedBlocks(base: readonly string[], current: readonly string[]): number[] {
  const left = new Map<string, number>();
  for (const b of base) {
    const k = normalized(b);
    if (k) left.set(k, (left.get(k) ?? 0) + 1);
  }
  const out: number[] = [];
  current.forEach((c, i) => {
    const k = normalized(c);
    if (!k) return;
    const n = left.get(k) ?? 0;
    if (n > 0) left.set(k, n - 1);
    else out.push(i);
  });
  return out;
}

/** The blocks of rendered Markdown whose text is compared: paragraphs, headings, list items, rows, code. */
export const TEXT_BLOCKS = "p, h1, h2, h3, h4, h5, h6, li, tr, pre";

/** A block's own text: a list item without its nested lists, a paragraph inside an item left to the item. */
export function blockTexts(root: ParentNode): { el: Element; text: string }[] {
  const out: { el: Element; text: string }[] = [];
  for (const el of root.querySelectorAll(TEXT_BLOCKS)) {
    if (el.tagName === "P" && el.closest("li")) continue;
    if (el.tagName === "LI" && el.querySelector("ul, ol")) {
      const copy = el.cloneNode(true) as Element;
      for (const nested of copy.querySelectorAll("ul, ol")) nested.remove();
      out.push({ el, text: copy.textContent ?? "" });
    } else out.push({ el, text: el.textContent ?? "" });
  }
  return out;
}

export type DiffLine = { kind: "same" | "added" | "removed"; text: string };

/** A line diff (longest common subsequence), for the wiki markup "Update in Jira" sends. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.replace(/\r\n/g, "\n").split("\n");
  const b = after.replace(/\r\n/g, "\n").split("\n");
  // Trim the common head and tail so the table stays small for long descriptions.
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  const lcs: number[][] = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      lcs[i]![j] = x[i] === y[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const mid: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) {
      mid.push({ kind: "same", text: x[i]! });
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) mid.push({ kind: "removed", text: x[i++]! });
    else mid.push({ kind: "added", text: y[j++]! });
  }
  while (i < x.length) mid.push({ kind: "removed", text: x[i++]! });
  while (j < y.length) mid.push({ kind: "added", text: y[j++]! });
  return [
    ...a.slice(0, head).map((text) => ({ kind: "same" as const, text })),
    ...mid,
    ...a.slice(a.length - tail).map((text) => ({ kind: "same" as const, text })),
  ];
}

/** The diff with unchanged runs longer than `context` lines on each side folded to a count. */
export function foldDiff(lines: readonly DiffLine[], context = 2): (DiffLine | { kind: "fold"; count: number })[] {
  const keep = lines.map((l) => l.kind !== "same");
  const near = lines.map((_, i) => {
    for (let d = -context; d <= context; d++) if (keep[i + d]) return true;
    return false;
  });
  const out: (DiffLine | { kind: "fold"; count: number })[] = [];
  let folded = 0;
  lines.forEach((l, i) => {
    if (near[i]) {
      if (folded) out.push({ kind: "fold", count: folded });
      folded = 0;
      out.push(l);
    } else folded++;
  });
  if (folded) out.push({ kind: "fold", count: folded });
  return out;
}

const CRITERIA_HEADING = /^#{1,6}\s+acceptance criteria\b/i;
const LIST_ITEM = /^\s*(?:(\d+)[.)]|[-*+])\s+/;

/** The ticket key of a ticket file's path (`…/tickets/CRT-7.md`), or null. */
export function ticketKeyOfPath(path: string): string | null {
  const name = path.split(/[\\/]/).pop() ?? "";
  const m = /^([A-Z][A-Z0-9_]+-\d+)\.md$/.exec(name);
  return m && isIssueKey(m[1]!) ? m[1]! : null;
}

/**
 * The ticket file with `criterion` added after the last item of its "Acceptance criteria" list,
 * numbered like the items before it; a new section at the end when the file has none.
 */
export function addCriterion(text: string, criterion: string): string {
  const item = criterion.trim().replace(/\s*\n\s*/g, " ");
  if (!item) return text;
  const lines = text.split("\n");
  const at = lines.findIndex((l) => CRITERIA_HEADING.test(l));
  if (at < 0) return `${text.replace(/\s*$/, "")}\n\n## Acceptance criteria\n\n1. ${item}\n`;
  const level = /^#+/.exec(lines[at]!)![0].length;
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++) {
    const h = /^(#{1,6})\s/.exec(lines[i]!);
    if (h && h[1]!.length <= level) {
      end = i;
      break;
    }
  }
  let last = -1;
  for (let i = at + 1; i < end; i++) if (LIST_ITEM.test(lines[i]!)) last = i;
  if (last < 0) {
    lines.splice(at + 1, 0, "", `1. ${item}`);
    return lines.join("\n");
  }
  const m = LIST_ITEM.exec(lines[last]!)!;
  const indent = /^\s*/.exec(lines[last]!)![0];
  const marker = m[1] ? `${Number(m[1]) + 1}.` : lines[last]!.trim()[0]!;
  // The last item may go on over more (indented) lines.
  let after = last + 1;
  while (after < end && lines[after]!.trim() && !LIST_ITEM.test(lines[after]!) && /^\s+/.test(lines[after]!)) after++;
  lines.splice(after, 0, `${indent}${marker} ${item}`);
  return lines.join("\n");
}
