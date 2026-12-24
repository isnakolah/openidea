/**
 * Any endpoint as a request that runs: its path values come from the endpoint that creates (or
 * lists) them, its fields from the OpenAPI document's examples. Sign-in is the profile's job.
 * What can't be told is asked once and kept in the file. Pure.
 */
import type { EndpointEntry } from "@/workbench/contributions";
import { endpointOf, routeName, type Route } from "./cover";
import { readBody, withFields } from "./form";
import { emptyStep, parseFlow, printStep, type Flow, type FlowStep, replaceStep } from "./flowFile";
import {
  exampleOf,
  fieldsOf,
  flatten,
  needsSignIn,
  operationOf,
  resolve,
  successStatus,
  templateKey,
  type OpenApi,
} from "./openapi";
import { isSecretColumn } from "./rows";
import { SIGNED_OUT } from "./setup";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const segments = (url: string) =>
  url
    .replace(/[?#].*$/, "")
    .split("/")
    .filter(Boolean);
/** `{id:guid}`, `:id`, `<int:id>` → `id`. */
export function paramOf(segment: string): string | null {
  const m = /^\{\*{0,2}(\w+)[^}]*\}$|^:(\w+)$|^<(?:\w+:)?(\w+)>$/.exec(segment);
  return m ? (m[1] ?? m[2] ?? m[3])! : null;
}

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const camel = (s: string) =>
  lower(
    s
      .split(/[^A-Za-z0-9]+/)
      .filter(Boolean)
      .map(upper)
      .join(""),
  );
const words = (s: string) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]+/g, " ")
    .toLowerCase();

export function singular(noun: string): string {
  if (/ies$/i.test(noun)) return noun.replace(/ies$/i, "y");
  if (/(?:sses|shes|ches|xes|zes)$/i.test(noun)) return noun.slice(0, -2);
  return /[^s]s$/i.test(noun) && !/(?:us|is)$/i.test(noun) ? noun.slice(0, -1) : noun;
}

const isVersion = (s: string) => /^(?:api|v\d+(?:\.\d+)?)$/i.test(s);

/** The fixed part a segment belongs to: `todos` for the `{id}` of `/api/v1/todos/{id}`. */
function nounBefore(parts: readonly string[], at: number): string | null {
  for (let i = at - 1; i >= 0; i--) if (paramOf(parts[i]!) === null && !isVersion(parts[i]!)) return parts[i]!;
  return null;
}

/** What a path value is called between requests: `todoId` for `/todos/{id}`. */
export function variableOf(url: string, at: number): string {
  const parts = segments(url);
  const name = paramOf(parts[at]!)!;
  const noun = nounBefore(parts, at);
  return /^(?:id|uuid|guid|key|slug)$/i.test(name) && noun ? camel(`${singular(noun)} ${name}`) : name;
}

const isId = (name: string) => /(?:^|_|[a-z])(?:id|uuid|guid)$/i.test(name) || /^(?:key|slug)$/i.test(name);

export interface Named {
  id: string;
  title: string;
}

/** `createTodo`, "Create a todo": what a request is called in its file. */
export function nameOf(e: Route, endpoints: readonly Route[]): Named {
  const parts = segments(e.url);
  const last = parts.at(-1) ?? "root";
  const article = (noun: string) => `${/^(?!us[ea]|uni(?!n)|uti|eu|one\b)[aeiou]/i.test(noun) ? "an" : "a"} ${noun}`;
  const item = paramOf(last) !== null;
  const noun = words(singular((item ? nounBefore(parts, parts.length - 1) : last) ?? "item"));
  const verbs: Record<string, [string, string]> = item
    ? { GET: ["get", "Get"], PUT: ["update", "Update"], PATCH: ["change", "Change"], DELETE: ["delete", "Delete"] }
    : {};
  const verb = verbs[e.method];
  if (verb) return { id: camel(`${verb[0]} ${noun}`), title: `${verb[1]} ${article(noun)}` };
  const collection =
    singular(last) !== last ||
    endpoints.some(
      (o) => templateKey(o.url) === `${templateKey(e.url)}/{}` && isId(paramOf(segments(o.url).at(-1)!) ?? ""),
    );
  // Titles go into the project's files, so they are English in every language of the IDE.
  const named = (id: string, title: string) => ({ id: camel(id), title });
  if (!item && collection && e.method === "POST") return named(`create ${noun}`, `Create ${article(noun)}`);
  if (!item && collection && e.method === "GET") return named(`list ${last}`, `List the ${words(last)}`);
  // `/todos/{id}/complete`, `/auth/login`: an action on what comes before it.
  const before = parts.slice(0, -1).findLast((p) => paramOf(p) === null && !isVersion(p));
  const on = parts.length > 1 && paramOf(parts.at(-2)!) !== null && before ? words(singular(before)) : null;
  const action = item ? `${e.method.toLowerCase()} ${noun}` : e.method === "GET" ? `get ${words(last)}` : words(last);
  return { id: camel(on ? `${action} ${on}` : action), title: upper(on ? `${action} ${article(on)}` : action) };
}

/** The endpoint a path value comes from, and where its answer has it. */
export interface Source<E extends Route = Route> {
  kind: "create" | "list";
  endpoint: E;
  from: string;
}

function answerSchema(doc: OpenApi | null, e: Route) {
  const op = operationOf(doc, e.method, e.url);
  if (!doc || !op) return null;
  const responses = isObject(op.raw.responses) ? op.raw.responses : {};
  const answer = resolve(doc, responses[String(successStatus(doc, op) ?? "")]);
  const content = isObject(answer.content) ? Object.values(answer.content)[0] : null;
  const schema = isObject(content) ? content.schema : answer.schema;
  return schema ? flatten(doc, schema) : null;
}

const propertiesOf = (schema: Record<string, unknown> | null) =>
  isObject(schema?.properties) ? schema.properties : {};

/** Where an object has the value of `param`: `id`, `todoId`, `data.id`; null when its schema has no such field. */
function fieldFor(doc: OpenApi, schema: Record<string, unknown>, param: string, depth = 0): string | null {
  const own = Object.keys(propertiesOf(schema));
  const found = own.find((k) => k.toLowerCase() === param.toLowerCase()) ?? own.find((k) => /^(?:id|uuid)$/i.test(k));
  if (found) return found;
  if (depth > 1) return null;
  for (const key of own) {
    const inner = flatten(doc, propertiesOf(schema)[key]);
    if (!isObject(inner.properties)) continue;
    const at = fieldFor(doc, inner, param, depth + 1);
    if (at) return `${key}.${at}`;
  }
  return null;
}

/** Where the value of `param` is in what `e` answers. Without a schema, the usual place. */
function fromAnswer(doc: OpenApi | null, e: Route, param: string, list: boolean): string | null {
  const schema = answerSchema(doc, e);
  if (!doc || !schema) return list ? "[0].id" : "id";
  if (!list) return isObject(schema.properties) ? fieldFor(doc, schema, param) : null;
  if (schema.items) {
    const at = fieldFor(doc, flatten(doc, schema.items), param);
    return at && `[0].${at}`;
  }
  // Lists by a key nobody knows beforehand: features by their group.
  const each = isObject(schema.additionalProperties) ? flatten(doc, schema.additionalProperties) : null;
  if (each?.items) {
    const at = fieldFor(doc, flatten(doc, each.items), param);
    if (at) return `*[0].${at}`;
  }
  for (const [key, value] of Object.entries(propertiesOf(schema))) {
    const inner = flatten(doc, value);
    if (!inner.items) continue;
    const at = fieldFor(doc, flatten(doc, inner.items), param);
    if (at) return `${key}[0].${at}`;
  }
  return null;
}

/**
 * The collections that may hold the value of the parameter at segment `at`: its own (`/todos` of
 * `/todos/{id}`), then those named after it, as for `/features/users/{userId}`.
 */
function placesOf(url: string, at: number, endpoints: readonly Route[]): string[] {
  const parts = segments(url);
  const param = paramOf(parts[at]!)!;
  const noun = nounBefore(parts, at);
  const owner = (/^(.+?)_?(?:id|uuid|guid)$/i.exec(param)?.[1] ?? (noun ? singular(noun) : "")).toLowerCase();
  const named = endpoints.map((e) => e.url).filter((u) => singular(segments(u).at(-1) ?? "").toLowerCase() === owner);
  return [`/${parts.slice(0, at).join("/")}`, ...new Set(named)];
}

/** The endpoint that lists what `/…/{id}` at segment `at` may be. */
export function listOf<E extends Route = Route>(
  url: string,
  at: number,
  endpoints: readonly E[],
  doc: OpenApi | null,
): Source<E> | null {
  const param = paramOf(segments(url)[at]!)!;
  if (!isId(param)) return null;
  for (const place of placesOf(url, at, endpoints)) {
    const key = templateKey(place);
    const lists = endpoints.filter(
      (e) => e.method === "GET" && !segments(e.url).some((s, i) => i >= segments(place).length && paramOf(s) !== null),
    );
    // `GET /features`, else a fixed list under it such as `GET /features/me`.
    const all = [
      ...lists.filter((e) => templateKey(e.url) === key),
      ...lists.filter((e) => templateKey(e.url).startsWith(`${key}/`)),
    ];
    for (const list of all) {
      const from = fromAnswer(doc, list, param, true);
      if (from) return { kind: "list", endpoint: list, from };
    }
  }
  return null;
}

/** Where the value of the parameter at segment `at` of `url` comes from; null when nothing gives it. */
export function sourceOf<E extends Route>(
  url: string,
  at: number,
  endpoints: readonly E[],
  doc: OpenApi | null,
): Source<E> | null {
  const param = paramOf(segments(url)[at]!)!;
  if (!isId(param)) return null;
  for (const place of placesOf(url, at, endpoints)) {
    const create = endpoints.find((e) => e.method === "POST" && templateKey(e.url) === templateKey(place));
    const made = create && fromAnswer(doc, create, param, false);
    if (create && made) return { kind: "create", endpoint: create, from: made };
  }
  return listOf(url, at, endpoints, doc);
}

/** The example of a header or query field as a request writes it. */
const valueOf = (name: string, example: string) =>
  /idempotency|request-?id|correlation/i.test(name) || /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(example)
    ? "{{$uuid}}"
    : example;

/** The field a person knows the record by, when the answer says it back: `title`. */
function saidBack(doc: OpenApi | null, e: Route, body: string): { name: string; value: string } | null {
  const answered = propertiesOf(answerSchema(doc, e));
  const texts = Object.entries(readBody(body) ?? {}).flatMap(([name, value]) => {
    if (typeof value !== "string" || !value || value.includes("{{") || isSecretColumn(name) || !doc) return [];
    const schema = name in answered ? flatten(doc, answered[name]) : null;
    if (!schema || schema.format || schema.enum || schema.pattern) return [];
    return [{ name, value }];
  });
  return texts.find((f) => /title|name|label|subject|description/i.test(f.name)) ?? texts[0] ?? null;
}

/** An update that sends something new, so it changes the record: `…, v2`. */
function updated(step: FlowStep, made: FlowStep | undefined, e: Route, doc: OpenApi | null): FlowStep {
  const field = saidBack(doc, e, step.body);
  if (!field || readBody(made?.body ?? "")?.[field.name] !== field.value) return step;
  const { name, value } = field;
  const next = `${value}, v2`;
  return {
    ...step,
    body: withFields(step.body, { ...readBody(step.body), [name]: next }),
    checks: step.checks.map((c) => (c.subject === name ? { ...c, value: JSON.stringify(next) } : c)),
  };
}

/** A request to `e` with its documented example. Path values are `{{variables}}`. */
export function stepFor(e: Route, endpoints: readonly Route[], doc: OpenApi | null): FlowStep {
  const op = operationOf(doc, e.method, e.url);
  const fields = doc && op ? fieldsOf(doc, op) : [];
  const path = `/${segments(e.url)
    .map((s, i) => (paramOf(s) === null ? s : `{{${variableOf(e.url, i)}}}`))
    .join("/")}`;
  const query = fields
    .filter((f) => f.in === "query" && f.required)
    .map((f) => `${encodeURIComponent(f.name)}=${encodeURIComponent(f.example)}`)
    .join("&");
  const headers: [string, string][] = fields
    .filter(
      (f) => f.in === "header" && (f.required || /^idempotency-key$/i.test(f.name)) && !/^authorization$/i.test(f.name),
    )
    .map((f) => [f.name, valueOf(f.name, f.example)]);
  let body = "";
  if (doc && op) {
    const raw = resolve(doc, op.raw.requestBody);
    const content = isObject(raw.content) ? Object.entries(raw.content) : [];
    const json = content.find(([type]) => /json/i.test(type)) ?? content[0];
    // Swagger 2: the body is a parameter.
    const swagger = [...op.shared, ...((op.raw.parameters as unknown[] | undefined) ?? [])]
      .map((p) => resolve(doc, p))
      .find((p) => p.in === "body");
    const schema = isObject(json?.[1]) ? json[1].schema : swagger?.schema;
    if (json && isObject(json[1]) && json[1].example !== undefined) body = JSON.stringify(json[1].example, null, 2);
    else if (schema) body = JSON.stringify(exampleOf(doc, schema), null, 2);
    if (body) headers.unshift(["Content-Type", json && /json/i.test(json[0]) ? json[0] : "application/json"]);
  }
  const status = doc && op ? successStatus(doc, op) : null;
  const { id, title } = nameOf(e, endpoints);
  const said = saidBack(doc, e, body);
  return emptyStep({
    id,
    title,
    method: e.method === "*" ? "GET" : e.method,
    url: `{{host}}${path}${query ? `?${query}` : ""}`,
    headers,
    body,
    as: doc && op && needsSignIn(doc, op) === false ? SIGNED_OUT : null,
    checks: [
      ...(status ? [{ subject: "status", op: "is" as const, value: String(status) }] : []),
      ...(said ? [{ subject: said.name, op: "is" as const, value: JSON.stringify(said.value) }] : []),
    ],
  });
}

/** A path value nothing gives. */
export interface Ask {
  name: string;
  /** The endpoint's route, for the question. */
  url: string;
}

export interface Taken {
  name: string;
  from: string;
  /** The first one of a list, rather than one made for this request. */
  listed: boolean;
}

export interface Bundle {
  text: string;
  /** The request's 0-based index in `text`. */
  index: number;
  asks: Ask[];
  taken: Taken[];
}

export const groupOf = (e: Pick<EndpointEntry, "controller" | "url">): string => {
  const own = e.controller
    ?.replace(/^.*[.\\/]/, "")
    .replace(/(?:Controller|Endpoints?|Module|Routes?|Resource|Handler)$/, "");
  if (own) return own;
  const part = segments(e.url).find((s) => paramOf(s) === null && !isVersion(s));
  return part ? upper(camel(part)) : "Root";
};

const definedIn = (text: string, name: string) => new RegExp(String.raw`^\s*@${name}\s*=`, "m").test(text);

/** `@provider = google` at the top of the file, so it is asked once. */
export function define(text: string, name: string, value: string): string {
  const line = `@${name} = ${value}`;
  if (definedIn(text, name)) return text.replace(new RegExp(String.raw`^\s*@${name}\s*=.*$`, "m"), () => line);
  const at = text.search(/^###/m);
  const head = at < 0 ? text : text.slice(0, at);
  return `${head.trimEnd()}${head.trim() ? "\n" : ""}${line}\n\n${at < 0 ? "" : text.slice(at)}`;
}

const appended = (text: string, step: FlowStep) =>
  `${text.trimEnd()}${text.trim() ? "\n\n" : ""}${printStep(step).trim()}\n`;

/** Without a documented body: the one a flow sends when it works, and the status it gets. */
function asInFlows(step: FlowStep, e: Route, endpoints: readonly Route[], flows: readonly Flow[]): FlowStep {
  if (step.body || /^(?:GET|HEAD|DELETE)$/.test(step.method)) return step;
  const status = (s: FlowStep) => s.checks.find((c) => c.subject === "status");
  const known = flows
    .flatMap((f) => f.steps)
    .find((s) => {
      const found = s.body && endpointOf(endpoints, s.method, s.url);
      const refused = Number(status(s)?.value ?? 0) >= 400;
      // A value another step passes on means nothing here; `{{$uuid}}` does.
      return !!found && routeName(found) === routeName(e) && !refused && !/\{\{\s*[^$\s]/.test(s.body);
    });
  if (!known) return step;
  const type = known.headers.filter(([k]) => /^content-type$/i.test(k));
  const check = step.checks.length ? undefined : status(known);
  return { ...step, body: known.body, headers: [...type, ...step.headers], checks: check ? [check] : step.checks };
}

/**
 * `text` (the group's file) with a request for `endpoint` and for everything it needs, each added
 * only when the file has none. A request someone wrote is used as it is.
 */
export function bundle(
  text: string,
  endpoint: Route,
  endpoints: readonly Route[],
  doc: OpenApi | null,
  flows: readonly Flow[] = [],
): Bundle {
  const asks: Ask[] = [];
  let out = text;
  const findIn = (e: Route) =>
    parseFlow(out).steps.findIndex((s) => {
      const found = endpointOf(endpoints, s.method, s.url);
      return !!found && routeName(found) === routeName(e);
    });
  const freeId = (id: string) => {
    const used = new Set(parseFlow(out).steps.map((s) => s.id));
    if (!used.has(id)) return id;
    let n = 2;
    while (used.has(`${id}${n}`)) n++;
    return `${id}${n}`;
  };
  const add = (e: Route, path: readonly string[]): string | null => {
    const at = findIn(e);
    if (at >= 0) {
      const step = parseFlow(out).steps[at]!;
      if (step.id) return step.id;
    }
    let step = asInFlows(stepFor(e, endpoints, doc), e, endpoints, flows);
    step.id = freeId(step.id!);
    const parts = segments(e.url);
    const op = operationOf(doc, e.method, e.url);
    const known = doc && op ? fieldsOf(doc, op).filter((f) => f.in === "path") : [];
    parts.forEach((part, i) => {
      const param = paramOf(part);
      if (param === null) return;
      const name = variableOf(e.url, i);
      // One of a few documented words: the first will do, and the form lists the others.
      const [word] = known.find((f) => f.name === param)?.choices ?? [];
      if (word !== undefined) {
        step.url = step.url.replace(`{{${name}}}`, () => encodeURIComponent(word));
        return;
      }
      const source = sourceOf(e.url, i, endpoints, doc);
      const key = source && routeName(source.endpoint);
      if (!source || !key || key === routeName(e) || path.includes(key)) {
        if (!definedIn(out, name)) asks.push({ name, url: e.url });
        return;
      }
      const id = add(source.endpoint, [...path, routeName(e)]);
      if (!id) return;
      out = passing(out, id, { from: source.from, name });
      if (!step.needs.includes(id)) step.needs.push(id);
      if (source.kind === "create" && /^(?:PUT|PATCH)$/.test(e.method))
        step = updated(
          step,
          parseFlow(out).steps.find((s) => s.id === id),
          e,
          doc,
        );
    });
    if (at < 0) out = appended(out, step);
    return step.id;
  };
  add(endpoint, []);
  const index = Math.max(0, findIn(endpoint));
  return { text: out, index, asks, taken: takenIn(out, index, endpoints) };
}

/** The requests sent before the one at `index`, in order. */
export function neededBy(steps: readonly FlowStep[], index: number): FlowStep[] {
  const out: FlowStep[] = [];
  const seen = new Set([index]);
  const visit = (i: number) => {
    for (const id of steps[i]?.needs ?? []) {
      const at = steps.findIndex((s) => s.id === id);
      if (at < 0 || seen.has(at)) continue;
      seen.add(at);
      visit(at);
      out.push(steps[at]!);
    }
  };
  visit(index);
  return out;
}

/** The values the request at `index` gets from what is sent first, as its file says now. */
export function takenIn(text: string, index: number, endpoints: readonly Route[]): Taken[] {
  return neededBy(parseFlow(text).steps, index).flatMap((s) => {
    const found = endpointOf(endpoints, s.method, s.url);
    const reads = s.method === "GET";
    return s.passes
      .filter((p) => !reads || /\[\d+\]/.test(p.from))
      .map((p) => ({ name: p.name, from: found ? routeName(found) : `${s.method} ${s.url}`, listed: reads }));
  });
}

/** `text` with the request `id` handing on `pass`, unless it already sets that name. */
function passing(text: string, id: string, pass: { from: string; name: string }): string {
  const flow = parseFlow(text);
  const step = flow.steps.find((s) => s.id === id);
  if (!step || step.passes.some((p) => p.name === pass.name) || step.script.includes(`"${pass.name}"`)) return text;
  const lines = text.split("\n");
  const printed = printStep({ ...step, passes: [...step.passes, pass] })
    .trimEnd()
    .split("\n");
  const after = lines.slice(step.endLine + 1);
  return [...lines.slice(0, step.line), ...printed, ...(after.length ? ["", ...after] : [""])].join("\n");
}

/** `text` with the value `name` taken from `endpoint`'s answer, for a parameter nothing gives by itself. */
export function giveFrom(
  text: string,
  index: number,
  name: string,
  endpoint: Route,
  endpoints: readonly Route[],
  doc: OpenApi | null,
): { text: string; index: number } | null {
  const target = parseFlow(text).steps[index];
  if (!target) return null;
  const list = endpoint.method === "GET" && paramOf(segments(endpoint.url).at(-1) ?? "") === null;
  const from = fromAnswer(doc, endpoint, name, list) ?? (list ? "[0].id" : "id");
  const made = bundle(text, endpoint, endpoints, doc);
  const source = parseFlow(made.text).steps[made.index];
  if (!source?.id) return null;
  let out = passing(made.text, source.id, { from, name });
  // What `endpoint` needs itself is added after the file's own requests, so `index` still holds.
  if (!target.needs.includes(source.id))
    out = replaceStep(out, index, { ...target, needs: [...target.needs, source.id] });
  return { text: out, index };
}
