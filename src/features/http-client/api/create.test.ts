import { beforeEach, describe, expect, it } from "vitest";
import type { EndpointEntry } from "@/workbench/contributions";
import { useEndpoints } from "../endpointsWindow/store";
import { changeHead, fitsIn, flowFrom, neededSteps, usersOf, withEndpoint } from "./create";
import { parseFlow } from "./flowFile";
import type { ApiFile } from "./project";
import { recordedSteps, valuesOf, type RecordedCall } from "./recording";

const endpoint = (method: string, url: string): EndpointEntry =>
  ({
    method,
    url,
    controller: "TodosEndpoints",
    handler: "Handle",
    path: "/p/Todos.cs",
    line: 1,
    framework: "ASP.NET Core",
  }) as unknown as EndpointEntry;

const API = [
  endpoint("POST", "/api/v1/auth/login"),
  endpoint("GET", "/api/v1/todos"),
  endpoint("POST", "/api/v1/todos"),
  endpoint("GET", "/api/v1/todos/{id}"),
  endpoint("DELETE", "/api/v1/todos/{id}"),
  endpoint("POST", "/api/v1/todos/{id}/complete"),
];

const FLOW = `# @flow Complete a todo

### Create a todo
# @name createTodo
POST {{host}}/api/v1/todos

> {%
client.global.set("todoId", response.body.id);
%}

### Read it
# @name readTodo
GET {{host}}/api/v1/todos/{{todoId}}

### Delete it
# @name deleteTodo
DELETE {{host}}/api/v1/todos/{{todoId}}
`;
const file = (text: string): ApiFile => ({
  path: "/p/http/flows/a.http",
  rel: "http/flows/a.http",
  text,
  flow: parseFlow(text),
  title: "Complete a todo",
});

beforeEach(() => {
  useEndpoints.setState({ endpoints: API.map((entry, i) => ({ id: String(i), entry })) as never });
});

describe("recording", () => {
  const call = (over: Partial<RecordedCall>): RecordedCall => ({
    method: "GET",
    url: "https://localhost:5001/api/v1/todos",
    status: 200,
    sent: null,
    received: null,
    ...over,
  });

  it("passes on an ID that a later call used", () => {
    const { steps, passed } = recordedSteps(
      [
        call({
          method: "POST",
          status: 201,
          sent: '{"title":"Write it"}',
          received: '{"id":"ndOMmvVmA2z","title":"Write it"}',
        }),
        call({ method: "POST", url: "https://localhost:5001/api/v1/todos/ndOMmvVmA2z/complete" }),
      ],
      API,
      null,
    );
    expect(passed).toEqual([{ name: "todoId", from: "Create a todo" }]);
    expect(steps[0]!.passes).toEqual([{ from: "id", name: "todoId" }]);
    expect(steps[1]!.url).toBe("{{host}}/api/v1/todos/{{todoId}}/complete");
  });

  it("leaves out what isn't one of the project's endpoints", () => {
    expect(recordedSteps([call({ url: "https://localhost:5001/assets/index.js" })], API, null).steps).toEqual([]);
  });

  it("never writes a typed password", () => {
    const { steps } = recordedSteps(
      [
        call({
          method: "POST",
          url: "https://localhost:5001/api/v1/auth/login",
          sent: '{"email":"a@b.test","password":"hunter22"}',
        }),
      ],
      API,
      null,
    );
    expect(steps[0]!.body).not.toContain("hunter22");
    expect(steps[0]!.body).toContain("{{password}}");
    expect(JSON.stringify(steps[0]!.checks)).not.toContain("hunter22");
  });

  it("gives repeated calls names of their own", () => {
    const { steps } = recordedSteps([call({}), call({})], API, null);
    expect(new Set(steps.map((s) => s.id)).size).toBe(2);
  });

  it("finds IDs before other values", () => {
    expect(valuesOf({ title: "x", data: [{ id: 7 }] })[0]).toEqual({ path: "data[0].id", value: "7" });
  });
});

describe("a flow from endpoints", () => {
  it("puts what one needs before it and deletes last", () => {
    const { steps } = parseFlow(flowFrom([API[4]!, API[3]!], "Todos"));
    expect(steps.map((s) => s.method)).toEqual(["POST", "GET", "DELETE"]);
    expect(steps.every((s) => s.needs.length === 0)).toBe(true);
  });

  it("takes only the steps a request needs", () => {
    const text = "### A\n# @name a\nGET /a\n\n### B\n# @name b\nGET /b\n\n### C\n# @name c\n# @needs a\nGET /c\n";
    expect(neededSteps(text, 2).map((s) => s.id)).toEqual(["a", "c"]);
  });
});

describe("adding to a flow", () => {
  it("goes after the last use and before the delete", () => {
    expect(fitsIn(API[5]!, [file(FLOW)])).toEqual([{ file: expect.anything(), after: 1 }]);
  });
  it("doesn't fit a flow without the value it needs", () => {
    expect(fitsIn(API[5]!, [file("### List\nGET {{host}}/api/v1/todos\n")])).toEqual([]);
  });
  it("uses the flow's own value", () => {
    const { text, at } = withEndpoint(FLOW, API[5]!, 1);
    const { steps } = parseFlow(text);
    expect(at).toBe(2);
    expect(steps.map((s) => s.method)).toEqual(["POST", "GET", "POST", "DELETE"]);
    expect(steps[2]!.url).toContain("{{todoId}}");
  });
  it("brings what it needs when the flow has none", () => {
    const { text, at } = withEndpoint("# @flow Empty\n", API[5]!, -1);
    expect(parseFlow(text).steps.map((s) => s.url)).toEqual([
      "{{host}}/api/v1/todos",
      "{{host}}/api/v1/todos/{{todoId}}/complete",
    ]);
    expect(at).toBe(1);
  });
  it("never adds a step that checks nothing", () => {
    const { text, at } = withEndpoint(FLOW, { ...API[5]!, url: "/api/v1/todos/{id}/archive" }, 1);
    expect(parseFlow(text).steps[at]!.checks).toEqual([{ subject: "status", op: "less", value: "300" }]);
  });
});

describe("a flow's head", () => {
  it("changes the title and the profile, and leaves the steps", () => {
    const text = changeHead(FLOW, { title: "Finish a todo", as: "Admin" });
    expect(text.startsWith("# @flow Finish a todo\n# @as Admin\n")).toBe(true);
    expect(parseFlow(text).steps).toHaveLength(3);
    expect(changeHead(text, { as: null })).not.toContain("@as");
  });
  it("adds one to a file without", () => {
    expect(changeHead("### A\nGET /a\n", { title: "T" })).toBe("# @flow T\n\n### A\nGET /a\n");
  });
});

it("says which steps use a value", () => {
  expect(usersOf(parseFlow(FLOW).steps, 0, "todoId")).toEqual([1, 2]);
});
