/** A request as form fields: read from its `.http` text and written back without touching the rest. */
import { pathOf } from "./cover";
import type { FlowStep } from "./flowFile";
import { patchJson } from "./jsonPatch";
import { paramOf } from "./needs";
import type { Field } from "./openapi";

type Fields = Record<string, unknown>;

const MARK = "\u0001";

/** JSON whose `{{variables}}` outside strings are kept; undefined when the form can't show it whole. */
export function readJson(text: string): unknown {
  let out = "";
  let string = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (string && c === "\\") {
      out += c + (text[++i] ?? "");
      continue;
    }
    if (c === '"') string = !string;
    if (!string && text.startsWith("{{", i)) {
      const end = text.indexOf("}}", i);
      if (end < 0) return undefined;
      out += JSON.stringify(MARK + text.slice(i, end + 2));
      i = end + 1;
      continue;
    }
    // A number JavaScript would round: only the text shows it right.
    if (!string && /\d/.test(c) && /^\d{16,}/.test(text.slice(i, i + 17))) return undefined;
    out += c;
  }
  try {
    return JSON.parse(out);
  } catch {
    return undefined;
  }
}

export const printJson = (value: unknown, space = 2): string =>
  JSON.stringify(value, null, space).replace(/"\\u0001(\{\{.*?\}\})"/g, "$1");

/** A JSON object body; null when the form can't show it whole. */
export function readBody(text: string): Fields | null {
  if (!text.trim()) return {};
  const value = readJson(text);
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : null;
}

const printBody = (fields: Fields): string => (Object.keys(fields).length ? printJson(fields) : "");

/** The JSON object `text` with other fields: only what changed is written anew. */
export function withFields(text: string, fields: Fields): string {
  const was = readBody(text);
  if (!was || !text.trim() || !Object.keys(fields).length) return printBody(fields);
  return patchJson(text, was, fields, (value, space = 0) => printJson(value, space));
}

const unmark = (v: string) => (v.startsWith(MARK) ? v.slice(1) : v);

/** A body value as the form shows it: strings plain, the rest as JSON. */
export const shown = (value: unknown): string =>
  value === undefined || value === null ? "" : typeof value === "string" ? unmark(value) : JSON.stringify(value);

/** What someone typed, as the field's kind of value; undefined takes the field out. */
export function typed(text: string, field: Pick<Field, "kind" | "required">): unknown {
  if (text === "" && !field.required) return undefined;
  const variable = /^\{\{[^}]+\}\}$/.test(text.trim());
  if (field.kind === "text" || field.kind === "choice") return text;
  if (variable) return MARK + text.trim();
  if (text.trim() === "") return field.kind === "json" ? null : "";
  try {
    return JSON.parse(text);
  } catch {
    // Half-typed: kept as text, so nothing is lost and the API says what is wrong.
    return text;
  }
}

function splitUrl(url: string): { path: string; query: string } {
  const at = url.indexOf("?");
  return at < 0 ? { path: url, query: "" } : { path: url.slice(0, at), query: url.slice(at + 1) };
}

const pairs = (query: string): [string, string][] =>
  query
    .split("&")
    .filter(Boolean)
    .map((p) => {
      const at = p.indexOf("=");
      return at < 0 ? [p, ""] : [p.slice(0, at), p.slice(at + 1)];
    });

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text.replace(/\+/g, " "));
  } catch {
    return text;
  }
};
/** Percent-encoded, with `{{variables}}` as they are. */
const encoded = (text: string) =>
  text
    .split(/(\{\{[^}]*\}\})/)
    .map((p, i) => (i % 2 ? p : encodeURIComponent(p)))
    .join("");

/** Where the parameter `name` of `route` is among the parts of `path`, counted from its end. */
function partOf(route: string, name: string): number | null {
  const parts = route.split("/").filter(Boolean);
  const at = parts.findIndex((p) => paramOf(p) === name);
  return at < 0 ? null : parts.length - at;
}

export function fieldValue(step: FlowStep, route: string, field: Pick<Field, "name" | "in">): string {
  const { path, query } = splitUrl(step.url);
  if (field.in === "path") {
    const from = partOf(route, field.name);
    return from === null ? "" : decoded(path.split("/").filter(Boolean).at(-from) ?? "");
  }
  if (field.in === "query") return decoded(pairs(query).find(([k]) => decoded(k) === field.name)?.[1] ?? "");
  if (field.in === "header") return step.headers.find(([k]) => k.toLowerCase() === field.name.toLowerCase())?.[1] ?? "";
  if (!field.name) return step.body;
  return shown(readBody(step.body)?.[field.name]);
}

export function setField(step: FlowStep, route: string, field: Field, text: string): FlowStep {
  const { path, query } = splitUrl(step.url);
  if (field.in === "path") {
    const from = partOf(route, field.name);
    if (from === null) return step;
    const parts = path.split("/");
    const at = parts.length - from;
    if (at < 0) return step;
    parts[at] = encoded(text);
    return { ...step, url: parts.join("/") + (query ? `?${query}` : "") };
  }
  if (field.in === "query") {
    const all = pairs(query);
    const at = all.findIndex(([k]) => decoded(k) === field.name);
    if (text === "") all.splice(at < 0 ? all.length : at, 1);
    else if (at < 0) all.push([encoded(field.name), encoded(text)]);
    else all[at] = [all[at]![0], encoded(text)];
    const out = all.map(([k, v]) => `${k}=${v}`).join("&");
    return { ...step, url: path + (out ? `?${out}` : "") };
  }
  if (field.in === "header") {
    const rest = step.headers.filter(([k]) => k.toLowerCase() !== field.name.toLowerCase());
    return { ...step, headers: text === "" ? rest : [...rest, [field.name, text]] };
  }
  if (!field.name) return { ...step, body: text };
  const body = readBody(step.body);
  if (!body) return step;
  const value = typed(text, field);
  const next: Fields = { ...body };
  if (value === undefined) delete next[field.name];
  else next[field.name] = value;
  return setBody(step, next);
}

/** The request with `body`, and the header that says it is JSON. */
export const setBody = (step: FlowStep, body: Fields): FlowStep =>
  setBodyText(
    {
      ...step,
      headers: step.headers.some(([k]) => k.toLowerCase() === "content-type")
        ? step.headers
        : [...step.headers, ["Content-Type", "application/json"]],
    },
    withFields(step.body, body),
  );

/** The request with `text` as its body. "title is the one sent" stays true for the title sent now. */
export function setBodyText(step: FlowStep, text: string): FlowStep {
  const was = readBody(step.body);
  const now = readBody(text);
  if (!was || !now) return { ...step, body: text };
  const checks = step.checks.map((c) => {
    if (c.op !== "is") return c;
    const [old, next] = [was[c.subject] ?? "", now[c.subject] ?? ""];
    const sent = typeof old === "string" && typeof next === "string" && c.value === JSON.stringify(unmark(old));
    return sent && old !== next ? { ...c, value: next.startsWith(MARK) ? unmark(next) : JSON.stringify(next) } : c;
  });
  return { ...step, body: text, checks };
}

const kindOf = (value: unknown): Field["kind"] =>
  typeof value === "number"
    ? "number"
    : typeof value === "boolean"
      ? "boolean"
      : typeof value === "string"
        ? "text"
        : "json";

/** A field nothing documents, as its value has it. */
export const inferred = (name: string, value: unknown, where: Field["in"] = "body", required = false): Field => ({
  name,
  in: where,
  required,
  // A `{{variable}}` on its own can be any kind of value.
  kind: typeof value === "string" && value.startsWith(MARK) ? "json" : kindOf(value),
  choices: [],
  example: "",
  description: "",
});

/** The documented example as a value, to start a new item from. */
export function blankOf(field: Field): unknown {
  const value = typed(field.example, { ...field, required: true });
  return (value === "" || value === null) && field.shape ? {} : value;
}

/**
 * The form of a request: what the document says it takes, then whatever else the request has.
 * Without a document the request itself, or the last ones sent, say what there is.
 */
export function formFields(
  step: FlowStep,
  route: string,
  documented: readonly Field[] | null,
  seen: readonly string[] = [],
): Field[] {
  const out: Field[] = [...(documented ?? [])];
  const has = (name: string, where: Field["in"]) =>
    out.some((f) => f.in === where && f.name.toLowerCase() === name.toLowerCase());
  const add = (name: string, where: Field["in"], value: unknown, required = false) => {
    if (!has(name, where)) out.push(inferred(name, value, where, required));
  };
  for (const part of route.split("/")) {
    const name = paramOf(part);
    if (name) add(name, "path", "", true);
  }
  for (const [k, v] of pairs(splitUrl(step.url).query)) add(decoded(k), "query", v);
  for (const [k, v] of Object.entries(readBody(step.body) ?? {})) add(k, "body", v);
  for (const name of seen) add(name, "body", "");
  const order = { path: 0, body: 1, query: 2, header: 3 };
  return out.toSorted((a, b) => order[a.in] - order[b.in]);
}

/** `Name: value` lines, as headers. */
export const readHeaders = (text: string): [string, string][] =>
  text.split("\n").flatMap((l) => {
    const m = /^\s*([^\s:]+)\s*:\s*(.*?)\s*$/.exec(l);
    return m ? [[m[1]!, m[2]!] as [string, string]] : [];
  });
export const printHeaders = (headers: readonly (readonly [string, string])[]) =>
  headers.map(([k, v]) => `${k}: ${v}`).join("\n");

/** The path as a person reads it: without the host variable. */
export const shortUrl = (url: string) => {
  const query = url.includes("?") ? url.slice(url.indexOf("?")) : "";
  return (pathOf(url) ?? url.replace(/^\{\{[^}]+\}\}/, "").replace(/\?.*$/, "")) + query;
};
