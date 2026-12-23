/** What the Health view counts: its days and its numbers. */
import { create } from "zustand";
import { tx, useI18n } from "@/platform/i18n";
import type { FactorySnapshot, Health, HealthMeasure, HealthNumbers } from "@/platform/ipc";
import { day, duration } from "../shared/format";

export const RANGES = ["thisWeek", "lastWeek", "twoWeeks", "fourWeeks"] as const;
export type Range = (typeof RANGES)[number];

/** The time the numbers are for; kept while other views of the tab are open. */
export const useHealthRange = create<{ range: Range }>(() => ({ range: "thisWeek" }));

export const RANGE_NAMES: Record<Range, string> = {
  thisWeek: "This Week",
  lastWeek: "Last Week",
  twoWeeks: "Last Two Weeks",
  fourWeeks: "Last Four Weeks",
};

/** Whole days, and the day after the last one counted from today. A week on a Monday is not one day long. */
const SPANS: Record<Range, { days: number; end: number }> = {
  thisWeek: { days: 7, end: 1 },
  lastWeek: { days: 7, end: -6 },
  twoWeeks: { days: 14, end: 1 },
  fourWeeks: { days: 28, end: 1 },
};
const PARTS = 7;

export function dayStart(ms: number, days = 0): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime();
}

/** The borders of the seven parts of a range, at midnight here. */
export function edgesOf(range: Range, today: number): number[] {
  const { days, end } = SPANS[range];
  return Array.from({ length: PARTS + 1 }, (_, i) => dayStart(today, end - days + (i * days) / PARTS));
}

const format = (options: Intl.DateTimeFormatOptions) => {
  const { locale } = useI18n.getState();
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, options);
};

/** The last day that ends at `edge`; 25 hours when the clock goes back. */
const before = (edge: number) => dayStart(edge, -1);

/** "16 to 22 December". */
function datesOf(from: number, to: number): string {
  const month = format({ day: "numeric", month: "long" });
  const sameMonth = new Date(from).getMonth() === new Date(to).getMonth();
  // Elsewhere the month may come first or join the day: the language knows how.
  if (useI18n.getState().locale !== "en") return month.formatRange(from, to);
  return `${sameMonth ? new Date(from).getDate() : month.format(from)} to ${month.format(to)}`;
}

export function rangeText(range: Range, edges: readonly number[]): string {
  const dates = datesOf(edges[0]!, before(edges[edges.length - 1]!));
  if (range === "thisWeek") return tx`This week, ${dates}`;
  if (range === "lastWeek") return tx`Last week, ${dates}`;
  if (range === "twoWeeks") return tx`Last two weeks, ${dates}`;
  return tx`Last four weeks, ${dates}`;
}

export const weekday = (ms: number, length: "short" | "long" = "short") => format({ weekday: length }).format(ms);

/** "Mon", or "9 Dec – 12 Dec" when a part has more days. */
function partName(edges: readonly number[], i: number): string {
  const [from, last] = [edges[i]!, before(edges[i + 1]!)];
  if (last > from) return `${day(from)} – ${day(last)}`;
  return `${weekday(from)} ${day(from)}`;
}

export type HealthTone = "ok" | "warn" | "bad" | "info";

interface Bar {
  key: number;
  /** Pixels. */
  height: number;
  state: "none" | "some" | "peak";
  tip: string;
}
interface Tile {
  id: string;
  icon: string;
  tone: HealthTone;
  name: string;
  value: string;
  note: string;
  bars: Bar[];
}

const TALLEST = 18;

function barsOf(values: readonly number[], edges: readonly number[], say: (n: number) => string): Bar[] {
  const top = Math.max(...values, 0);
  const peak = values.indexOf(top);
  return values.map((n, i) => ({
    key: edges[i]!,
    height: n > 0 ? Math.max(2, Math.round((n / top) * TALLEST)) : 2,
    state: n <= 0 ? "none" : i === peak ? "peak" : "some",
    tip: `${partName(edges, i)}: ${say(n)}`,
  }));
}

export const often = (count: number) => (count === 1 ? tx("once") : count === 2 ? tx("twice") : tx`${count} times`);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Waits are compared in minutes until the longest has more of them than anybody reads. */
export function waited(longestMs: number): { minutes: boolean; say: (ms: number) => string } {
  const minutes = longestMs < 100 * MINUTE;
  const inMinutes = (ms: number) => (ms < MINUTE ? duration(ms) : tx`${Math.round(ms / MINUTE)} min`);
  return { minutes, say: minutes ? inMinutes : duration };
}

export function tilesOf({ total: t, parts }: Pick<Health, "total" | "parts">, edges: readonly number[]): Tile[] {
  const bars = (value: (n: HealthNumbers) => number, say: (n: number) => string = String) =>
    barsOf(parts.map(value), edges, say);
  const { done, firstTime, judged, sentBack, sameReason, restarts, restarted, asked, sameAccess } = t;
  const { minutes, say } = waited(t.longestWaitMs);
  // The average before it names the unit; hours are rounded, so that the line fits its tile.
  const longest = minutes ? Math.round(t.longestWaitMs / MINUTE) : duration(Math.round(t.longestWaitMs / HOUR) * HOUR);
  return [
    {
      id: "done",
      icon: "check",
      tone: "ok",
      name: tx("Done"),
      value: done === 1 ? tx("1 task") : tx`${done} tasks`,
      note: done === 0 ? tx("Nothing was finished") : tx`${firstTime} went through first time`,
      bars: bars((n) => n.done),
    },
    {
      id: "sentBack",
      icon: "undo",
      tone: "warn",
      name: tx("Sent back"),
      value: tx`${sentBack} of ${judged}`,
      note:
        sentBack === 0
          ? tx("Nothing came back")
          : sameReason > 1
            ? tx`${sameReason} for the same reason`
            : tx("Each for a reason of its own"),
      bars: bars((n) => n.sentBack),
    },
    {
      id: "restarts",
      icon: "restart",
      tone: "bad",
      name: tx("Restarts"),
      value: String(restarts),
      note:
        restarts === 0
          ? tx("Nobody had to start again")
          : restarted === 1
            ? restarts === 2
              ? tx("both in one task")
              : tx("in one task")
            : tx`in ${restarted} tasks`,
      bars: bars((n) => n.restarts),
    },
    {
      id: "wait",
      icon: "clock",
      tone: "info",
      name: tx("Wait for a Tester"),
      value: t.waits === 0 ? tx("None") : say(t.waitMs),
      note: t.waits === 0 ? tx("Nothing had to wait") : tx`on average, ${longest} at worst`,
      bars: bars(
        (n) => n.waitMs,
        (ms) => (ms > 0 ? say(ms) : tx("no waiting")),
      ),
    },
    {
      id: "asked",
      icon: "bell",
      tone: "warn",
      name: tx("Asked you"),
      value: asked === 0 ? tx("Never") : often(asked),
      note:
        asked === 0
          ? tx("Nothing needed you")
          : sameAccess > 1
            ? tx`${sameAccess} for the same permission`
            : tx("Each about something else"),
      bars: bars((n) => n.asked),
    },
  ];
}

export function measured({ hits, of, ms }: HealthMeasure): string {
  if (ms !== null) return duration(ms);
  return of === 0 ? "–" : tx`${hits} of ${of}`;
}

/** How long the two bars are, in percent: parts of their tasks, or times against the longer one. */
export function compared(before: HealthMeasure, since: HealthMeasure): [number, number] {
  const longest = Math.max(before.ms ?? 0, since.ms ?? 0);
  const percent = ({ hits, of, ms }: HealthMeasure) => {
    const part = ms !== null ? (longest > 0 ? ms / longest : 0) : of > 0 ? hits / of : 0;
    return part > 0 ? Math.max(4, Math.round(part * 100)) : 0;
  };
  return [percent(before), percent(since)];
}

/** Nothing can be answered here: another tool runs it, or its computer is out of reach. */
export const readOnly = (factory: Pick<FactorySnapshot, "external" | "host">) =>
  factory.external !== "none" || !factory.host.connected;

/** The dot on the view's tab. */
export const healthDot = ({ healthWaiting }: FactorySnapshot): string | null =>
  healthWaiting ? tx("The Lead has suggestions") : null;
