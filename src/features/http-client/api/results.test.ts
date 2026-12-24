import { describe, expect, it } from "vitest";
import type { TableChange } from "@/platform/serverLog";
import { checkLabel, parseFlow, type Check } from "./flowFile";
import {
  checkLines,
  effectOf,
  errorCode,
  failedInBrief,
  fieldForColumn,
  inLoop,
  matchesSaved,
  queryLine,
  rejectedFields,
  sameValue,
  savedText,
  valueAt,
} from "./results";
import type { RowChanges } from "./rows";
import { exchange, result } from "./testProject";

describe("values of an answer", () => {
  const x = exchange(200, { data: [{ id: "a1", title: "Write it" }] }, {}, [["ETag", "v1"]]);
  it("finds a value in lists kept by a key", () => {
    const kept = exchange(200, { a: [], b: [{ id: "b1" }, { id: "b2" }] });
    expect(valueAt(kept, "*[1].id")).toBe("b2");
    expect(valueAt(kept, "*[5].id")).toBeUndefined();
    expect((valueAt(kept, "*.id") as string[])[1]).toBe("b2");
  });
  it("finds a status, a header and a field", () => {
    expect(valueAt(x, "status")).toBe(200);
    expect(valueAt(x, "body.status")).toBeUndefined();
    expect(valueAt(x, "header.etag")).toBe("v1");
    expect(valueAt(x, "data[0].title")).toBe("Write it");
    expect(valueAt(x, "data[3].title")).toBeUndefined();
    expect(valueAt(null, "status")).toBeUndefined();
  });
});

describe("checks with what they expected and got", () => {
  const step = parseFlow(
    `### Create
POST {{host}}/api/todos

> {%
  client.test("status is 201", () => client.assert(response.status === 201));
%}
`,
  ).steps[0]!;
  it("keeps a hand-written check as it is", () => {
    const r = result({ checks: [{ name: "mine", passed: false, message: "no" }] });
    expect(checkLines(r, step, exchange(200, {}))).toEqual([
      { label: "mine", passed: false, message: "no", check: null, expected: null, actual: null },
    ]);
  });
  it("knows a check by the name it was given in the file", () => {
    const own = { body: "", checks: [{ name: "status", subject: "status", op: "is" as const, value: "200" }] };
    const r = result({ status: 500, checks: [{ name: "status", passed: false, message: "assertion failed" }] });
    expect(checkLines(r, own, exchange(500, {}))[0]).toMatchObject({ expected: "200 OK", check: own.checks[0] });
  });
  it("shows the value a variable had, not its name", () => {
    const own = { body: "", checks: [{ subject: "id", op: "is" as const, value: "{{todoId}}" }] };
    const r = result({
      checks: [{ name: "id is {{todoId}}", passed: false, message: null }],
      uses: [{ name: "todoId", value: "a1", from: null, secret: false }] as never,
    });
    expect(checkLines(r, own, exchange(200, { id: "b2" }))[0]).toMatchObject({ expected: "a1", actual: "b2" });
  });
  it("says when the API gives back what was sent", () => {
    const check: Check = { subject: "title", op: "is", value: '"Write it"' };
    const r = result({ checks: [{ name: checkLabel(check), passed: true, message: null }] });
    const line = (body: string) => checkLines(r, { body, checks: [check] }, exchange(200, {}))[0]!.label;
    expect(line('{ "title": "Write it" }')).toBe("title is the one sent");
    expect(line('{ "title": "Other" }')).toBe("title is Write it");
  });
  it("says both statuses in words", () => {
    const check: Check = { subject: "status", op: "is", value: "201" };
    const own = { body: "", checks: [check] };
    const r = result({ checks: [{ name: checkLabel(check), passed: false, message: null }] });
    expect(checkLines(r, own, exchange(400, {}))[0]).toMatchObject({
      expected: "201 Created",
      actual: "400 Bad Request",
    });
  });
});

describe("a refused request", () => {
  it.each([
    ["ASP.NET Core", { errors: { Title: ["Required.", "Too short."] } }, { title: "Required. Too short." }],
    ["FastAPI", { detail: [{ loc: ["body", "sku"], msg: "Field required" }] }, { sku: "Field required" }],
    [
      "Spring",
      { errors: [{ field: "order.total", defaultMessage: "x", message: "must be positive" }] },
      { "order.total": "must be positive", total: "must be positive" },
    ],
    ["JSON pointers", { violations: [{ pointer: "/data/name", detail: "is taken" }] }, { name: "is taken" }],
    [
      "lists",
      { errors: { "Addresses[0].City": ["Required."], "$.addresses[1].zip": ["Bad."] } },
      { "addresses.0.city": "Required.", "addresses.1.zip": "Bad." },
    ],
    [
      "FastAPI lists",
      { detail: [{ loc: ["body", "addresses", 0, "city"], msg: "Field required" }] },
      { "addresses.0.city": "Field required" },
    ],
    ["Laravel", { message: "x", errors: { email: ["Taken."] } }, { email: "Taken." }],
  ])("names its fields in the shape of %s", (_stack, body, fields) => {
    expect(rejectedFields(exchange(422, body))).toEqual(fields);
  });
  it("names none when the server broke or the answer is fine", () => {
    expect(rejectedFields(exchange(500, { errors: { title: ["x"] } }))).toEqual({});
    expect(rejectedFields(exchange(200, { errors: { title: ["x"] } }))).toEqual({});
  });
  it("finds the error code", () => {
    expect(errorCode(exchange(400, { code: "request.invalid" }))).toBe("request.invalid");
    expect(errorCode(exchange(400, { error: { code: "E1" } }))).toBe("E1");
    expect(errorCode(exchange(400, { error: "invalid_grant" }))).toBe("invalid_grant");
    expect(errorCode(exchange(400, "<html>"))).toBeNull();
  });
});

describe("what was saved", () => {
  it("is said per table", () => {
    const changes: TableChange[] = [
      { table: "Todo", kind: "added", rows: 1 },
      { table: "Outbox", kind: "removed", rows: 3 },
    ];
    expect(savedText(changes)).toBe("1 row added to Todo, 3 rows removed from Outbox");
    expect(savedText([...changes, { table: "Role", kind: "updated", rows: 1 }])).toBe(
      "1 row added to Todo, 2 more changes",
    );
    expect(savedText([])).toBeNull();
  });
  it("finds the answer's field of a column across naming styles", () => {
    const body = { completedAt: null, isDone: true, updatedAt: "x" };
    expect(fieldForColumn("CompletedOn", body)).toBe("completedAt");
    expect(fieldForColumn("is_done", body)).toBe("isDone");
    expect(fieldForColumn("last_modified_at", body)).toBe("updatedAt");
    expect(fieldForColumn("owner", body)).toBeNull();
  });
  it("compares a database value with a JSON one", () => {
    expect(sameValue("t", true)).toBe(true);
    expect(sameValue("42", 42)).toBe(true);
    expect(sameValue("2026-12-15 19:41:20.123+00", "2026-12-15T19:41:20.123Z")).toBe(true);
    expect(sameValue("2026-12-15 19:41:20", "2026-12-15T20:41:20Z")).toBe(false);
    expect(sameValue(null, null)).toBe(true);
    expect(sameValue(null, "x")).toBe(false);
  });
  it("notices an answer that says something else than what was saved", () => {
    const saved = (after: string): RowChanges => ({
      compared: true,
      changes: [
        {
          table: { source: "s", schema: "public", table: "Todo" },
          kind: "added",
          key: "Id = 1",
          keyValues: { Id: "1" },
          columns: [
            { column: "Id", before: null, after: "1" },
            { column: "Title", before: null, after },
          ],
        },
      ],
    });
    const x = exchange(201, { id: "ndOMmv", title: "Write it" });
    expect(matchesSaved(saved("Write it"), x)).toEqual({ ok: true, field: null });
    expect(matchesSaved(saved("write it"), x)).toEqual({ ok: false, field: "title" });
    expect(matchesSaved(saved("Write it"), exchange(204, ""))).toBeNull();
  });
});

describe("where a query is from", () => {
  it.each([
    ["C#", "foreach (var id in ids)\n{\n    await db.Todos.FindAsync(id);\n}", 2, true],
    ["Python", "for order in orders:\n    session.query(Line).get(order.id)", 1, true],
    ["JavaScript", "ids.map(async (id) => {\n  return db.todo.find(id);\n});", 1, true],
    ["after a loop", "    foreach (var x in y)\n    {\n    }\n    await db.Todos.ToListAsync();", 3, false],
  ])("knows a loop in %s", (_name, text, line, loop) => {
    expect(inLoop(text.split("\n"), line)).toBe(loop);
  });
  it("finds the handler's line that uses the table", () => {
    const text = "using Todos;\npublic class H\n{\n    var x = await db.Categories.ToListAsync();\n}";
    expect(queryLine(text, { tables: ["public.Category"], verb: "SELECT" })).toEqual({ line: 3, loop: false });
    expect(queryLine(text, { tables: ["Order"], verb: "SELECT" })).toBeNull();
  });
});

it("says in a row's width what a step did", () => {
  const trace = (...changes: object[]) => ({ lines: [], changes, queries: [{}] }) as never;
  const add = { table: "Todo", kind: "added", rows: 1 };
  expect(effectOf("POST", [], trace(add))).toBe("1 row added");
  expect(effectOf("POST", [], trace({ ...add, rows: 3 }, { ...add, kind: "updated" }))).toBe("3 rows added +1");
  expect(effectOf("DELETE", [], trace({ ...add, kind: "updated", hidden: true }))).toBe("1 row marked deleted");
  expect(effectOf("GET", [], trace())).toBe("read only");
  expect(effectOf("POST", [], trace())).toBe("nothing changed");
  expect(effectOf("POST", [], { lines: [], changes: [], queries: [] } as never)).toBe("");
  expect(effectOf("POST", [], null)).toBe("");
  const refused = [
    { subject: "status", op: "is" as const, value: "404" },
    { subject: "code", op: "is" as const, value: '"todo.not_found"' },
  ];
  expect(effectOf("GET", refused, trace())).toBe("todo.not_found");
});

describe("a failed check in one line", () => {
  const brief = (label: string, expected: string | null, actual: string | null) =>
    failedInBrief({ label, expected, actual });
  it("is the whole story for a status", () => {
    expect(brief("Status is 201", "201 Created", "400 Bad Request")).toEqual({
      text: "Expected 201, got 400",
      whole: true,
    });
  });
  it("goes under the label of any other check, and shows an empty value", () => {
    expect(brief("title is the one sent", "", "The request is invalid")).toEqual({
      text: 'Expected "", got The request is invalid',
      whole: false,
    });
  });
  it("isn't offered for values that need room", () => {
    expect(brief("a", null, "x")).toBeNull();
    expect(brief("a", "x".repeat(50), "y".repeat(20))).toBeNull();
    expect(brief("a", "x\ny", "z")).toBeNull();
  });
});
