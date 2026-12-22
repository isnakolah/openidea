/** The limits as an owner types them, and what a meter says. */
import { tx, useI18n } from "@/platform/i18n";
import type {
  CleanupReceipt,
  FactorySnapshot,
  Limits,
  Meter,
  PlanWindow,
  TaskDetail,
  Usage,
  UsagePart,
  WaitingStart,
} from "@/platform/ipc";
import { clock, dollars } from "../shared/format";

export interface LimitsDraft {
  spendUsd: string;
  cpuCores: string;
  memoryGb: string;
  diskGb: string;
  builders: string;
  testers: string;
  /** `2027-01-08`, or empty for no review date. */
  review: string;
}

export type Field = keyof LimitsDraft;

const text = (n: number | null) => (n === null ? "" : String(n));
const pad = (n: number) => String(n).padStart(2, "0");

export const dateOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const draftOf = (l: Limits): LimitsDraft => ({
  spendUsd: text(l.spendUsd),
  cpuCores: text(l.cpuCores),
  memoryGb: text(l.memoryGb),
  diskGb: text(l.diskGb),
  builders: String(l.builders),
  testers: String(l.testers),
  review: l.reviewMs === null ? "" : dateOf(l.reviewMs),
});

export interface ReadLimits {
  /** `null` while a field is wrong. */
  limits: Limits | null;
  errors: Partial<Record<Field, string>>;
}

/** Reads the form. An empty field is no limit; the number of people is always needed. */
export function readLimits(draft: LimitsDraft, before: Limits, nowMs: number): ReadLimits {
  const errors: ReadLimits["errors"] = {};
  const amount = (field: Field, whole = false): number | null => {
    const typed = draft[field].trim().replace(",", ".");
    if (!typed) return null;
    const n = /^\d+(\.\d+)?$/.test(typed) ? Number(typed) : NaN;
    if (!Number.isFinite(n)) errors[field] = tx("Type a number, or leave it empty for no limit");
    else if (n <= 0) errors[field] = tx("Type more than 0. To stop the work, pause the factory");
    else if (whole && !Number.isInteger(n)) errors[field] = tx("Type a whole number");
    return n;
  };
  const people = (field: "builders" | "testers"): number => {
    const typed = draft[field].trim();
    const n = /^\d+$/.test(typed) ? Number(typed) : NaN;
    if (!(n >= 1 && n <= 20)) errors[field] = tx("Type a number from 1 to 20");
    return n;
  };
  let reviewMs: number | null = null;
  if (draft.review) {
    // The day alone was typed: an unchanged day keeps its hour.
    const same = before.reviewMs !== null && dateOf(before.reviewMs) === draft.review;
    reviewMs = same ? before.reviewMs : new Date(`${draft.review}T09:00`).getTime();
    if (Number.isNaN(reviewMs)) errors.review = tx("Type a date");
    else if (!same && reviewMs! <= nowMs) errors.review = tx("Choose a day after today");
  }
  const limits: Limits = {
    spendUsd: amount("spendUsd"),
    cpuCores: amount("cpuCores", true),
    memoryGb: amount("memoryGb"),
    diskGb: amount("diskGb"),
    builders: people("builders"),
    testers: people("testers"),
    reviewMs,
  };
  return { limits: Object.keys(errors).length ? null : limits, errors };
}

/** What the new limits do at once: a limit under today's use holds new starts, it stops nobody. */
export function consequences(limits: Limits, usage: Usage | null): string[] {
  if (!usage) return [];
  const under = (limit: number | null, meter: Meter, name: string) =>
    limit !== null && limit <= meter.used
      ? [tx`${tx(name)}: this is at or under what is used now. Nothing new starts until use drops.`]
      : [];
  return [
    ...under(limits.spendUsd, usage.spendUsd, "Spend"),
    ...under(limits.cpuCores, usage.cpuCores, "Processor"),
    ...under(limits.memoryGb, usage.memoryGb, "Memory"),
    ...under(limits.diskGb, usage.diskGb, "Disk"),
  ];
}

export interface MeterRow {
  id: "cpuCores" | "memoryGb" | "diskGb" | "spendUsd";
  name: string;
  meter: Meter;
  /** "11 of 16 GB". */
  use: string;
  /** "13 GB reserved · peak 13.4 GB". */
  more: string;
  /** Who holds the limit. */
  held: string;
}

const round = (n: number) => String(Math.round(n * 10) / 10);

export function meterRows(usage: Usage, host: FactorySnapshot["host"]): MeterRow[] {
  const enforced = (m: Meter) =>
    m.enforced ? tx`New starts on ${host.name} wait at it` : tx("Measured, not enforced");
  const units = (
    id: MeterRow["id"],
    name: string,
    unit: (n: string) => string,
    of: (a: string, b: string) => string,
  ): MeterRow => {
    const m = usage[id];
    const use = m.limit === null ? unit(round(m.used)) : of(round(m.used), round(m.limit));
    return {
      id,
      name,
      meter: m,
      use: m.estimate ? tx`${use}, not measured lately` : use,
      more: tx`${unit(round(m.reserved))} reserved · peak today ${unit(round(m.peak))}`,
      held: m.limit === null ? tx("No limit set") : enforced(m),
    };
  };
  const spend = usage.spendUsd;
  const used = spend.limit === null ? dollars(spend.used) : tx`${dollars(spend.used)} of ${dollars(spend.limit)}`;
  return [
    units(
      "cpuCores",
      "Processor",
      (n) => tx`${n} cores`,
      (a, b) => tx`${a} of ${b} cores`,
    ),
    units(
      "memoryGb",
      "Memory",
      (n) => tx`${n} GB`,
      (a, b) => tx`${a} of ${b} GB`,
    ),
    units(
      "diskGb",
      "Disk",
      (n) => tx`${n} GB`,
      (a, b) => tx`${a} of ${b} GB`,
    ),
    {
      id: "spendUsd",
      name: "Spend",
      meter: spend,
      // A cost nobody reported is never counted as nothing.
      use: spend.estimate ? tx`At least ${used}` : used,
      more: tx`${dollars(spend.reserved)} with what running tasks may still use`,
      held: spend.limit === null ? tx("No limit set") : enforced(spend),
    },
  ];
}

// ---------------------------------------------------------------------------------------------
// The ring and the popup

/** The status bar's ring: the popup opens over it, and its dialogs give the focus back to it. */
export const limitsRing: { current: HTMLButtonElement | null } = { current: null };

export type Tone = "ok" | "near" | "full";

export const shareOf = (used: number, limit: number | null) =>
  limit === null || limit <= 0 ? 0 : Math.max(0, (used / limit) * 100);

/** From four fifths on a limit is near. */
export const toneOf = (percent: number): Tone => (percent >= 100 ? "full" : percent >= 80 ? "near" : "ok");

interface Tight {
  id: MeterRow["id"] | "plan";
  percent: number;
  tone: Tone;
}

/** The limit that is used the most; `null` when there is none. */
export function tightest(usage: Usage, nowMs: number): Tight | null {
  const all: { id: Tight["id"]; percent: number }[] = (["memoryGb", "cpuCores", "diskGb", "spendUsd"] as const)
    .filter((id) => usage[id].limit !== null)
    .map((id) => ({ id, percent: shareOf(usage[id].used, usage[id].limit) }));
  for (const w of plansNow(usage, nowMs)) all.push({ id: "plan", percent: w.usedPercent });
  const top = all.reduce<(typeof all)[number] | null>((a, b) => (a && a.percent >= b.percent ? a : b), null);
  return top && { ...top, tone: toneOf(top.percent) };
}

/** What the ring's tooltip says: the tightest limit, and what waits. */
export function ringText(usage: Usage, nowMs: number): string {
  const top = tightest(usage, nowMs);
  const said = top ? tightText(top) : tx("Limits: none is set");
  const n = usage.queue?.length ?? 0;
  if (n === 0) return said;
  return n === 1 ? tx`${said}, 1 start waits` : tx`${said}, ${n} starts wait`;
}

function tightText({ id, percent, tone }: Tight): string {
  // Rounding must not claim a limit is reached.
  const at = Math.min(99, Math.round(percent));
  const full = tone === "full";
  switch (id) {
    case "cpuCores":
      return full ? tx("Limits: the processor is at its limit") : tx`Limits: the processor is the fullest, at ${at}%`;
    case "memoryGb":
      return full ? tx("Limits: memory is at its limit") : tx`Limits: memory is the fullest, at ${at}%`;
    case "diskGb":
      return full ? tx("Limits: the disk is at its limit") : tx`Limits: the disk is the fullest, at ${at}%`;
    case "spendUsd":
      return full ? tx("Limits: the spend is at its limit") : tx`Limits: the spend is the fullest, at ${at}%`;
    case "plan":
      return full ? tx("Limits: the plan is used up") : tx`Limits: the plan is the fullest, at ${at}%`;
  }
}

const HOUR = 3_600_000;
const WINDOWS: Record<string, { name: string; ms: number }> = {
  five_hour: { name: "5 hours", ms: 5 * HOUR },
  seven_day: { name: "Week", ms: 7 * 24 * HOUR },
  seven_day_opus: { name: "Week, Opus", ms: 7 * 24 * HOUR },
  seven_day_sonnet: { name: "Week, Sonnet", ms: 7 * 24 * HOUR },
};

/** A window that has ended says nothing about the present. */
const plansNow = (usage: Usage, nowMs: number): PlanWindow[] =>
  (usage.plans ?? []).filter((w) => w.resetsMs === null || w.resetsMs > nowMs);

interface PlanRow {
  id: string;
  provider: string;
  name: string;
  percent: number;
  /** Where an even use of the window would stand now. */
  pace: number | null;
  /** "16:10", "Mon 09:00". */
  resets: string | null;
  tone: Tone;
}

export function planRows(usage: Usage, nowMs: number): PlanRow[] {
  return plansNow(usage, nowMs).map((w) => {
    const known = WINDOWS[w.window];
    const percent = Math.min(100, Math.max(0, w.usedPercent));
    const left = w.resetsMs === null ? null : w.resetsMs - nowMs;
    return {
      id: `${w.provider}:${w.window}`,
      provider: w.provider.charAt(0).toUpperCase() + w.provider.slice(1),
      name: known ? tx(known.name) : w.window.replaceAll("_", " "),
      percent,
      pace: known && left !== null ? Math.min(100, Math.max(0, (1 - left / known.ms) * 100)) : null,
      resets: w.resetsMs === null ? null : resetTime(w.resetsMs, nowMs),
      tone: percent >= 90 ? "full" : percent >= 75 ? "near" : "ok",
    };
  });
}

function resetTime(ms: number, nowMs: number): string {
  if (dateOf(ms) === dateOf(nowMs)) return clock(ms);
  const weekday = new Intl.DateTimeFormat(useI18n.getState().locale, { weekday: "short" }).format(ms);
  return `${weekday} ${clock(ms)}`;
}

interface SpendNow {
  today: number;
  week: number;
  /** The last seven days, today last; a day without a record is 0. */
  days: { day: string; usd: number }[];
  /** Tasks whose cost nobody reported. */
  missing: number;
}

export function spendNow(usage: Usage, nowMs: number): SpendNow {
  const byDay = new Map(usage.days.map((d) => [d.day, d.usd]));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(nowMs);
    d.setDate(d.getDate() - (6 - i));
    const day = dateOf(d.getTime());
    return { day, usd: byDay.get(day) ?? 0 };
  });
  return {
    today: days[6]!.usd,
    week: days.reduce((sum, d) => sum + d.usd, 0),
    days,
    missing: usage.byTask.filter((t) => t.usd === null).length,
  };
}

/** The IDE, the worktrees with the largest first, and the main checkout; the rest as one. */
export function partsShown(parts: readonly UsagePart[], most = 8): { shown: UsagePart[]; rest: UsagePart[] } {
  const of = (place: UsagePart["place"]) => parts.filter((p) => p.place === place);
  const trees = of("worktree").sort((a, b) => b.memoryGb - a.memoryGb || (b.diskGb ?? 0) - (a.diskGb ?? 0));
  return { shown: [...of("ide"), ...trees.slice(0, most), ...of("main")], rest: trees.slice(most) };
}

/** What waits, in its order: "#53 Staff view of the day and the tests of #45". */
export function queueText(queue: readonly WaitingStart[], cards: FactorySnapshot["cards"]): string {
  const names = queue.map((s) => {
    const n = s.task === null ? null : String(s.task);
    switch (s.kind) {
      case "task": {
        const title = cards.find((c) => c.id === s.task)?.title;
        return title ? `#${n} ${title}` : `#${n}`;
      }
      case "session":
        return n ? tx`the next session of #${n}` : tx("a session");
      case "check":
        return n ? tx`the tests of #${n}` : tx("a test run");
      case "build":
        return n ? tx`a build of #${n}` : tx("a build");
      case "server":
        return n ? tx`a dev server of #${n}` : tx("a dev server");
      case "landing":
        return n ? tx`the landing of #${n}` : tx("a landing");
    }
  });
  return new Intl.ListFormat(useI18n.getState().locale, { type: "conjunction" }).format(names);
}

/** Why the first in line waits: the limit that is reached, else the factory's own words. */
export function reasonOf(first: WaitingStart, usage: Usage): string {
  const full = (id: MeterRow["id"]) => shareOf(usage[id].used, usage[id].limit) >= 100;
  if (first.reason === "memory" && full("memoryGb")) return tx("Memory is at its limit.");
  if (first.reason === "disk" && full("diskGb")) return tx("The disk is at its limit.");
  if (first.reason === "spend" && full("spendUsd")) return tx("The spend is at its limit.");
  if (first.reason === "capacity" && full("cpuCores")) return tx("The processor is at its limit.");
  return first.text;
}

/** Receipts newest first, each with the task it was written for. */
export const receipts = (details: ReadonlyMap<number, TaskDetail>): { task: number; receipt: CleanupReceipt }[] =>
  [...details.values()]
    .flatMap((d) => (d.cleanup ? [{ task: d.card.id, receipt: d.cleanup }] : []))
    .sort((a, b) => b.receipt.atMs - a.receipt.atMs);
