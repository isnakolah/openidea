import { describe, expect, it } from "vitest";
import {
  answersOf,
  checkAnswer,
  exampleOf,
  fieldsOf,
  needsSignIn,
  operationOf,
  readOpenApi,
  successStatus,
  suggestedChecks,
  templateKey,
  type OpenApi,
} from "./openapi";

const doc: OpenApi = {
  openapi: "3.1.0",
  security: [],
  paths: {
    "/api/v1/todos/{id}": {
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      put: {
        security: [{ bearer: [] }],
        parameters: [{ name: "notify", in: "query", schema: { type: "boolean", default: true } }],
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/Edit" } } } },
        responses: {
          "200": {
            description: "OK",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Todo" } } },
          },
          "404": {
            description: "Missing",
            content: { "application/problem+json": { examples: { a: { value: { code: "todo.not_found" } } } } },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Edit: {
        type: "object",
        required: ["title"],
        properties: {
          id: { type: "string", readOnly: true },
          title: { type: "string", example: "Write it" },
          notes: { type: ["string", "null"] },
          priority: { enum: ["low", "high"] },
        },
      },
      Todo: {
        allOf: [
          { type: "object", required: ["id"], properties: { id: { type: "string" } } },
          {
            type: "object",
            required: ["done"],
            properties: { done: { type: "boolean" }, at: { type: ["string", "null"] } },
          },
        ],
      },
    },
  },
};
const op = operationOf(doc, "PUT", "/api/v1/Todos/{todoId:guid}")!;

describe("openapi", () => {
  it("finds an operation however its path values are written", () => {
    expect(op.path).toBe("/api/v1/todos/{id}");
    expect(templateKey("{{host}}/api/v1/todos/{{todoId}}?x=1")).toBe("/api/v1/todos/{}");
    expect(operationOf({ ...doc, basePath: "/x" }, "PUT", "/x/api/v1/todos/:id")?.path).toBe("/api/v1/todos/{id}");
    expect(operationOf(doc, "GET", "/api/v1/todos/{id}")).toBeNull();
  });

  it("makes the form's fields, with examples and choices", () => {
    expect(fieldsOf(doc, op).map((f) => [f.in, f.name, f.kind, f.required, f.example])).toEqual([
      ["path", "id", "text", true, "id"],
      ["body", "title", "text", true, "Write it"],
      ["body", "notes", "text", false, ""],
      ["body", "priority", "choice", false, ""],
      ["query", "notify", "boolean", false, "true"],
    ]);
    expect(exampleOf(doc, { type: "array", items: { type: "string", format: "email" } })).toEqual([
      "member@example.test",
    ]);
  });

  it("knows the sign-in, the status that means it worked and the documented errors", () => {
    expect(needsSignIn(doc, op)).toBe(true);
    expect(successStatus(doc, op)).toBe(200);
    expect(answersOf(doc, op)[1]).toEqual({ status: 404, description: "Missing", codes: ["todo.not_found"] });
  });

  it("takes unmarked endpoints as open once the document marks others", () => {
    const post = (path: string, extra: object) => ({ [path]: { post: { responses: { 200: {}, 401: {} }, ...extra } } });
    const some: OpenApi = { paths: { ...post("/login", {}), ...post("/todos", { security: [{ Bearer: [] }] }) } };
    expect(needsSignIn(some, operationOf(some, "POST", "/login")!)).toBe(false);
    expect(needsSignIn(some, operationOf(some, "POST", "/todos")!)).toBe(true);
    const none: OpenApi = { paths: post("/login", {}) };
    expect(needsSignIn(none, operationOf(none, "POST", "/login")!)).toBe(true);
  });

  it("checks an answer against its schema", () => {
    expect(checkAnswer(doc, op, 200, `{"id":"a","done":true,"at":null}`)).toEqual([]);
    expect(checkAnswer(doc, op, 200, `{"id":1,"extra":2}`)).toEqual([
      "done is missing",
      "id is number, not string",
      "extra isn’t documented",
    ]);
    expect(checkAnswer(doc, op, 500, "{}")).toEqual(["500 isn’t documented"]);
    expect(checkAnswer(doc, op, 200, "oops")).toEqual(["the body isn’t JSON"]);
  });

  it("reads YAML, and refuses other JSON", async () => {
    expect((await readOpenApi("openapi: 3.0.0\npaths:\n  /a:\n    get: {}\n"))?.paths["/a"]).toEqual({ get: {} });
    expect(await readOpenApi(`{"name":"x"}`)).toBeNull();
  });

  it("suggests checks from what was sent and what came back", () => {
    expect(suggestedChecks(200, { status: "Active" }, { status: "Active" })[1]!.subject).toBe("body.status");
    expect(suggestedChecks(201, { title: "A", other: 1 }, { id: "x", title: "A" })).toEqual([
      { subject: "status", op: "is", value: "201" },
      { subject: "title", op: "is", value: '"A"' },
      { subject: "id", op: "isSet", value: "" },
    ]);
  });
});
