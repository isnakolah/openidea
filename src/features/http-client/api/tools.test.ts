import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerAction } from "@/platform/actions";
import { useFollowing } from "./agentRequests";
import { parseFlow } from "./flowFile";
import { apiFile, fakeBackend, openProject, routeOf, TODOS } from "./testProject";
import { isProjectAddress, readClient, requestFor, runTool } from "./tools";

let back: ReturnType<typeof fakeBackend>;
let off: () => void;
const followed: unknown[] = [];
beforeEach(() => {
  followed.length = 0;
  back = fakeBackend((s) => ({
    status: routeOf(s) === "CreateTodo" ? 201 : 200,
    body: { id: "a1", title: "Write it", accessToken: "s3cret" },
  }));
  openProject();
  useFollowing.setState({ caught: [] });
  off = registerAction({ id: "http.followAgent", title: "x", run: (c) => void followed.push(c.arg) });
});
afterEach(() => {
  off();
  back.restore();
});
const tool = async (name: string, args: Record<string, unknown>) =>
  runTool({ tool: name, args, agent: { taskId: "t" } as never, onResult: () => {} });
const json = async (name: string, args: Record<string, unknown>) => JSON.parse(await tool(name, args));

describe("what an agent is told about the API", () => {
  it("each endpoint with its fields, answers and what it needs first", async () => {
    const told = await json("list_endpoints", {});
    expect(told).toMatchObject({ total: 4, withoutFlow: 4, address: "http://localhost:5000" });
    expect(told.endpoints[1]).toMatchObject({
      endpoint: "POST /api/todos",
      handler: "CreateTodo (src/Todos.cs:4)",
      fields: [{ name: "title", in: "body", required: true, example: "Write it" }],
      answers: [{ status: 201 }, { status: 400 }],
    });
    expect(told.endpoints[2].needs).toEqual(["id from POST /api/todos (id)"]);
    expect(told.rules).toBeTruthy();
  });
  it("only what matches", async () => {
    const told = await json("list_endpoints", { query: "delete todo" });
    expect(told.endpoints.map((e: { endpoint: string }) => e.endpoint)).toEqual(["DELETE /api/todos/{id}"]);
    const flow = apiFile("http/flows/a.http", "# @flow A\n### List\nGET {{host}}/api/todos\n");
    openProject({ flows: [flow] });
    const uncovered = await json("list_endpoints", { uncovered: true });
    expect(uncovered.endpoints).toHaveLength(3);
    expect(uncovered.flows).toEqual([{ path: flow.rel, title: "A", steps: ["List"], last: "not run" }]);
  });
});

describe("send_request", () => {
  it("makes what the request needs, where the user follows it", async () => {
    const told = await json("send_request", { method: "GET", path: "/api/todos/{id}" });
    expect(told).toMatchObject({ status: 200, request: "GET http://localhost:5000/api/todos/{{todoId}}" });
    expect(told.sentFirst).toHaveLength(1);
    expect(told.body).not.toContain("s3cret");
    expect(followed).toEqual([{ agent: "t" }]);
    expect(back.sent[0]!.agent).toBe("t");
  });
  it("sends the value, body and headers it was given", () => {
    const made = requestFor({ method: "get", path: "/api/todos/b2?full=1", headers: [["X-Try", "1"]] });
    expect(parseFlow(made.text).steps[made.index]).toMatchObject({
      url: "{{host}}/api/todos/b2?full=1",
      needs: [],
      checks: [],
    });
    expect(parseFlow(made.text).steps[made.index]!.headers).toContainEqual(["X-Try", "1"]);
    const post = requestFor({ method: "POST", path: "/api/todos", body: '{"title":""}' });
    expect(parseFlow(post.text).steps[post.index]!.body).toBe('{"title":""}');
  });
  it("sends to a path the project has no endpoint for", () => {
    const made = requestFor({ method: "POST", path: "/health/reset", body: "{}" });
    expect(parseFlow(made.text).steps[0]).toMatchObject({
      method: "POST",
      url: "{{host}}/health/reset",
      headers: [["Content-Type", "application/json"]],
    });
  });
  it("never deletes the first one of a list by itself", () => {
    const listed = [TODOS[0]!, TODOS[3]!];
    openProject({}, listed);
    expect(requestFor({ method: "DELETE", path: "/api/todos/{id}" }).missing).toEqual(["todoId"]);
    expect(requestFor({ method: "DELETE", path: "/api/todos/{id}", values: { id: "b2" } }).missing).toEqual([]);
    expect(requestFor({ method: "DELETE", path: "/api/todos/b2" }).missing).toEqual([]);
  });
  it("can be read back in full, without its secrets", async () => {
    const { id } = await json("send_request", { method: "POST", path: "/api/todos", body: { title: "x" } });
    const told = await tool("get_request_details", { request: id });
    expect(told).not.toContain("s3cret");
    expect(JSON.parse(told)).toMatchObject({ id, response: { status: 201 }, handler: "CreateTodo (src/Todos.cs:4)" });
    await expect(tool("get_request_details", { request: "nope" })).rejects.toThrow(/No request nope/);
  });
});

it("runs a flow and tells each step", async () => {
  openProject({ flows: [apiFile("http/flows/a.http", "# @flow A\n### List\nGET {{host}}/api/todos\n")] });
  expect(await json("run_flow", { path: "http/flows/a.http" })).toMatchObject({
    flow: "A",
    passed: true,
    steps: [{ step: "List", state: "passed", status: 200 }],
  });
  await expect(tool("run_flow", { path: "http/flows/b.http" })).rejects.toThrow(/No flow at/);
});

describe("a typed HTTP client", () => {
  const read = (line: string) => readClient(line.split(" "));
  it.each([
    ["curl localhost:5000/api/todos", { method: "GET", path: "localhost:5000/api/todos" }],
    ["curl -sS -X DELETE http://localhost:5000/api/todos/1 -o out.txt", { method: "DELETE" }],
    [
      'curl -XPUT -H X-A:1 --data {"a":1} http://localhost:5000/x',
      { method: "PUT", body: '{"a":1}', headers: [["X-A", "1"]] },
    ],
    ["curl --json {} --url http://localhost:5000/x", { method: "POST", path: "http://localhost:5000/x" }],
    [
      "http POST :5000/api/todos title=Hi done:=true X-A:1",
      { path: "localhost:5000/api/todos", body: '{"title":"Hi","done":true}', headers: [["X-A", "1"]] },
    ],
    ["http :5000/api/todos page==2", { method: "GET", path: "localhost:5000/api/todos?page=2" }],
    ["wget --method=PATCH --body-data={} http://localhost:5000/x", { method: "PATCH", body: "{}" }],
  ])("is read: %s", (line, wanted) => {
    expect(read(line)).toMatchObject(wanted);
  });
  it("isn't guessed at when its data is in a file", () => {
    expect(read("curl -d @body.json localhost:5000/x")).toBeNull();
    expect(read("curl -F a=b localhost:5000/x")).toBeNull();
    expect(read("curl --help")).toBeNull();
  });
  it("is about the project when it goes to its port, whatever the machine is called", () => {
    expect(["http://127.0.0.1:5000/x", "localhost:5000"].every(isProjectAddress)).toBe(true);
    expect(["http://localhost:9000", "https://api.github.com"].some(isProjectAddress)).toBe(false);
  });
});

describe("a command that would reach the API", () => {
  const instead = (alone: boolean, ...lines: string[]) =>
    json("instead_of_command", { alone, requests: lines.map((l) => l.split(" ")) });
  it("is sent from here instead, and says so", async () => {
    const told = await instead(true, "curl http://localhost:5000/api/todos/a1");
    expect(told).toMatchObject({ sent: true, status: 200, request: "GET http://localhost:5000/api/todos/a1" });
    expect(told.note).toContain("send_request");
    expect(useFollowing.getState().caught).toMatchObject([{ kind: "notRun", taskId: "t" }]);
  });
  it("is refused when it is part of a longer one", async () => {
    const told = await instead(
      false,
      "curl http://localhost:5000/api/todos",
      "curl -XPOST http://localhost:5000/api/todos",
    );
    expect(told.refused).toContain("Send GET /api/todos, POST /api/todos with it");
    expect(back.sent).toEqual([]);
  });
  it("is left alone when it goes elsewhere", async () => {
    expect(await instead(true, "curl https://api.github.com/x")).toEqual({ sent: false });
    expect(useFollowing.getState().caught).toEqual([]);
  });
  it("never shows a token it was typed with", async () => {
    await instead(true, "curl -H Authorization:Bearer_x http://localhost:5000/api/todos?token=s3cret");
    expect(useFollowing.getState().caught[0]!.command).not.toContain("s3cret");
  });
});
