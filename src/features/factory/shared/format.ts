/** Times, money and sizes as the factory writes them. */
import { useEffect, useState } from "react";
import type { FactoryHost } from "@/bindings";
import { tx, useI18n, useTx } from "@/platform/i18n";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let fixed: number | null = null;

/** The present; a sample scene stands at its own moment. */
export const now = () => fixed ?? Date.now();
export const setNow = (ms: number | null) => void (fixed = ms);

/** `now()`, read again every half minute while the component is mounted. */
export function useNow(everyMs = 30_000): number {
  const [at, setAt] = useState(now);
  useEffect(() => {
    const timer = setInterval(() => setAt(now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  // A scene starts after the workbench is up: what was mounted before it must not stay at the real date.
  return fixed ?? at;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "38 min", "1 h 12 min", "2 days". */
export function duration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / MINUTE));
  if (minutes < 1) return tx("under a minute");
  if (minutes < 60) return tx`${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 48) return tx`${Math.round(hours / 24)} days`;
  const rest = minutes % 60;
  return rest ? tx`${hours} h ${rest} min` : tx`${hours} h`;
}

/** "10:41". */
export function clock(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const dayStart = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

/** "22 Dec", in the language of the window. */
export function day(ms: number): string {
  const locale = useI18n.getState().locale;
  const tag = locale === "en" ? "en-GB" : locale;
  const sameYear = new Date(ms).getFullYear() === new Date(now()).getFullYear();
  return new Intl.DateTimeFormat(tag, {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(ms);
}

/** Whole days between the day of `ms` and today: 0 today, 1 yesterday. */
export const daysAgo = (ms: number) => Math.round((dayStart(now()) - dayStart(ms)) / (24 * HOUR));

/** "today 08:52", "yesterday 22:05", "20 Dec, 10:41". */
export function when(ms: number): string {
  const ago = daysAgo(ms);
  if (ago === 0) return tx`today ${clock(ms)}`;
  if (ago === 1) return tx`yesterday ${clock(ms)}`;
  return `${day(ms)}, ${clock(ms)}`;
}

/** A text of these where it begins a line: "Yesterday 22:05". */
export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** When something began, in a row of its own: "Today, 14:05", "Yesterday 22:05", "20 Dec, 10:41". */
export const begun = (ms: number): string => (daysAgo(ms) === 0 ? tx`Today, ${clock(ms)}` : capital(when(ms)));

/** Today's time alone; an older one with its day. */
export function useStamp(): (ms: number) => string {
  // "yesterday" follows the language.
  useTx();
  useNow();
  return (ms) => (daysAgo(ms) === 0 ? clock(ms) : capital(when(ms)));
}

/** The day alone once it is over: "today 08:52", "yesterday", "20 Dec". */
export function whenShort(ms: number): string {
  const ago = daysAgo(ms);
  if (ago === 0) return tx`today ${clock(ms)}`;
  return ago === 1 ? tx("yesterday") : day(ms);
}

/** `whenShort` where today goes without saying: "08:52", "yesterday", "20 Dec". */
export const clockOrDay = (ms: number): string => (daysAgo(ms) === 0 ? clock(ms) : whenShort(ms));

/** How long ago in one unit, for where there is little room: "2 min", "5 h", "3 d". */
export function age(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  if (minutes < 60) return tx`${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return tx`${hours} h`;
  const days = Math.floor(hours / 24);
  return tx`${days} d`;
}

/** "$3.20"; "" when it is not known. */
export const money = (usd: number | null | undefined): string => (usd == null ? "" : `$${usd.toFixed(2)}`);

/** "$41": an amount against a limit, without cents when it has none. */
export const dollars = (usd: number): string => (Number.isInteger(usd) ? `$${usd}` : `$${usd.toFixed(2)}`);

/** "640 MB", "1.3 GB". */
export function bytes(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let value = n;
  while (value >= 1000 && i < units.length - 1) {
    value /= 1000;
    i++;
  }
  return `${value >= 100 || i === 0 ? Math.round(value) : Number(value.toFixed(1))} ${units[i]}`;
}

/** What went down and came back: a server by its name; here it was the app and not the computer. */
export const restartedName = (host: FactoryHost) => (host.kind === "thisComputer" ? "OpenIDEA" : host.name);
