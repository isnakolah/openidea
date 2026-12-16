/**
 * The API's OpenAPI document: what an endpoint takes (the form), what it answers (the schema
 * check) and which errors it documents (Claude's error cases, the coverage list).
 */
import { fieldSubject, type Check } from "./flowFile";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Schema = { [key: string]: unknown };

export interface OpenApi {
  paths: Record<string, Record<string, unknown>>;
  [key: string]: unknown;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A JSON or YAML OpenAPI document; null when the text isn't one. */
export async function readOpenApi(text: string): Promise<OpenApi | null> {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    try {
      doc = (await import("yaml")).parse(text);
    } catch {
      return null;
    }
  }
  return isObject(doc) && (doc.openapi || doc.swagger) && isObject(doc.paths) ? (doc as OpenApi) : null;
}

/** `node` with its `$ref` followed (and its siblings kept, as OpenAPI 3.1 allows). */
export function resolve(doc: OpenApi, node: unknown, depth = 0): Schema {
  if (!isObject(node)) return {};
  if (typeof node.$ref !== "string" || depth > 20) return node;
  let at: unknown = doc;
  for (const part of node.$ref.replace(/^#\//, "").split("/"))
    at = isObject(at) ? at[decodeURIComponent(part.replace(/~1/g, "/").replace(/~0/g, "~"))] : undefined;
  const { $ref: _ref, ...own } = node;
  return { ...resolve(doc, at, depth + 1), ...own };
}

/** Route templates that name the same endpoint: `/Todos/{id:guid}/` and `/todos/{todoId}`. */
export const templateKey = (path: string) =>
  `/${path
    .replace(/^https?:\/\/[^/]+/, "")
    .replace(/^\{\{[^}]+\}\}/, "")
    .replace(/[?#].*$/, "")
    .split("/")
    .filter(Boolean)
    .map((part) => (/^(?:\{\{?.*\}\}?|:\w+|<.+>)$/.test(part) ? "{}" : part.toLowerCase()))
    .join("/")}`;

export interface Operation {
  method: string;
  path: string;
  raw: Record<string, unknown>;
  /** The path's own parameters apply to each of its methods. */
  shared: unknown[];
}

export function operationOf(doc: OpenApi | null, method: string, path: string): Operation | null {
  if (!doc) return null;
  const key = templateKey(path);
  const servers = Array.isArray(doc.servers) ? doc.servers : [];
  // `servers: [{ url: "/api/v1" }]` or Swagger's `basePath`: the paths are written below it.
  const bases = [
    "",
    ...(typeof doc.basePath === "string" ? [doc.basePath] : []),
    ...servers.flatMap((s) =>
      isObject(s) && typeof s.url === "string" ? [s.url.replace(/^https?:\/\/[^/]+/, "")] : [],
    ),
  ];
  for (const [template, item] of Object.entries(doc.paths)) {
    if (!bases.some((base) => templateKey(`${base.replace(/\/$/, "")}${template}`) === key)) continue;
    const raw = isObject(item) ? item[method.toLowerCase()] : undefined;
    if (isObject(raw))
      return { method, path: template, raw, shared: Array.isArray(item.parameters) ? item.parameters : [] };
  }
  return null;
}

export type FieldKind = "text" | "number" | "boolean" | "choice" | "json";

export interface Field {
  name: string;
  in: "path" | "query" | "header" | "body";
  required: boolean;
  kind: FieldKind;
  choices: string[];
  /** The documented example, default or first choice, as text. */
  example: string;
  description: string;
  /** What an object or a list is made of, read as it is opened (`partsOf`, `itemOf`). */
  shape?: Shape;
}

export interface Shape {
  doc: OpenApi;
  schema: Schema;
}

const typeOf = (schema: Schema): string => {
  const type = Array.isArray(schema.type) ? schema.type.find((t) => t !== "null") : schema.type;
  if (typeof type === "string") return type;
  if (schema.properties) return "object";
  return schema.items ? "array" : "string";
};

/** `schema` with its `allOf` parts as one object, and `oneOf` / `anyOf` as their first real choice. */
export function flatten(doc: OpenApi, node: unknown, depth = 0): Schema {
  const schema = resolve(doc, node);
  if (depth > 8) return schema;
  const all = Array.isArray(schema.allOf) ? schema.allOf : [];
  const choice = (Array.isArray(schema.oneOf) ? schema.oneOf : Array.isArray(schema.anyOf) ? schema.anyOf : [])
    .map((s) => resolve(doc, s))
    .find((s) => s.type !== "null");
  const parts = [...all, ...(choice ? [choice] : [])].map((s) => flatten(doc, s, depth + 1));
  if (!parts.length) return schema;
  return parts.reduce<Schema>(
    (out, part) => ({
      ...part,
      ...out,
      properties: { ...(part.properties as object), ...(out.properties as object) },
      required: [...((out.required as string[]) ?? []), ...((part.required as string[]) ?? [])],
    }),
    { ...schema, allOf: undefined, oneOf: undefined, anyOf: undefined },
  );
}

/** An example of `node`: its own, else one made from its parts. */
export function exampleOf(doc: OpenApi, node: unknown, name = "", depth = 0): Json {
  const schema = flatten(doc, node);
  if (schema.example !== undefined) return schema.example as Json;
  if (Array.isArray(schema.examples) && schema.examples.length) return schema.examples[0] as Json;
  if (schema.default !== undefined) return schema.default as Json;
  if (schema.const !== undefined) return schema.const as Json;
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0] as Json;
  switch (typeOf(schema)) {
    case "object":
      if (depth > 6 || !isObject(schema.properties)) return {};
      return Object.fromEntries(
        Object.entries(schema.properties)
          .filter(([key, p]) => {
            const part = flatten(doc, p);
            // Deep down only what must be there: a shape that holds itself would go on and on.
            const needed = depth < 2 || !part.properties || (schema.required as string[] | undefined)?.includes(key);
            return !part.readOnly && needed;
          })
          .map(([key, p]) => [key, exampleOf(doc, p, key, depth + 1)]),
      );
    case "array":
      return depth > 6 ? [] : [exampleOf(doc, schema.items, name, depth + 1)];
    case "integer":
    case "number":
      return typeof schema.minimum === "number" ? schema.minimum : 1;
    case "boolean":
      return false;
    default:
      return textExample(schema, name);
  }
}

function textExample(schema: Schema, name: string): string {
  switch (schema.format) {
    case "uuid":
      return "{{$uuid}}";
    case "email":
      return "member@example.test";
    case "date-time":
      return "{{$isoTimestamp}}";
    case "date":
      return "2030-01-31";
    case "uri":
    case "url":
      return "https://example.test/";
  }
  if (/e-?mail/i.test(name)) return "member@example.test";
  const text =
    name
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[_-]+/g, " ")
      .toLowerCase() || "text";
  const min = typeof schema.minLength === "number" ? schema.minLength : 0;
  return text.padEnd(min, "x");
}

const asText = (v: Json | undefined) =>
  v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v, null, 2) : String(v);

function field(
  doc: OpenApi,
  name: string,
  at: Field["in"],
  required: boolean,
  node: unknown,
  example?: unknown,
): Field {
  const schema = flatten(doc, node);
  const type = typeOf(schema);
  const choices = Array.isArray(schema.enum) ? schema.enum.filter((v) => v !== null).map(String) : [];
  return {
    name,
    in: at,
    required,
    choices,
    kind: choices.length
      ? "choice"
      : type === "object" || type === "array"
        ? "json"
        : type === "boolean"
          ? "boolean"
          : type === "integer" || type === "number"
            ? "number"
            : "text",
    // An optional field without a documented example stays empty: a made-up value could be refused.
    example: asText(
      example !== undefined
        ? (example as Json)
        : required || schema.example !== undefined || schema.default !== undefined
          ? exampleOf(doc, schema, name)
          : undefined,
    ),
    description: typeof schema.description === "string" ? schema.description : "",
    ...((type === "array" && schema.items) || (type === "object" && isObject(schema.properties))
      ? { shape: { doc, schema } }
      : {}),
  };
}

/** The fields of an object; none for a list. */
export const partsOf = ({ doc, schema }: Shape): Field[] =>
  isObject(schema.properties) ? bodyFields(doc, schema) : [];

/** One item of a list, with the name left empty; null for an object. */
export const itemOf = ({ doc, schema }: Shape): Field | null =>
  typeOf(schema) === "array" && schema.items ? field(doc, "", "body", true, schema.items) : null;

const jsonContent = (doc: OpenApi, holder: unknown): { schema: unknown; example?: unknown } | null => {
  const content = resolve(doc, holder).content;
  if (!isObject(content)) return null;
  const type = Object.keys(content).find((t) => /[/+]json\b/.test(t));
  const media = type ? content[type] : undefined;
  return isObject(media) ? { schema: media.schema, example: media.example } : null;
};

/** What `op` takes, path values first, then the body, the query and headers. */
export function fieldsOf(doc: OpenApi, op: Operation): Field[] {
  const own = Array.isArray(op.raw.parameters) ? op.raw.parameters : [];
  const parameters = new Map<string, Schema>();
  for (const p of [...op.shared, ...own].map((node) => resolve(doc, node))) parameters.set(`${p.in}:${p.name}`, p);
  const fields: Field[] = [];
  for (const p of parameters.values())
    if (p.in === "path" || p.in === "query" || p.in === "header")
      fields.push(field(doc, String(p.name), p.in, !!p.required, p.schema ?? p, p.example));
    else if (p.in === "body") fields.push(...bodyFields(doc, p.schema)); // Swagger 2
  const body = jsonContent(doc, op.raw.requestBody);
  if (body) fields.push(...bodyFields(doc, body.schema, body.example));
  const order = { path: 0, body: 1, query: 2, header: 3 };
  return fields.sort((a, b) => order[a.in] - order[b.in]);
}

function bodyFields(doc: OpenApi, node: unknown, example?: unknown): Field[] {
  const schema = flatten(doc, node);
  if (!isObject(schema.properties)) return [field(doc, "", "body", true, schema, example)];
  const required = new Set((schema.required as string[]) ?? []);
  const given = isObject(example) ? example : isObject(schema.example) ? schema.example : {};
  return Object.entries(schema.properties)
    .filter(([, p]) => !flatten(doc, p).readOnly)
    .map(([name, p]) => field(doc, name, "body", required.has(name), p, given[name]));
}

/** Whether the endpoint asks for a signed-in user; null when the document doesn't say. */
export function needsSignIn(doc: OpenApi, op: Operation): boolean | null {
  const security = op.raw.security ?? doc.security;
  if (Array.isArray(security)) return security.length > 0 && security.some((s) => isObject(s) && Object.keys(s).length);
  // A document that marks some endpoints says the rest are open, whatever statuses they list.
  if (marksSignIn(doc)) return false;
  return isObject(op.raw.responses) && "401" in op.raw.responses ? true : null;
}

const marked = new WeakMap<OpenApi, boolean>();
function marksSignIn(doc: OpenApi): boolean {
  let known = marked.get(doc);
  if (known === undefined) {
    known = Object.values(doc.paths).some((p) =>
      Object.values(p).some((o) => isObject(o) && Array.isArray(o.security) && o.security.length > 0),
    );
    marked.set(doc, known);
  }
  return known;
}

export interface DocumentedAnswer {
  status: number;
  description: string;
  /** The error codes it documents (`todo.not_found`), from its examples and enums. */
  codes: string[];
}

export function answersOf(doc: OpenApi, op: Operation): DocumentedAnswer[] {
  if (!isObject(op.raw.responses)) return [];
  return Object.entries(op.raw.responses).flatMap(([status, node]) => {
    const n = Number(status);
    if (!Number.isInteger(n)) return [];
    const response = resolve(doc, node);
    const codes = new Set<string>();
    const content = isObject(response.content) ? Object.values(response.content) : [];
    for (const media of content) {
      if (!isObject(media)) continue;
      const examples = isObject(media.examples) ? Object.values(media.examples).map((e) => resolve(doc, e).value) : [];
      for (const example of [media.example, ...examples])
        if (isObject(example) && typeof example.code === "string") codes.add(example.code);
      const code = flatten(doc, media.schema).properties;
      const schema = isObject(code) && code.code ? flatten(doc, code.code) : {};
      for (const value of (schema.enum as unknown[]) ?? []) if (typeof value === "string") codes.add(value);
    }
    return [{ status: n, description: String(response.description ?? ""), codes: [...codes] }];
  });
}

/** Error answers the document lists that none of `steps` checks, by code where it names them. */
export function uncoveredErrors(
  doc: OpenApi,
  method: string,
  path: string,
  steps: readonly { checks: readonly Check[] }[],
): { status: number; code: string | null; description: string }[] {
  const op = operationOf(doc, method, path);
  if (!op) return [];
  const checked = (status: number, code: string | null) =>
    steps.some(
      (s) =>
        s.checks.some((c) => c.subject === "status" && c.value === String(status)) &&
        (code === null || s.checks.some((c) => c.value.replace(/^"|"$/g, "") === code)),
    );
  return answersOf(doc, op)
    .filter((a) => a.status >= 400)
    .flatMap((a) =>
      (a.codes.length ? a.codes : [null]).map((code) => ({ status: a.status, code, description: a.description })),
    )
    .filter((a) => !checked(a.status, a.code));
}

/** The status a request that works answers with. */
export const successStatus = (doc: OpenApi, op: Operation): number | null =>
  answersOf(doc, op)
    .map((a) => a.status)
    .filter((s) => s >= 200 && s < 300)
    .sort((a, b) => a - b)[0] ?? null;

// ---------------------------------------------------------------------------
// Checking an answer against its schema

/** Where `value` doesn't match the documented schema, in words; at most ten. */
export function mismatches(doc: OpenApi, node: unknown, value: unknown): string[] {
  const out: string[] = [];
  const visit = (schemaNode: unknown, v: unknown, at: string, depth: number) => {
    if (out.length >= 10 || depth > 12) return;
    const resolved = resolve(doc, schemaNode);
    const alternatives = (resolved.oneOf ?? resolved.anyOf) as unknown[] | undefined;
    if (Array.isArray(alternatives)) {
      if (!alternatives.some((s) => mismatches(doc, s, v).length === 0)) out.push(`${at} matches none of its types`);
      return;
    }
    const schema = flatten(doc, resolved);
    const types = (Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : []) as string[];
    if (v === null) {
      if (types.length && !types.includes("null") && !schema.nullable) out.push(`${at} is null`);
      return;
    }
    const actual = Array.isArray(v) ? "array" : typeof v;
    const fits = types.length === 0 || types.some((t) => t === actual || (t === "integer" && Number.isInteger(v)));
    if (!fits) {
      out.push(`${at} is ${actual}, not ${types.filter((t) => t !== "null").join(" or ")}`);
      return;
    }
    if (Array.isArray(schema.enum) && !schema.enum.includes(v)) out.push(`${at} is not one of its documented values`);
    if (Array.isArray(v)) {
      for (const [i, item] of v.slice(0, 50).entries()) visit(schema.items ?? {}, item, `${at}[${i}]`, depth + 1);
      return;
    }
    if (!isObject(v)) return;
    const prefix = at === "body" ? "" : `${at}.`;
    for (const name of (schema.required as string[]) ?? []) if (!(name in v)) out.push(`${prefix}${name} is missing`);
    if (!isObject(schema.properties)) return;
    for (const [name, child] of Object.entries(v)) {
      if (name in schema.properties) visit(schema.properties[name], child, `${prefix}${name}`, depth + 1);
      else if (schema.additionalProperties === undefined || schema.additionalProperties === false)
        out.push(`${prefix}${name} isn’t documented`);
    }
  };
  visit(node, value, "body", 0);
  return out;
}

/** How an answer compares with the document: null when it says nothing about this status. */
export function checkAnswer(doc: OpenApi, op: Operation, status: number, body: string | null): string[] | null {
  const responses = op.raw.responses;
  if (!isObject(responses)) return null;
  const node = responses[String(status)] ?? responses[`${String(status)[0]}XX`] ?? responses.default;
  if (node === undefined) return [`${status} isn’t documented`];
  const response = resolve(doc, node);
  const schema = jsonContent(doc, response)?.schema ?? response.schema;
  if (!schema) return [];
  try {
    return mismatches(doc, schema, JSON.parse(body ?? ""));
  } catch {
    return ["the body isn’t JSON"];
  }
}

/** The checks a new step starts with: the documented status, and what the answer says back. */
export function suggestedChecks(status: number | null, sent: Record<string, unknown>, got: unknown): Check[] {
  const checks: Check[] = status ? [{ subject: "status", op: "is", value: String(status) }] : [];
  if (!isObject(got)) return checks;
  for (const [name, value] of Object.entries(sent))
    if (name in got && got[name] === value && typeof value !== "object")
      checks.push({ subject: fieldSubject(name), op: "is", value: JSON.stringify(value) });
  if ("id" in got) checks.push({ subject: "id", op: "isSet", value: "" });
  return checks;
}
