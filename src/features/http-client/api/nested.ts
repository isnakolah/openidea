/** Objects and lists inside a JSON body, as fields of their own. Pure. */
import { tx } from "@/platform/i18n";
import { blankOf, inferred, setBody, readBody, shown } from "./form";
import type { FlowStep } from "./flowFile";
import { itemOf, partsOf, type Field } from "./openapi";

export type Path = readonly (string | number)[];
type Fields = Record<string, unknown>;

export const isObject = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether `field` has fields of its own: the document says so, or its value does. */
export const isNested = (field: Field, value: unknown): boolean =>
  field.shape ? value === undefined || value === null || typeof value === "object" : isObject(value) || isList(value);
export const isList = (v: unknown): v is unknown[] => Array.isArray(v);

export interface Child {
  field: Field;
  key: string | number;
  value: unknown;
}

/** The fields of an object, documented ones first; the items of a list. */
export function childrenOf(field: Field, value: unknown): Child[] {
  if (isList(value)) {
    const item = field.shape ? itemOf(field.shape) : null;
    return value.map((v, i) => ({
      key: i,
      value: v,
      field: { ...(item ?? inferred("", v)), name: String(i + 1), required: false },
    }));
  }
  if (!isObject(value)) return [];
  const parts = field.shape ? partsOf(field.shape) : [];
  const extra = Object.keys(value).filter((k) => !parts.some((p) => p.name === k));
  return [
    ...parts.map((p) => ({ key: p.name, value: value[p.name], field: p })),
    ...extra.map((k) => ({ key: k, value: value[k], field: inferred(k, value[k]) })),
  ];
}

/** A value to start from: the documented one, else the last item's fields left empty. */
export function newItem(field: Field, list: readonly unknown[]): unknown {
  const item = field.shape && itemOf(field.shape);
  return item ? blankOf(item) : emptied(list.at(-1));
}

function emptied(value: unknown): unknown {
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, emptied(v)]));
  if (isList(value)) return [];
  return typeof value === "number" ? 0 : typeof value === "boolean" ? false : "";
}

/** `value` with `next` at `path`; undefined takes it out. */
export function setIn(value: unknown, path: Path, next: unknown): unknown {
  const [head, ...rest] = path;
  if (head === undefined) return next;
  if (isList(value)) {
    const at = Number(head);
    if (!rest.length && next === undefined) return value.filter((_, i) => i !== at);
    return value.map((v, i) => (i === at ? setIn(v, rest, next) : v));
  }
  const fields = isObject(value) ? value : {};
  const inner = setIn(fields[head], rest, next);
  if (inner === undefined) return Object.fromEntries(Object.entries(fields).filter(([k]) => k !== String(head)));
  return { ...fields, [head]: inner };
}

/** The request with `next` at `path` of its body. */
export function setNested(step: FlowStep, path: Path, next: unknown): FlowStep {
  const body = readBody(step.body);
  return body ? setBody(step, setIn(body, path, next) as Fields) : step;
}

/** `Office, 12 Main St`: what tells one item from the next while it is closed. */
export function summaryOf(value: unknown): string {
  if (isList(value)) return value.length === 1 ? tx("1 item") : tx`${value.length} items`;
  if (!isObject(value)) return shown(value);
  const texts = Object.values(value).filter((v) => typeof v === "string" && v !== "");
  return texts.slice(0, 3).map(shown).join(", ");
}

/** What the API said about the field at `path`, or with `below`, about anything inside it. */
export function problemAt(rejected: Readonly<Record<string, string>>, path: Path, below = false): string | undefined {
  const key = path.join(".").toLowerCase();
  return below ? Object.entries(rejected).find(([k]) => k.startsWith(`${key}.`))?.[1] : rejected[key];
}
