import { describe, expect, it } from "vitest";
import type { HttpRunResult, HttpStepResult } from "@/platform/ipc";
import { bestExample, csharpTest, originOf, readStyle } from "./csharpTest";
import { parseFlow } from "./flowFile";
import { flowText, isProven, judge, noticed, refusals, ruleResults, rulesOf, stepsOf, type ProposedStep } from "./good";
import type { OpenApi } from "./openapi";

const r = (method: string, url: string) => ({ method, url });
const endpoints = [r("POST", "/api/v1/todos"), r("GET", "/api/v1/todos/{id}"), r("DELETE", "/api/v1/todos/{id}")];
const openapi = {
  openapi: "3.1.0",
  paths: {
    "/api/v1/todos": {
      post: {
        requestBody: {
          content: { "application/json": { schema: { type: "object", properties: { title: { type: "string" } } } } },
        },
        responses: { 201: {} },
      },
    },
  },
} as unknown as OpenApi;
const known = { endpoints, openapi, flows: [], path: "http/flows/new.http", profiles: ["Member"] };
const status = (value: number) => ({ subject: "status", op: "is", value });
const create: ProposedStep = {
  title: "Create a todo",
  method: "post",
  path: "/api/v1/todos",
  body: { title: "Write it" },
  checks: [status(201), { subject: "title", op: "is", value: "Write it" }],
  passes: { todoId: "id" },
};
const read: ProposedStep = {
  title: "Read it back",
  method: "GET",
  path: "/api/v1/todos/{{todoId}}",
  checks: [status(200), { subject: "title", op: "is", value: "Write it" }],
};

describe("a proposed flow", () => {
  it("is written as a file the IDE reads back", () => {
    const flow = parseFlow(flowText("Keep a todo", "Member", stepsOf([create, read])));
    expect(flow).toMatchObject({ title: "Keep a todo", as: "Member" });
    expect(flow.steps.map((s) => [s.id, s.method, s.url])).toEqual([
      ["createATodo", "POST", "{{host}}/api/v1/todos"],
      ["readItBack", "GET", "{{host}}/api/v1/todos/{{todoId}}"],
    ]);
    expect(flow.steps[0]!.checks[1]).toEqual({ subject: "title", op: "is", value: '"Write it"' });
    expect(refusals(flow.steps, known)).toEqual([]);
  });

  it("sends the headers a step needs, from values of earlier answers too", () => {
    const cached = {
      ...read,
      title: "Ask again",
      headers: { "If-None-Match": "{{etag}}" },
      checks: [status(304)],
    };
    const steps = stepsOf([create, { ...read, passes: { etag: "header.ETag" } }, cached]);
    expect(refusals(steps, known)).toEqual([]);
    const back = parseFlow(flowText("Read a todo twice", "Member", steps));
    expect(back.steps[1]!.passes).toEqual([{ name: "etag", from: "header.ETag" }]);
    expect(back.steps[2]!.headers).toEqual([["If-None-Match", "{{etag}}"]]);
    const merge = { ...create, headers: { "content-type": "application/merge-patch+json" } };
    expect(stepsOf([merge])[0]!.headers).toEqual([["content-type", "application/merge-patch+json"]]);
    const token = { ...read, headers: { Authorization: "Bearer {{todoId}}" } };
    expect(refusals(stepsOf([create, token]), known).join()).toMatch(/pasted token/);
  });

  it.each([
    ["a route that doesn't exist", { ...read, path: "/api/v1/tasks/{{todoId}}" }, /no endpoint is GET/],
    ["a field not in the schema", { ...create, body: { title: "a", colour: "red" } }, /colour isn't a field/],
    ["a pasted ID", { ...read, path: "/api/v1/todos/7f9c2e0a" }, /pasted ID/],
    ["a pasted token", { ...create, body: { title: "eyJhbGciOiJIUzI1NiJ9.e30" } }, /pasted token/],
    ["a step with no check", { ...read, checks: [] }, /no check/],
    ["a value nobody passes on", { ...read, path: "/api/v1/todos/{{other}}" }, /\{\{other\}\} is used before/],
    ["a profile that isn't there", { ...read, profile: "Boss" }, /no sign-in profile Boss/],
  ])("is refused for %s", (_name, step, reason) => {
    expect(refusals(stepsOf([create, step]), known).join("\n")).toMatch(reason);
  });

  it("may use an ID that isn't there when the step is about that", () => {
    const missing = { ...read, path: "/api/v1/todos/7f9c2e0a", checks: [status(404)] };
    expect(refusals(stepsOf([missing]), known)).toEqual([]);
  });

  it("is refused as a copy, unless it changes that flow", () => {
    const steps = stepsOf([create, read]);
    const flows = [
      { path: "http/flows/keep.http", title: "Keep a todo", flow: parseFlow(flowText("Keep a todo", null, steps)) },
    ];
    expect(refusals(steps, { ...known, flows }).join()).toMatch(/copy of "Keep a todo"/);
    expect(refusals(steps, { ...known, flows, path: "http/flows/keep.http" })).toEqual([]);
  });
});

const result = (over: Partial<HttpStepResult>): HttpStepResult => ({
  step: 0,
  state: "passed",
  exchange: null,
  startMs: 0,
  totalMs: 1,
  ttfbMs: 1,
  status: 200,
  statusText: "OK",
  size: 0,
  error: null,
  checks: [],
  scriptError: null,
  uses: [],
  saved: [],
  traceId: null,
  signIn: null,
  resent: false,
  tried: [],
  unnoticed: [],
  ...over,
});
const run = (results: HttpStepResult[], passed = true): HttpRunResult => ({
  run: {
    id: "1",
    title: "t",
    file: null,
    only: null,
    startedMs: 0,
    agent: null,
    steps: results.map((_, i) => ({
      file: null,
      request: i,
      line: 0,
      name: `s${i + 1}`,
      method: "GET",
      url: "",
      profile: null,
      neededBy: null,
      title: null,
    })),
  },
  results,
  passed,
  stopped: false,
  totalMs: 1,
});

describe("proof", () => {
  const steps = stepsOf([create, read]);
  const tried = ["status 500", "empty body", "no id", "empty title"];

  it("counts a value one step lets through once a later step reads it back", () => {
    const seen = noticed(
      steps,
      run([
        result({ tried, unnoticed: ["no id", "empty title"] }),
        result({ tried: ["status 500", "empty body", "empty title"], unnoticed: [] }),
      ]),
    );
    expect(seen.map((n) => n.step)).toEqual([1, 1, 1, 2]);
  });

  it("is good only when it passes twice, notices everything and follows the rules", () => {
    const good = run([result({ tried }), result({ tried: ["status 500"] })]);
    expect(isProven(judge("Keep a todo", steps, good, good, null))).toBe(true);
    const second = run(
      [result({ state: "failed", status: 409, checks: [{ name: "Status is 201", passed: false, message: null }] })],
      false,
    );
    expect(judge("Keep a todo", steps, good, second, null).problems[0]).toMatch(/only works once.*409/);
    const weak = run([result({ tried, unnoticed: ["status 500"] }), result({})]);
    expect(judge("Keep a todo", steps, weak, weak, null).problems.join()).toMatch(/Server error/);
  });

  it("blames the API for a server error, not the flow", () => {
    const broken = run([result({ state: "failed", status: 500 })], false);
    expect(judge("Keep a todo", steps, broken, null, null).apiBug).toBe("Expected 201, got 500");
    expect(judge("Keep a todo", steps, broken, null, null).went?.map((w) => w.state)).toContain("failed");
    expect(judge("Keep a todo", steps, broken, null, "The API isn't running").blocked).toBe("The API isn't running");
  });

  it("checks the rules", () => {
    const fixes = (title: string, list: ProposedStep[]) =>
      ruleResults(title, stepsOf(list)).flatMap((x) => (x.fix ? [x.fix] : []));
    expect(fixes("Keep a todo", [create, read])).toEqual([]);
    expect(fixes("Keep a todo", [create]).join()).toMatch(/no later GET/);
    expect(fixes("POST /api/v1/todos", [create, read]).join()).toMatch(/isn't what a person does/);
    const vague = { ...read, checks: [status(404), { subject: "message", op: "is", value: "Not here" }] };
    expect(fixes("Keep a todo", [vague]).join()).toMatch(/Check its code/);
    const byCode = { ...read, checks: [status(404), { subject: "detail", op: "is", value: "todo.not_found" }] };
    expect(fixes("Keep a todo", [byCode])).toEqual([]);
    const there = { ...read, checks: [status(404), { subject: "detail", op: "isSet" }] };
    expect(fixes("Keep a todo", [there])).toEqual([]);
    expect(rulesOf("# Rules\n\n- One\n2. Two\ntext")).toEqual(["One", "Two"]);
  });
});

const EXAMPLE = `using System.Net;
using My.Api.DTOs;

namespace My.Tests.Journeys;

public class TokenJourney(
    CustomWebApplicationFactory factory
) : IntegrationTestBase(factory)
{
    [Fact(DisplayName = "Token journey")]
    public async Task Token_Works()
    {
        // Arrange
        LoginDTO user = FakeData.Login.Generate();
        Client.SetBearerToken(await Client.CreateSoloUser(user.Email, user.Password));

        HttpResponseMessage me = await Client.GetAsync("/me");
        me.StatusCode.Should().Be(HttpStatusCode.OK);
    }
}
`;

describe("csharpTest", () => {
  it("writes a flow the way the project's own tests are written", () => {
    const style = readStyle(EXAMPLE)!;
    expect(style).toMatchObject({
      namespace: "My.Tests.Journeys",
      client: "Client",
      fluent: true,
      suffix: "Journey",
      attribute: "Fact",
    });
    expect(style.signIn).toHaveLength(2);
    const flow = parseFlow(
      flowText(
        "Keep a todo",
        "Member",
        stepsOf([create, read, { ...read, title: "Signed out", profile: "none", checks: [status(401)] }]),
      ),
    );
    const code = csharpTest(flow, "Keep a todo", "http/flows/keep-a-todo.http", style, null);
    expect(code).toContain(
      "public class KeepTodoJourney(\n    CustomWebApplicationFactory factory\n) : IntegrationTestBase(factory)\n{",
    );
    expect(code).toContain('[Fact(DisplayName = "Keep a todo: Create a todo → Read it back → Signed out")]');
    expect(code).toContain("Client.SetBearerToken(await Client.CreateSoloUser(user.Email, user.Password));");
    expect(code).toContain("createATodoResponse.StatusCode.Should().Be(HttpStatusCode.Created);");
    expect(code).toContain('string todoId = createATodoBody.GetProperty("id").ToString();');
    expect(code).toContain('new(HttpMethod.Get, $"/api/v1/todos/{todoId}")');
    expect(code).toContain('readItBackBody.GetProperty("title").GetString().Should().Be("Write it");');
    expect(code).toContain("HttpStatusCode.Unauthorized");
    expect(originOf(code)).toEqual({ flow: "http/flows/keep-a-todo.http", edited: false });
    expect(originOf(code.replace("Write it", "Mine"))).toMatchObject({ edited: true });
    expect(originOf(EXAMPLE)).toBeNull();
  });

  it("learns from the test that tells a whole story", () => {
    const unit = "public class UnitTests { [Fact] public void A() { Client.GetAsync(x); } }";
    expect(
      bestExample([
        { path: "Unit.cs", text: unit },
        { path: "Journeys/Token.cs", text: EXAMPLE },
      ]),
    ).toBe("Journeys/Token.cs");
    expect(bestExample([{ path: "x.cs", text: "class A {}" }])).toBeNull();
  });
});

it("takes a name that says what a person does, also when it starts with a method's word", () => {
  const refused = (title: string) => ruleResults(title, []).some((r) => r.fix?.includes("isn't what a person does"));
  for (const title of ["Delete a note", "Post a comment", "Get a refund", "Put a book back"])
    expect([title, refused(title)]).toEqual([title, false]);
  for (const title of ["DELETE a note", "Delete /notes/{id}", "GET /notes", "Test notes", "Flow 2", "abc"])
    expect([title, refused(title)]).toEqual([title, true]);
});

it("reads body.title and response.body.title as title, and keeps a field that is called body or status", () => {
  const [step] = stepsOf([
    {
      title: "Create a todo",
      method: "POST",
      path: "/api/todos",
      checks: ["status", "body.title", "response.body.id", "body[0].id", "body.status", "body.body", "header.ETag"].map(
        (subject) => ({ subject, op: "isSet" }),
      ),
      passes: { todoId: "body.id", etag: "header.ETag" },
    } as ProposedStep,
  ]);
  expect(step!.checks.map((c) => c.subject)).toEqual([
    "status",
    "title",
    "id",
    "[0].id",
    "body.status",
    "body.body",
    "header.ETag",
  ]);
  expect(step!.passes.map((p) => p.from)).toEqual(["id", "header.ETag"]);
  expect(flowText("Keep", null, [step!])).toContain('client.global.set("todoId", response.body.id)');
});
