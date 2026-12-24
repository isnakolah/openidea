/** Why a step failed, in a sentence or two. Pure. */
import { tx } from "@/platform/i18n";
import type { HttpExchange, HttpStepResult } from "@/platform/ipc";
import type { FlowStep } from "./flowFile";
import { checkLines, errorCode, jsonOf } from "./results";
import { troubleOf, unreached } from "./runs";
import type { Value } from "./values";

export interface Failure {
  says: string;
  /** What the API, or the check's own message, adds. */
  detail: string | null;
}

const short = (text: string, max = 160) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The one line of an error answer meant for people. */
export function saidBy(exchange: HttpExchange | null): string | null {
  const body = jsonOf(exchange?.response?.body);
  if (typeof body === "object" && body !== null) {
    const b = body as Record<string, unknown>;
    const inner = typeof b.error === "object" && b.error !== null ? (b.error as Record<string, unknown>) : {};
    const text = [b.message, b.detail, inner.message, b.title, b.error].find((t) => typeof t === "string" && t.trim());
    return text ? short(String(text).trim()) : errorCode(exchange);
  }
  const text = exchange?.response?.body.trim() ?? "";
  return text && !text.startsWith("<") ? short(text.split("\n")[0]!) : null;
}

/** Null when it went well, or when what stopped it has a banner of its own (the API isn't running, sign-in). */
export function failureOf(
  result: HttpStepResult | null,
  step: Pick<FlowStep, "checks" | "body"> | null,
  exchange: HttpExchange | null,
  /** The error the server logged, when its log is seen. */
  logged: string | null = null,
): Failure | null {
  if (!result || result.state !== "failed" || unreached(result) || troubleOf(result)) return null;
  const names = /unresolved variable\(s\):\s*([^()]+)/i.exec(result.error ?? "")?.[1]?.trim();
  if (names) {
    const list = names.split(/\s*,\s*/);
    return {
      says: list.length === 1 ? tx`${list[0]!} has no value, so it wasn't sent.` : tx`${list.join(", ")} have no value, so it wasn't sent.`,
      detail: tx("Run the step that passes it on first, or set it in the file or its environment."),
    };
  }
  if (result.status === null)
    return { says: tx("It wasn't sent."), detail: result.error ? short(result.error) : null };
  const said = logged ?? (result.status >= 400 ? saidBy(exchange) : null);
  const detail = said ? tx`The API said: ${said}` : null;
  const bad = checkLines(result, step, exchange).filter((c) => !c.passed);
  const status = bad.find((c) => c.check?.subject === "status");
  if (status?.check?.op === "is")
    return { says: tx`Expected ${status.check.value}, the API answered ${result.status}.`, detail };
  if (status) return { says: tx`The API answered ${result.status}.`, detail };
  const first = bad[0];
  if (first?.check && first.expected !== null && first.actual !== null)
    return { says: tx`${first.check.subject} is ${short(first.actual, 60)}, expected ${short(first.expected, 60)}.`, detail };
  if (first)
    return { says: tx`${first.label} failed.`, detail: first.message && first.message !== "assertion failed" ? short(first.message) : detail };
  if (result.scriptError) return { says: tx("The script after the answer stopped."), detail: short(result.scriptError) };
  if (result.error) return { says: tx("The answer couldn't be read."), detail: short(result.error) };
  return { says: tx`The API answered ${result.status}.`, detail };
}

/** The names a step reads that nothing gives yet. */
export const missingOf = (values: ReadonlyMap<string, Value>): Value[] => [...values.values()].filter((v) => v.text === null);
