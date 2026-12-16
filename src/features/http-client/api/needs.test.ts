import { describe, expect, it } from "vitest";
import { coverage, endpointOf, goneSteps, moveUrl, pathOf } from "./cover";
import { parseFlow } from "./flowFile";
import { bundle, define, nameOf, singular, sourceOf, variableOf } from "./needs";
import type { OpenApi } from "./openapi";

const r = (method: string, url: string) => ({ method, url });
const API = [
  r("GET", "/api/v1/todos"),
  r("POST", "/api/v1/todos"),
  r("GET", "/api/v1/todos/{id:guid}"),
  r("PUT", "/api/v1/todos/{id}"),
  r("DELETE", "/api/v1/todos/{id}"),
  r("POST", "/api/v1/todos/{id}/complete"),
  r("GET", "/api/v1/features/me"),
  r("PUT", "/api/v1/features/{featureId}"),
  r("POST", "/api/v1/auth/login"),
  r("POST", "/api/v1/auth/login/{provider}"),
];
const id = { type: "object", properties: { id: { type: "string" } } };
const DOC = {
  openapi: "3.1.0",
  paths: {
    "/api/v1/todos": {
      post: {
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["title"],
                properties: { title: { type: "string", example: "Write it" } },
              },
            },
          },
        },
        responses: { 201: { content: { "application/json": { schema: id } } } },
      },
    },
    "/api/v1/features/me": {
      get: {
        responses: {
          200: {
            content: {
              "application/json": { schema: { type: "object", properties: { data: { type: "array", items: id } } } },
            },
          },
        },
      },
    },
  },
} as unknown as OpenApi;

describe("needs", () => {
  it("names requests the way a person would", () => {
    const titles = API.map((e) => nameOf(e, API).title);
    expect(titles.slice(0, 6)).toEqual([
      "List the todos",
      "Create a todo",
      "Get a todo",
      "Update a todo",
      "Delete a todo",
      "Complete a todo",
    ]);
    const one = (noun: string) => nameOf({ method: "GET", url: `/${noun}/{id}` }, []).title;
    expect(["users", "orders", "units", "uninstalls", "invoices"].map(one)).toEqual([
      "Get a user",
      "Get an order",
      "Get a unit",
      "Get an uninstall",
      "Get an invoice",
    ]);
    expect(nameOf(API[5]!, API).id).toBe("completeTodo");
    expect(nameOf(API[8]!, API).id).toBe("login");
    expect([singular("categories"), singular("addresses"), singular("status"), singular("boxes")]).toEqual([
      "category",
      "address",
      "status",
      "box",
    ]);
    expect(variableOf("/api/v1/todos/{id}", 3)).toBe("todoId");
  });

  it("takes a value from what creates it, else the first one listed, else asks", () => {
    expect(sourceOf("/api/v1/todos/{id}", 3, API, DOC)).toMatchObject({ kind: "create", from: "id" });
    expect(sourceOf("/api/v1/features/{featureId}", 3, API, DOC)).toMatchObject({ kind: "list", from: "data[0].id" });
    expect(sourceOf("/api/v1/auth/login/{provider}", 4, API, DOC)).toBeNull();
  });

  it("bundles an endpoint with what it needs, once", () => {
    const first = bundle("", API[5]!, API, DOC);
    const flow = parseFlow(first.text);
    expect(flow.steps.map((s) => s.id)).toEqual(["createTodo", "completeTodo"]);
    expect(first.index).toBe(1);
    expect(flow.steps[0]).toMatchObject({ passes: [{ from: "id", name: "todoId" }], url: "{{host}}/api/v1/todos" });
    expect(JSON.parse(flow.steps[0]!.body)).toEqual({ title: "Write it" });
    expect(flow.steps[1]).toMatchObject({ needs: ["createTodo"], url: "{{host}}/api/v1/todos/{{todoId}}/complete" });
    expect(bundle(first.text, API[5]!, API, DOC)).toMatchObject({ text: first.text, index: 1 });
    expect(parseFlow(bundle(first.text, API[3]!, API, DOC).text).steps.map((s) => s.id)).toEqual([
      "createTodo",
      "completeTodo",
      "updateTodo",
    ]);
  });

  it("sends an update that changes the record, checks what comes back and can be retried", () => {
    const todo = { type: "object", properties: { title: { type: "string" }, password: { type: "string" } } };
    const op = (status: number, extra: object = {}) => ({
      requestBody: {
        content: { "application/json": { schema: todo, example: { title: "Write it", password: "Secret-1" } } },
      },
      responses: {
        [status]: {
          content: {
            "application/json": { schema: { ...todo, properties: { ...todo.properties, id: { type: "string" } } } },
          },
        },
      },
      ...extra,
    });
    const doc = {
      paths: {
        "/api/v1/todos": {
          post: op(201, { parameters: [{ name: "Idempotency-Key", in: "header", schema: { type: "string" } }] }),
        },
        "/api/v1/todos/{id}": { put: op(200) },
      },
    } as unknown as OpenApi;
    const [create, update] = parseFlow(bundle("", API[3]!, API, doc).text).steps;
    expect(create!.headers).toContainEqual(["Idempotency-Key", "{{$uuid}}"]);
    expect(create!.checks).toEqual([
      { subject: "status", op: "is", value: "201" },
      { subject: "title", op: "is", value: '"Write it"' },
    ]);
    expect(JSON.parse(update!.body)).toEqual({ title: "Write it, v2", password: "Secret-1" });
    expect(update!.checks[1]).toEqual({ subject: "title", op: "is", value: '"Write it, v2"' });
  });

  it("takes the first of a few documented values instead of asking", () => {
    const schema = { $ref: "#/components/schemas/Provider" };
    const doc = {
      ...DOC,
      components: { schemas: { Provider: { type: "string", enum: ["google", "microsoft"] } } },
      paths: {
        ...DOC.paths,
        "/api/v1/auth/login/{provider}": {
          post: { parameters: [{ name: "provider", in: "path", required: true, schema }] },
        },
      },
    } as unknown as OpenApi;
    const made = bundle("", API[9]!, API, doc);
    expect(made.asks).toEqual([]);
    expect(parseFlow(made.text).steps[made.index]!.url).toBe("{{host}}/api/v1/auth/login/google");
  });

  describe("a value its own path doesn't list", () => {
    const list = (schema: unknown) => ({
      get: { responses: { 200: { content: { "application/json": { schema } } } } },
    });
    const item = (...names: string[]) => ({
      type: "object",
      properties: Object.fromEntries(names.map((n) => [n, { type: "string" }])),
    });
    const ALL = [
      ...API,
      r("GET", "/api/v1/users"),
      r("GET", "/api/v1/features/users/{userId}"),
      r("DELETE", "/api/v1/users/{id}"),
    ];
    const doc = {
      ...DOC,
      paths: {
        ...DOC.paths,
        "/api/v1/users": list({ type: "object", properties: { data: { type: "array", items: item("id", "email") } } }),
        // Features by their group: the keys aren't known beforehand.
        "/api/v1/features/me": list({
          type: "object",
          additionalProperties: { type: "array", items: item("name", "featureId") },
        }),
      },
    } as unknown as OpenApi;

    it("is found in the collection it is named after", () => {
      const made = bundle("", r("GET", "/api/v1/features/users/{userId}"), ALL, doc);
      expect(made.asks).toEqual([]);
      expect(made.taken).toEqual([{ name: "userId", from: "GET /api/v1/users", listed: true }]);
      expect(made.text).toContain('client.global.set("userId", response.body.data[0].id);');
    });
    it("is found in lists kept by a key", () => {
      const made = bundle("", r("PUT", "/api/v1/features/{featureId}"), ALL, doc);
      expect(made.taken).toEqual([{ name: "featureId", from: "GET /api/v1/features/me", listed: true }]);
      const line = 'client.global.set("featureId", Object.values(response.body).flat()[0].featureId);';
      expect(made.text).toContain(line);
      expect(parseFlow(made.text).steps[0]!.passes).toEqual([{ name: "featureId", from: "*[0].featureId" }]);
    });
  });

  it("asks once for a value nothing gives", () => {
    const asked = bundle("", API[9]!, API, DOC);
    expect(asked.asks).toEqual([{ name: "provider", url: "/api/v1/auth/login/{provider}" }]);
    const text = define(asked.text, "provider", "google");
    expect(text.startsWith("@provider = google\n\n###")).toBe(true);
    expect(bundle(define("", "provider", "google"), API[9]!, API, DOC).asks).toEqual([]);
    expect(define(text, "provider", "apple")).toContain("@provider = apple\n");
  });
});

describe("cover", () => {
  it("finds the endpoint of a request, typed or templated", () => {
    expect(pathOf("{{host}}/a/{{b}}?x=1")).toBe("/a/{{b}}");
    expect(pathOf("https://example.com/a")).toBeNull();
    expect(endpointOf(API, "GET", "{{host}}/api/v1/todos/{{todoId}}")).toBe(API[2]);
    expect(endpointOf(API, "GET", "https://localhost:1/api/v1/todos/42")).toBe(API[2]);
    expect(endpointOf(API, "GET", "/api/v1/features/me")).toBe(API[6]);
    expect(endpointOf(API, "PATCH", "/api/v1/todos/42")).toBeNull();
  });

  it("knows which flow covers what, and the one route a step moved to", () => {
    const flow = parseFlow("### A\nPOST {{host}}/api/v1/todos\n\n### B\nPUT {{host}}/api/v1/flags/{{featureId}}?x=1\n");
    expect(coverage([{ path: "f", flow }], API).byRoute.get("POST /api/v1/todos")).toEqual(["f"]);
    const only = API.filter((e) => e.url !== "/api/v1/todos/{id}");
    expect(goneSteps(flow, only)).toEqual([{ step: 1, now: API[7] }]);
    // Todos could have been meant too.
    expect(goneSteps(flow, API)).toEqual([{ step: 1, now: null }]);
    // The step's name settles it, when only one handler does what it says.
    const todo = (action: string, methodName: string) => ({ method: "POST", url: `/todos/{id}/${action}`, methodName });
    const renamed = [
      todo("complete", "TodoCompleteCommand"),
      todo("reopen", ""),
      todo("file-away", "TodoArchiveCommand"),
    ];
    const archive = parseFlow("### Archive a todo\nPOST {{host}}/todos/{{todoId}}/archive\n");
    expect(goneSteps(archive, renamed)).toEqual([{ step: 0, now: renamed[2] }]);
    expect(goneSteps(archive, [...renamed, todo("bin", "archiveTodos")])).toEqual([{ step: 0, now: null }]);
    expect(goneSteps(parseFlow("### Todo\nPOST {{host}}/todos/{{todoId}}/archive\n"), renamed)[0]!.now).toBeNull();
    expect(moveUrl(flow.steps[1]!.url, API[7]!.url)).toBe("{{host}}/api/v1/features/{{featureId}}?x=1");
  });
});

describe("an API nothing describes", () => {
  const flow = (checks: string, body: string) =>
    parseFlow(
      `# @flow A\n### Place an order\nPOST {{host}}/api/v1/todos\nContent-Type: application/json\n\n${body}\n\n> {%\nclient.test("s", function () { client.assert(response.status === ${checks}); });\n%}\n`,
    );
  const made = (...flows: ReturnType<typeof parseFlow>[]) => bundle("", API[1]!, API, null, flows);

  it("starts from the body a flow sends when it works", () => {
    const refused = flow("400", "{}");
    const { text, index } = made(refused, flow("201", '{"title": "Lamp"}'));
    const step = parseFlow(text).steps[index]!;
    expect(step.body).toBe('{"title": "Lamp"}');
    expect(step.headers).toContainEqual(["Content-Type", "application/json"]);
    expect(step.checks).toEqual([{ subject: "status", op: "is", value: "201" }]);
    // What another request needs is sent the same way.
    const first = parseFlow(bundle("", API[5]!, API, null, [flow("201", '{"title": "Lamp"}')]).text).steps[0]!;
    expect(first.body).toBe('{"title": "Lamp"}');
  });
  it("stays empty when the flow's body is a refused one, or needs another step's value", () => {
    for (const f of [flow("400", '{"title": ""}'), flow("201", '{"title": "{{other}}"}')])
      expect(parseFlow(made(f).text).steps[0]!.body).toBe("");
    expect(parseFlow(made(flow("201", '{"title": "{{$uuid}}"}')).text).steps[0]!.body).toContain("$uuid");
  });
  it("prefers what the document says", () => {
    const { text, index } = bundle("", API[1]!, API, DOC, [flow("201", '{"title": "Lamp"}')]);
    expect(parseFlow(text).steps[index]!.body).toContain("Write it");
  });
});
