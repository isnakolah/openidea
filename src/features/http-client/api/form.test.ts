import { describe, expect, it } from "vitest";
import { emptyStep } from "./flowFile";
import {
  fieldValue,
  formFields,
  withFields,
  printHeaders,
  readBody,
  readHeaders,
  setBodyText,
  setField,
  shortUrl,
  typed,
} from "./form";
import type { Field } from "./openapi";

const field = (over: Partial<Field>): Field => ({
  name: "title",
  in: "body",
  required: false,
  kind: "text",
  choices: [],
  example: "",
  description: "",
  ...over,
});

describe("a JSON body as fields", () => {
  it("keeps variables outside strings", () => {
    const body = '{ "id": {{todoId}}, "name": "a {{x}} b" }';
    const fields = readBody(body)!;
    expect(fields.name).toBe("a {{x}} b");
    expect(withFields("", fields)).toBe('{\n  "id": {{todoId}},\n  "name": "a {{x}} b"\n}');
  });

  it("leaves what it would change to the text", () => {
    expect(readBody("[1, 2]")).toBeNull();
    expect(readBody("not json")).toBeNull();
    // 9007199254740993 would become …992.
    expect(readBody('{"id": 9007199254740993}')).toBeNull();
    expect(readBody('{"id": "9007199254740993"}')).toEqual({ id: "9007199254740993" });
  });

  it("is empty for no body", () => {
    expect(readBody("")).toEqual({});
    expect(withFields("", {})).toBe("");
  });

  it("isn't confused by an escaped quote before a brace", () => {
    expect(readBody(String.raw`{"a": "\"{{x}}"}`)).toEqual({ a: '"{{x}}' });
  });
});

describe("typed values", () => {
  it("follow the field's kind", () => {
    expect(typed("12", { kind: "number", required: true })).toBe(12);
    expect(typed("true", { kind: "boolean", required: true })).toBe(true);
    expect(typed("12", { kind: "text", required: true })).toBe("12");
    expect(typed('{"a":1}', { kind: "json", required: true })).toEqual({ a: 1 });
  });
  it("take an optional field out when emptied, and keep a required one", () => {
    expect(typed("", { kind: "text", required: false })).toBeUndefined();
    expect(typed("", { kind: "text", required: true })).toBe("");
  });
  it("keep half-typed JSON", () => {
    expect(typed('{"a":', { kind: "json", required: true })).toBe('{"a":');
  });
});

describe("reading and setting fields", () => {
  const route = "/api/v1/todos/{id}/items/{itemId}";
  const step = emptyStep({
    method: "PUT",
    url: "{{host}}/api/v1/todos/{{todoId}}/items/7?limit=12&tag=a%20b",
    headers: [["Accept", "text/plain"]],
    body: '{"title": "One", "done": false}',
  });
  const path = field({ in: "path", name: "id", required: true });

  it("reads each place", () => {
    expect(fieldValue(step, route, path)).toBe("{{todoId}}");
    expect(fieldValue(step, route, { in: "path", name: "itemId" })).toBe("7");
    expect(fieldValue(step, route, { in: "query", name: "tag" })).toBe("a b");
    expect(fieldValue(step, route, { in: "header", name: "accept" })).toBe("text/plain");
    expect(fieldValue(step, route, { in: "body", name: "done" })).toBe("false");
    expect(fieldValue(step, route, { in: "body", name: "missing" })).toBe("");
  });

  it("sets a path value and keeps the query", () => {
    expect(setField(step, route, path, "a/b").url).toBe("{{host}}/api/v1/todos/a%2Fb/items/7?limit=12&tag=a%20b");
  });

  it("adds, changes and removes a query value", () => {
    const limit = field({ in: "query", name: "limit" });
    expect(setField(step, route, limit, "5").url).toContain("?limit=5&tag=a%20b");
    expect(setField(step, route, limit, "").url).toContain("/7?tag=a%20b");
    expect(setField(step, route, field({ in: "query", name: "q" }), "{{term}}").url).toContain("&q={{term}}");
  });

  it("removes nothing when an absent query value is emptied", () => {
    expect(setField(step, route, field({ in: "query", name: "q" }), "").url).toBe(step.url);
  });

  it("sets a body value and its content type", () => {
    const next = setField(step, route, field({ name: "done", kind: "boolean" }), "true");
    expect(JSON.parse(next.body)).toEqual({ title: "One", done: true });
    expect(next.headers).toContainEqual(["Content-Type", "application/json"]);
  });

  it("replaces a header whatever its case", () => {
    expect(setField(step, route, field({ in: "header", name: "accept" }), "a/b").headers).toEqual([["accept", "a/b"]]);
  });
});

describe("the fields of a form", () => {
  it("puts documented ones first and adds what the request has", () => {
    const step = emptyStep({ url: "{{host}}/todos/{{id}}?page=2", body: '{"title":"a","extra":1}' });
    const fields = formFields(step, "/todos/{id}", [field({ required: true })]);
    expect(fields.map((f) => `${f.in}:${f.name}`)).toEqual(["path:id", "body:title", "body:extra", "query:page"]);
    expect(fields.find((f) => f.name === "extra")!.kind).toBe("number");
  });
  it("uses the last requests' fields without a document", () => {
    const fields = formFields(emptyStep({ url: "{{host}}/todos" }), "/todos", null, ["title", "notes"]);
    expect(fields.map((f) => f.name)).toEqual(["title", "notes"]);
  });
});

it("reads and prints header lines", () => {
  expect(readHeaders("Accept: a/b\n\nnonsense\nX-Time: 10:30")).toEqual([
    ["Accept", "a/b"],
    ["X-Time", "10:30"],
  ]);
  expect(printHeaders([["A", "1"]])).toBe("A: 1");
});

it("shortens a URL to its path", () => {
  expect(shortUrl("{{host}}/api/todos?limit=1")).toBe("/api/todos?limit=1");
  expect(shortUrl("https://localhost:5001/api/todos")).toBe("/api/todos");
});

it("keeps a check on what is sent in step with the field", () => {
  const sent = emptyStep({
    body: '{ "title": "One" }',
    checks: [
      { subject: "title", op: "is", value: '"One"' },
      { subject: "id", op: "isSet", value: "" },
    ],
  });
  const titles = (step: typeof sent) => step.checks[0]!.value;
  const emptied = setField(sent, "/todos", field({}), "");
  expect(titles(emptied)).toBe('""');
  expect(titles(setField(emptied, "/todos", field({}), "Two"))).toBe('"Two"');
  const other = { ...sent, checks: [{ subject: "title", op: "is" as const, value: '"Fixed"' }] };
  expect(titles(setField(other, "/todos", field({}), "Two"))).toBe('"Fixed"');
});

it("keeps the checks on what was sent when the whole body is replaced", () => {
  const step = emptyStep({
    method: "POST",
    body: '{"name": "Acme", "slug": "acme", "size": 4}',
    checks: [
      { subject: "status", op: "is", value: "201" },
      { subject: "name", op: "is", value: '"Acme"' },
      { subject: "slug", op: "is", value: '"other"' },
      { subject: "size", op: "is", value: "4" },
    ],
  });
  const values = (body: string) => setBodyText(step, body).checks.map((c) => c.value);
  expect(values('{"name": "Northwind", "slug": "n", "size": 5}')).toEqual(["201", '"Northwind"', '"other"', "4"]);
  expect(values('{"name": {{name}}}')[1]).toBe("{{name}}");
  expect(values("half {")).toEqual(step.checks.map((c) => c.value));
});
