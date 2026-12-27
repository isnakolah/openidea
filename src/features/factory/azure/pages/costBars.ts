/** The month's daily cost as bars on one axis, and the shares of the lists. Pure. */
import type { AzCostItem, AzCostPoint } from "@/platform/ipc";

/** Round steps for an axis from 0: 0, 50, 100, 150 for a top of 140. At least one step above 0. */
export function niceTicks(max: number, steps = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const rough = max / steps;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * power).find((s) => s >= rough) ?? 10 * power;
  const top = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 1e6; v += step) ticks.push(Number(v.toFixed(10)));
  return ticks;
}

/** `YYYY-MM-DD` of the day of `ms`, in local time. */
export function isoDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** A `YYYY-MM-DD` day at its local midnight, in ms; `null` when it does not read. */
export function dayMs(date: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null;
}

export interface CostBar {
  date: string;
  /** The day of the month, for the axis. */
  day: number;
  amount: number;
  /** Today: not over yet, so not complete. */
  partial: boolean;
  /** Height as a share of the axis, 0–1. */
  height: number;
  /** The axis names this day: the first, every fifth and the last. */
  labelled: boolean;
}

export interface CostChart {
  bars: CostBar[];
  ticks: number[];
  top: number;
  /** The average of the complete days; `null` without one. */
  average: number | null;
}

/** Bars of `daily` on one axis from 0, today marked as not complete. */
export function costChart(daily: readonly AzCostPoint[], today: string): CostChart {
  const complete = daily.filter((p) => p.date.slice(0, 10) !== today);
  const average = complete.length ? complete.reduce((sum, p) => sum + (p.amount ?? 0), 0) / complete.length : null;
  const ticks = niceTicks(Math.max(0, ...daily.map((p) => p.amount ?? 0), average ?? 0));
  const top = ticks.at(-1)!;
  const last = daily.length - 1;
  const bars = daily.map((p, i): CostBar => {
    const day = Number(p.date.slice(8, 10)) || i + 1;
    return {
      date: p.date.slice(0, 10),
      day,
      amount: p.amount ?? 0,
      partial: p.date.slice(0, 10) === today,
      height: top > 0 ? Math.max(0, p.amount ?? 0) / top : 0,
      labelled: i === 0 || i === last || day % 5 === 0,
    };
  });
  return { bars, ticks, top, average };
}

export interface CostShare {
  name: string;
  id: string;
  kind: AzCostItem["kind"];
  amount: number;
  /** Of the total of all items, 0–1. */
  share: number;
  /** Against the largest item, 0–1: the length of its bar. */
  length: number;
}

/** The items, most expensive first, with their share of the whole and against the largest. */
export function costShares(items: readonly AzCostItem[]): CostShare[] {
  const sorted = [...items].sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));
  const total = sorted.reduce((sum, i) => sum + Math.max(0, i.amount ?? 0), 0);
  const largest = Math.max(0, sorted[0]?.amount ?? 0);
  return sorted.map((i) => ({
    name: i.name,
    id: i.id,
    kind: i.kind,
    amount: i.amount ?? 0,
    share: total > 0 ? Math.max(0, i.amount ?? 0) / total : 0,
    length: largest > 0 ? Math.max(0, i.amount ?? 0) / largest : 0,
  }));
}
