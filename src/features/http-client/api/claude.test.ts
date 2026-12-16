import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAction } from "@/platform/actions";
import {
  askHere,
  sideQuestion,
  endpointContext,
  masked,
  maskedHeaders,
  maskedLine,
  projectContext,
  resultContext,
  rowContext,
  staleContext,
  stepContext,
  useAsked,
} from "./claude";
import { startRun, useRuns } from "./runs";
import { apiFile, fakeBackend, openProject, TODOS } from "./testProject";
import { goneSteps } from "./cover";

describe("what never leaves", () => {
  it("hides secrets in JSON by field, and keeps the rest", () => {
    const text = masked(
      JSON.stringify({
        email: "a@b.c",
        password: "hunter2",
        data: [{ refreshToken: "r1", expiresIn: 900, title: "x" }],
      }),
    );
    expect(text).not.toMatch(/hunter2|r1/);
    expect(JSON.parse(text)).toMatchObject({ email: "a@b.c", data: [{ expiresIn: 900, title: "x" }] });
  });
  it.each([
    ["a token in text", "got eyJhbGciOiJI.eyJzdWIi.c2ln now", /eyJ/],
    ["a bearer header", "Authorization: Bearer abc.def", /abc\.def/],
    ["a form body", "user=a&password=hunter2&x=1", /hunter2/],
    ["a body that isn't valid JSON", '{"password": "hunter2", {{x}}}', /hunter2/],
  ])("hides %s", (_name, text, secret) => {
    expect(masked(text)).not.toMatch(secret);
  });
  it("keeps the names of variables: they say where a secret is, not what", () => {
    expect(masked("Authorization: Bearer {{token}}")).toContain("{{token}}");
    expect(masked('{"password": "{{memberPassword}}", {{x}}}')).toContain("{{memberPassword}}");
  });
  it("hides sign-in headers and cookies, and values bound to a query", () => {
    expect(
      maskedHeaders([
        ["Authorization", "Bearer x"],
        ["Set-Cookie", "s=1"],
        ["Accept", "*/*"],
      ]),
    ).toEqual(["Authorization: •••", "Set-Cookie: •••", "Accept: */*"]);
    expect(maskedLine("Executed (3ms) [Parameters=[@p0='secret title'], CommandType='Text']")).toContain(
      "Parameters=[•••]",
    );
  });
});

describe("the context of each place", () => {
  let back: ReturnType<typeof fakeBackend>;
  const flow = apiFile(
    "http/flows/a.http",
    "# @flow Keep a todo\n### Create\nPOST {{host}}/api/todos\n\n### Old\nGET {{host}}/api/tasks\n",
  );
  beforeEach(() => {
    back = fakeBackend(() => ({
      state: "failed",
      status: 400,
      body: { code: "title.required", token: "s3cret" },
      checks: [{ name: "status is 201", passed: false, message: "was 400" }],
    }));
    openProject({ flows: [flow] });
  });
  afterEach(() => back.restore());

  it("an endpoint: its handler, fields, answers and flows", () => {
    const c = endpointContext(TODOS[1]!);
    expect(c).toMatchObject({ label: "POST /api/todos", path: "/p/src/Todos.cs", startLine: 4 });
    expect(c.body).toContain("handled by CreateTodo");
    expect(c.body).toContain("title (body, required)");
    expect(c.body).toContain("Documented answers: 201; 400");
    expect(c.body).toContain("Flows that cover it: Keep a todo.");
    expect(endpointContext(TODOS[0]!).body).toContain("No flow covers it.");
  });
  it("an answer: the request, the failed check and the body without its token", async () => {
    await startRun("k", { path: flow.path, text: flow.text, only: 0, address: "http://localhost:5000" });
    await vi.waitFor(() => expect(Object.keys(useRuns.getState().exchanges)).toHaveLength(1));
    const c = await resultContext(useRuns.getState().runs[0]!, 0);
    expect(c.body).toContain("- status is 201: was 400");
    expect(c.body).toContain("title.required");
    expect(c.body).not.toContain("s3cret");
    expect(c).toMatchObject({ path: "/p/src/Todos.cs", startLine: 4 });
  });
  it("a saved row: values, but not of a secret column", () => {
    const body = rowContext(
      {
        table: { source: "s", schema: "public", table: "User" },
        kind: "updated",
        key: "Id = 1",
        keyValues: { Id: "1" },
        columns: [
          { column: "Name", before: "a", after: "b" },
          { column: "PasswordHash", before: "h1", after: "h2" },
        ],
      },
      TODOS[1]!,
    ).body!;
    expect(body).toContain("- Name: a → b");
    expect(body).not.toMatch(/h1|h2/);
  });
  it("a step, an out-of-date flow, and the whole project", async () => {
    expect(stepContext(flow, 0)).toMatchObject({ label: "Create", path: "/p/src/Todos.cs" });
    expect((await staleContext(flow, goneSteps(flow.flow, TODOS))).body).toContain(
      "- step 2, Old: GET {{host}}/api/tasks",
    );
    expect(projectContext().body).toContain("3 of 4 without a flow");
    expect(projectContext().body).toContain("No sign-in profile is set up.");
  });
});

describe("asking", () => {
  const queued: { text: string; context: unknown[] }[] = [];
  let answer = "";
  let offs: (() => void)[] = [];
  beforeEach(() => {
    queued.length = 0;
    useAsked.setState({ byPlace: {} });
    offs = [
      registerAction({
        id: "agents.askAside",
        title: "x",
        run: (c) => (c.arg as { onAnswer: (s: string) => void }).onAnswer(answer),
      }),
      registerAction({ id: "agents.enqueue", title: "x", run: (c) => void queued.push(c.arg as never) }),
    ];
  });
  afterEach(() => offs.forEach((f) => f()));

  it("answers a question where it was asked, and leaves the chat alone", async () => {
    answer = "The title is empty.";
    await askHere("row", { label: "x" }, "Why 400?");
    expect(useAsked.getState().byPlace.row).toMatchObject([{ state: "answered", answer, question: "Why 400?" }]);
    expect(queued).toEqual([]);
  });
  it("sends what needs work to the chat with its context", async () => {
    answer = "[chat] I'll add the check.";
    await askHere("row", { label: "POST /api/todos" }, "Fix it");
    expect(useAsked.getState().byPlace.row).toMatchObject([{ state: "chat", answer: "I'll add the check." }]);
    expect(queued).toMatchObject([{ text: "Fix it", context: [{ label: "POST /api/todos" }] }]);
  });
  it("asks for a body without a way out to the chat, and lets a hidden task read files", () => {
    const own = (o: Parameters<typeof sideQuestion>[3]) => sideQuestion({ label: "x" }, "Write it", [], o);
    expect(own({})).toContain("[chat]");
    expect(own({ by: "alone" })).toContain("[chat]");
    expect(own({ by: "alone" })).toContain("reading the project's files");
    expect(own({ whole: true })).not.toContain("[chat]");
    expect(own({ by: "alone", whole: true })).not.toContain("[chat]");
  });
  it("goes to the chat when nobody can answer aside", async () => {
    offs.shift()!();
    await askHere("row", { label: "x" }, "Why?");
    expect(queued).toHaveLength(1);
  });
});
