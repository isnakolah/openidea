import { describe, expect, it } from "vitest";
import {
  checkLabel,
  emptyStep,
  insertStep,
  moveStep,
  parseFlow,
  printCheck,
  printFlow,
  readScript,
  replaceStep,
  shownCheck,
  slug,
  subjectExpression,
  titleOfFile,
  variablesOf,
  type Check,
} from "./flowFile";

const FLOW = `# @flow Complete a todo
# @as Member
import ../auth.http

### Create todo
# @name createTodo
# @needs signIn
POST {{host}}/api/v1/todos
Authorization: Bearer {{memberToken}}
Content-Type: application/json

{ "title": "Write the API contract" }

> {%
client.test("Status is 201", function () {
  client.assert(response.status === 201);
});
client.test("completed is false", function() { client.assert(response.body.completed === false, "open"); });
client.global.set("todoId", response.body.id);
%}

### Complete it
# written by hand
POST {{host}}/api/v1/todos/{{todoId}}/complete

> {%
client.test("within a second", function () {
  client.assert(response.body.items.filter(function (i) { return i.ok; }).length > 1);
});
%}
`;

describe("parseFlow", () => {
  it("reads the flow's name and profile, and each step's request, checks and passed values", () => {
    const flow = parseFlow(FLOW);
    expect([flow.title, flow.as, flow.steps.length]).toEqual(["Complete a todo", "Member", 2]);
    expect(flow.steps[0]).toMatchObject({
      title: "Create todo",
      id: "createTodo",
      needs: ["signIn"],
      method: "POST",
      url: "{{host}}/api/v1/todos",
      headers: [
        ["Authorization", "Bearer {{memberToken}}"],
        ["Content-Type", "application/json"],
      ],
      body: `{ "title": "Write the API contract" }`,
      checks: [
        { subject: "status", op: "is", value: "201" },
        { subject: "completed", op: "is", value: "false" },
      ],
      passes: [{ from: "id", name: "todoId" }],
      script: "",
      line: 4,
      requestLine: 7,
    });
  });

  it("keeps what the form can't show", () => {
    const step = parseFlow(FLOW).steps[1]!;
    expect(step.checks).toEqual([]);
    expect(step.preamble).toEqual(["# written by hand"]);
    expect(step.script).toContain("i.ok");
  });

  it("reads back what it prints", () => {
    const flow = parseFlow(FLOW);
    const again = parseFlow(printFlow(flow));
    const plain = (f: typeof flow) => f.steps.map(({ line: _l, requestLine: _r, endLine: _e, ...s }) => s);
    expect(plain(again)).toEqual(plain(flow));
    expect(again.head).toBe(flow.head);
  });

  it("reads a file whose first request has no separator", () => {
    const flow = parseFlow(
      "# @name ping\nGET http://localhost/ping HTTP/1.1\n\n### Next\nhttp://localhost/b\n  ?x=1\n  &y=2\n",
    );
    expect(flow.steps.map((s) => [s.title, s.method, s.url])).toEqual([
      ["ping", "GET", "http://localhost/ping"],
      ["Next", "GET", "http://localhost/b?x=1&y=2"],
    ]);
  });
});

describe("checks", () => {
  const checks: Check[] = [
    { subject: "status", op: "is", value: "200" },
    { subject: "code", op: "isNot", value: '"todo.not_found"' },
    { subject: "completedAt", op: "isSet", value: "" },
    { subject: "items[0].deletedAt", op: "isNotSet", value: "" },
    { subject: "title", op: "contains", value: '"plan"' },
    { subject: "email", op: "matches", value: '"^a.+b$"' },
    { subject: "total", op: "greater", value: "3" },
    { subject: "total", op: "less", value: "9" },
    { subject: "items", op: "count", value: "2" },
    { subject: "header.Location", op: "contains", value: '"/todos/"' },
    { subject: 'data["odd key"].id', op: "is", value: "{{todoId}}" },
  ];
  it.each(checks)("reads back $subject $op", (check) => {
    expect(readScript(printCheck(check))).toEqual({ checks: [check], passes: [], rest: "" });
  });

  it("names a check in words", () => {
    expect(checks.slice(0, 4).map(checkLabel)).toEqual([
      "Status is 200",
      "code is not todo.not_found",
      "completedAt is set",
      "items[0].deletedAt is not set",
    ]);
  });
});

describe("editing", () => {
  const titles = (text: string) => parseFlow(text).steps.map((s) => s.title);

  it("changes one step and leaves the rest as written", () => {
    const step = parseFlow(FLOW).steps[0]!;
    const next = replaceStep(FLOW, 0, { ...step, checks: [{ subject: "status", op: "is", value: "200" }] });
    expect(next).toContain("response.status === 200");
    expect(next.slice(next.indexOf("### Complete it"))).toBe(FLOW.slice(FLOW.indexOf("### Complete it")));
    expect(next.startsWith("# @flow Complete a todo\n# @as Member\nimport ../auth.http\n\n### Create todo")).toBe(true);
  });

  it("removes, adds and moves steps", () => {
    expect(titles(replaceStep(FLOW, 0, null))).toEqual(["Complete it"]);
    const three = insertStep(FLOW, 1, emptyStep({ title: "Read it", url: "{{host}}/x" }));
    expect(titles(three)).toEqual(["Create todo", "Read it", "Complete it"]);
    expect(titles(insertStep(FLOW, 9, emptyStep({ title: "Last", url: "/x" })))).toEqual([
      "Create todo",
      "Complete it",
      "Last",
    ]);
    expect(titles(moveStep(three, 2, 0))).toEqual(["Complete it", "Create todo", "Read it"]);
    expect(titles(moveStep(three, 0, 2))).toEqual(["Read it", "Complete it", "Create todo"]);
  });
});

it("finds the variables a step reads, and names files", () => {
  expect(variablesOf(parseFlow(FLOW).steps[0]!)).toEqual(["host", "memberToken"]);
  expect([slug("Complete a todo!"), slug("待办"), titleOfFile("/a/complete-a-todo.http")]).toEqual([
    "complete-a-todo",
    "待办",
    "Complete a todo",
  ]);
});

it("compares with a passed value as text: an ID may be a number in the answer", () => {
  const id = { subject: "id", op: "is", value: "{{orderId}}" } as const;
  expect(printCheck(id)).toContain('client.assert(String(response.body.id) === String(client.global.get("orderId")));');
  for (const c of [id, { ...id, op: "isNot" }] as const) expect(readScript(printCheck(c)).checks).toEqual([c]);
  // As it was written before.
  expect(
    readScript('client.test("id", function () { client.assert(response.body.id === client.global.get("orderId")); });')
      .checks,
  ).toEqual([id]);
});

it("checks that one item of a list has a value, or none has", () => {
  for (const [subject, expression, one] of [
    ["*.id", "Object.values(response.body).flat().map((x) => x.id)", "one of them has id {{orderId}}"],
    [
      "data.*.owner.id",
      "Object.values(response.body.data).flat().map((x) => x.owner.id)",
      "one of data has owner.id {{orderId}}",
    ],
  ] as const) {
    expect(subjectExpression(subject)).toBe(expression);
    const has = { subject, op: "contains", value: "{{orderId}}" } as const;
    const none = { ...has, op: "isNot" } as const;
    expect(checkLabel(has)).toBe(one);
    expect(checkLabel(none)).toBe(one.replace("one", "none"));
    expect(printCheck(has)).toContain(
      `client.assert(${expression}.map(String).includes(String(client.global.get("orderId"))))`,
    );
    expect([has, none].map((c) => readScript(printCheck(c)).checks)).toEqual([[has], [none]]);
  }
});

it("reads and writes a value from lists kept by a key", () => {
  for (const [subject, expression] of [
    ["*[0].id", "Object.values(response.body).flat()[0].id"],
    ["data.*[2].name", "Object.values(response.body.data).flat()[2].name"],
    ["*", "Object.values(response.body).flat()"],
  ] as const) {
    expect(subjectExpression(subject)).toBe(expression);
    const text = `### A\nGET /a\n\n> {%\nclient.global.set("x", ${expression});\n%}\n`;
    expect(parseFlow(text).steps[0]!.passes).toEqual([{ name: "x", from: subject }]);
  }
});

describe("a field named as the form names something else", () => {
  const step = (subject: string) => ({
    ...emptyStep({ id: "a", title: "A", method: "GET", url: "{{host}}/a" }),
    checks: [{ subject, op: "is" as const, value: '"Active"' }],
  });

  it.each([
    ["body.status", "response.body.status"],
    ["body.status.code", "response.body.status.code"],
    ["body.header", "response.body.header"],
    ["body.body", "response.body.body"],
    ["items[0].status", "response.body.items[0].status"],
    ["statusText", "response.body.statusText"],
  ])("%s is %s, and is read back so", (subject, expression) => {
    expect(subjectExpression(subject)).toBe(expression);
    const text = replaceStep("### x\nGET /\n", 0, step(subject));
    expect(parseFlow(text).steps[0]!.checks[0]!.subject).toBe(subject);
  });

  it("is told apart from the HTTP status, also in a list's items", () => {
    expect(subjectExpression("status")).toBe("response.status");
    const each = replaceStep("### x\nGET /\n", 0, step("items.*.status"));
    expect(parseFlow(each).steps[0]!.checks[0]!.subject).toBe("items.*.status");
    expect(checkLabel({ subject: "body.status", op: "is", value: '"Active"' })).toBe("body.status is Active");
    const sent = { ...step("body.status"), body: '{"status": "Active"}' };
    expect(shownCheck(sent.checks[0]!, sent)).toBe("body.status is the one sent");
  });
});

describe("a check someone wrote by hand", () => {
  it.each([
    ['client.test("a", function () { client.assert(response.status === 200); });', "status", "200"],
    ['client.test("a", () => { client.assert(response.status === 200, "no"); });', "status", "200"],
    ['client.test("a", () => client.assert(response.status === 200));', "status", "200"],
    ["client.test('a', () =>\n  client.assert(response.body.title === 'x', \"no\")\n)", "title", '"x"'],
    [
      'client.test("a", () => client.assert(String(response.body.id) === String(client.global.get("todoId"))));',
      "id",
      "{{todoId}}",
    ],
  ])("%s", (script, subject, value) => {
    expect(readScript(script)).toEqual({ checks: [{ subject, op: "is", value }], passes: [], rest: "" });
  });
  it("is read one by one, and kept as a script when the form can't show it", () => {
    const two = 'client.test("a", () => client.assert(response.status === 201));\n'.repeat(2);
    expect(readScript(two).checks).toHaveLength(2);
    const odd = 'client.test("a", () => client.assert(response.status === 200 && response.body.ok));';
    expect(readScript(odd)).toEqual({ checks: [], passes: [], rest: odd });
  });
});
