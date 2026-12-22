/** The limits as an owner types them, and what a meter says. */
import { tx } from "@/platform/i18n";
import type { CleanupReceipt, FactorySnapshot, Limits, Meter, TaskDetail, Usage } from "@/platform/ipc";
import { dollars } from "../shared/format";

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

type Field = keyof LimitsDraft;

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
    m.enforced ? tx`Enforced on ${host.name}` : tx("Counted by the factory, which holds new starts");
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
      held: spend.limit === null ? tx("No limit set") : tx("Counted by the factory, which holds new starts"),
    },
  ];
}

/** Receipts newest first, each with the task it was written for. */
export const receipts = (details: ReadonlyMap<number, TaskDetail>): { task: number; receipt: CleanupReceipt }[] =>
  [...details.values()]
    .flatMap((d) => (d.cleanup ? [{ task: d.card.id, receipt: d.cleanup }] : []))
    .sort((a, b) => b.receipt.atMs - a.receipt.atMs);
