/** Numbers, money and times as the pages of the Azure view write them. */
import { tx, useI18n } from "@/platform/i18n";
import { duration } from "../../shared/format";

const MINUTE = 60_000;

/** The locale numbers are written in: British English for English, as the factory's dates are. */
const numberLocale = (): string => {
  const locale = useI18n.getState().locale;
  return locale === "en" ? "en-GB" : locale;
};

/** Up to `places` decimals, without trailing zeros: 3.10 → "3.1", 3.00 → "3". */
const trimmed = (n: number, places: number): string => String(Number(n.toFixed(places)));

/** A share of 0–1 as a percentage, with as many places as it needs not to read as 0: "3.1%", "0.02%". */
export function percent(value: number): string {
  if (!(value > 0)) return "0%";
  const pct = value * 100;
  if (pct >= 10) return `${Math.round(pct)}%`;
  if (pct >= 0.1) return `${trimmed(pct, 1)}%`;
  if (pct >= 0.01) return `${trimmed(pct, 2)}%`;
  return "<0.01%";
}

/** Requests a minute: "38/min", "2.4k/min". */
export function rate(perMinute: number): string {
  if (perMinute >= 1000) return tx`${trimmed(perMinute / 1000, 1)}k/min`;
  if (perMinute >= 10 || perMinute === 0) return tx`${Math.round(perMinute)}/min`;
  return tx`${trimmed(perMinute, 1)}/min`;
}

/** A response time: "180 ms", "1.9 s". */
export function latency(ms: number): string {
  if (ms >= 1000) return tx`${trimmed(ms / 1000, 1)} s`;
  return tx`${Math.round(ms)} ms`;
}

/** A whole count with the locale's grouping: "1,284". */
export const count = (n: number): string => new Intl.NumberFormat(numberLocale()).format(n);

/** An amount of `currency`: "$3,912", "$9.40"; whole units from 100 up. */
export function money(amount: number, currency: string): string {
  const digits = Math.abs(amount) >= 100 ? 0 : 2;
  try {
    return new Intl.NumberFormat(numberLocale(), {
      style: "currency",
      currency: currency || "USD",
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount);
  } catch {
    // Not a currency code Intl knows.
    return `${amount.toFixed(digits)} ${currency}`.trim();
  }
}

/** An RFC 3339 time in ms; `null` when there is none or it does not read. */
export function timeOf(text: string | null | undefined): number | null {
  if (!text) return null;
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : ms;
}

const ISO_DURATION = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

/** An ISO 8601 duration in ms (`PT5M`, `PT1H`, `P1D`); `null` when it does not read. */
export function isoDurationMs(text: string | null | undefined): number | null {
  const m = text ? ISO_DURATION.exec(text) : null;
  if (!m || text === "P" || text === "PT") return null;
  const [, d = "0", h = "0", min = "0", s = "0"] = m;
  return ((Number(d) * 24 + Number(h)) * 60 + Number(min)) * MINUTE + Number(s) * 1000;
}

/** An ISO 8601 duration as the factory writes one: "5 min", "1 h"; as written when it does not read. */
export function isoDuration(text: string | null | undefined): string {
  const ms = isoDurationMs(text);
  return ms === null ? (text ?? "") : duration(ms);
}

/** How long until `end`, in ms; `null` when it does not end. Never below 0. */
export function leftUntil(end: string | null | undefined, now: number): number | null {
  const at = timeOf(end);
  return at === null ? null : Math.max(0, at - now);
}
