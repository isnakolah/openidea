/** What stands in for each `{{name}}` of a step: the value the last run used, and the step it is from. Pure. */
import { tx } from "@/platform/i18n";
import type { HttpExchange } from "@/platform/ipc";
import { setBy } from "./cover";
import { type FlowStep, variablesOf } from "./flowFile";
import type { StepRun } from "./flowRun";
import { valueAt } from "./results";

export interface Value {
  name: string;
  /** As the request gets it; null until something gave one. */
  text: string | null;
  /** The step that passes it on, 0-based; null for one of the file or the environment. */
  from: number | null;
  /** Never shown. */
  secret: boolean;
}

export const HIDDEN = "••••••••";

/** The runner's own list, and what database columns add to it. */
export const isSecretName = (name: string): boolean =>
  /pass(?:word|wd|phrase)|secret|token|api[_-]?key|cookie|credential|authorization|private[_-]?key/i.test(name);

const written = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v));

/** Every value step `at` reads, by name. `defined`: the file's own `@name = value` lines. */
export function valuesOf(
  steps: readonly FlowStep[],
  at: number,
  results: readonly (StepRun | null)[],
  exchanges: Readonly<Record<string, HttpExchange>>,
  defined: readonly { name: string; value: string }[] = [],
): Map<string, Value> {
  const out = new Map<string, Value>();
  const step = steps[at];
  if (!step) return out;
  const setters = setBy(steps, at);
  const own = results[at];
  for (const name of variablesOf(step)) {
    const from = setters.get(name) ?? null;
    const setter = from === null ? null : results[from];
    const pass = from === null ? undefined : steps[from]!.passes.find((p) => p.name === name);
    const used = own?.result?.uses.find((u) => u.name === name);
    let text: string | null = used?.value ?? null;
    // An earlier step that ran again since gives the next run another value.
    const newer = setter?.result && (!used || (setter.run.info.startedMs ?? 0) > (own!.run.info.startedMs ?? 0));
    if (newer && pass) {
      const answer = setter.result?.exchange ? (exchanges[setter.result.exchange] ?? null) : null;
      const given = valueAt(answer, pass.from);
      if (given !== undefined && given !== null) text = written(given);
    }
    if (text === null && from === null) text = defined.findLast((d) => d.name === name)?.value ?? null;
    const secret = !!used?.secret || isSecretName(name) || (!!pass && isSecretName(pass.from));
    out.set(name, { name, text: text !== null && secret ? HIDDEN : text, from, secret });
  }
  return out;
}

/** "from 1, Create an order"; where a value without one would come from. */
export function whereFrom(v: Value, steps: readonly Pick<FlowStep, "title">[]): string {
  if (v.from !== null) return tx`from ${v.from + 1}, ${steps[v.from]?.title ?? ""}`;
  return v.text === null ? tx("nothing sets it") : tx("from the file or its environment");
}

export interface Piece {
  text: string;
  /** The `{{name}}` it stands for; null for text as written. */
  value: Value | null;
}

/** `text` with the known values in place, in pieces. Names nobody knows stay as written. */
export function withValues(text: string, values: ReadonlyMap<string, Value>): Piece[] {
  return text
    .split(/(\{\{[^{}]+\}\})/)
    .filter(Boolean)
    .map((bit) => {
      const name = /^\{\{\s*([\w.-]+)\s*\}\}$/.exec(bit)?.[1];
      const value = name === undefined ? undefined : values.get(name);
      return value ? { text: value.text ?? name!, value } : { text: bit, value: null };
    });
}

const singular = (word: string) =>
  word
    .replace(/ies$/i, "y")
    .replace(/(s|x|ch|sh)es$/i, "$1")
    .replace(/([^s])s$/i, "$1");
const camel = (words: string) =>
  words
    .replace(/[^A-Za-z\d]+(.)?/g, (_, c: string | undefined) => (c ?? "").toUpperCase())
    .replace(/^./, (c) => c.toLowerCase());

/** What a value passed on is called: `id` of `POST /orders` is `orderId`. Never a name another step gives. */
export function passName(path: string, step: Pick<FlowStep, "url">, taken: ReadonlySet<string> = new Set()): string {
  const field = path.split(/[.[\]"]+/).findLast((p) => p && !/^\d+$/.test(p)) ?? "value";
  const noun = step.url
    .replace(/[?#].*$/, "")
    .replace(/^\{\{[^}]*\}\}/, "")
    .replace(/^\w+:\/\/[^/]+/, "")
    .split("/")
    .findLast((p) => p && !/[{}]/.test(p) && !/^\d+$/.test(p) && !/^v\d+$/i.test(p));
  const own = camel(field);
  const prefix = noun ? camel(singular(noun)) : "";
  const name =
    !prefix || own.toLowerCase().startsWith(prefix.toLowerCase())
      ? own
      : `${prefix}${own[0]!.toUpperCase()}${own.slice(1)}`;
  let free = name;
  for (let n = 2; taken.has(free); n++) free = `${name}${n}`;
  return free;
}
