/** The Cost page's budgets and movers. Pure. */
import type { AzBudget, AzCostMove, AzCostReport } from "@/platform/ipc";
import type { AzState } from "../parts/Mark";

/** Over its amount fails; a forecast at 90 % or more is to watch. */
export function budgetState(b: Pick<AzBudget, "amount" | "currentSpend" | "forecastSpend">): AzState {
  const amount = b.amount ?? 0;
  const spent = b.currentSpend ?? 0;
  if (!(amount > 0)) return "notYet";
  if (spent >= amount) return "failing";
  if ((b.forecastSpend ?? spent) >= amount * 0.9) return "watch";
  return "healthy";
}

/** Spent and forecast as shares of the amount, 0–1, for a meter. */
export function budgetShares(b: Pick<AzBudget, "amount" | "currentSpend" | "forecastSpend">): {
  spent: number;
  forecast: number | null;
} {
  const amount = b.amount ?? 0;
  const share = (v: number) => (amount > 0 ? Math.min(1, Math.max(0, v / amount)) : 0);
  return { spent: share(b.currentSpend ?? 0), forecast: b.forecastSpend === null ? null : share(b.forecastSpend) };
}

/** The moves of one dimension: increases (biggest first) and decreases (biggest first). */
export function movesOf(
  moves: readonly AzCostMove[],
  dimension: "resource" | "service",
): { up: AzCostMove[]; down: AzCostMove[] } {
  const mine = moves.filter((m) => m.dimension === dimension);
  return {
    up: mine.filter((m) => (m.delta ?? 0) > 0).sort((a, b) => (b.delta ?? 0) - (a.delta ?? 0)),
    down: mine.filter((m) => (m.delta ?? 0) < 0).sort((a, b) => (a.delta ?? 0) - (b.delta ?? 0)),
  };
}

/** This month's complete days against the same days of last month: the change as a share; `null` without both. */
export function vsLastMonth(report: Pick<AzCostReport, "daily" | "lastMonthSameDays">, today: string): number | null {
  const now = report.daily.filter((p) => p.date.slice(0, 10) < today).reduce((sum, p) => sum + (p.amount ?? 0), 0);
  const last = report.lastMonthSameDays ?? 0;
  if (!(last > 0) || !(now > 0)) return null;
  return now / last - 1;
}
