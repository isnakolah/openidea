import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseFlow } from "./flowFile";
import { useApi } from "./project";
import {
  acceptGrid,
  answerAsk,
  cellKey,
  changeStep,
  createsElsewhere,
  draftOf,
  everyoneFlow,
  existing,
  listed,
  profileFor,
  refreshDrafts,
  runAllFlows,
  runAsEveryone,
  sendAs,
  sendDraft,
  stepOf,
  takenValues,
  takenOf,
  takeValue,
  unexpected,
  useDrafts,
  useEveryone,
} from "./send";
import { apiFile, endpoint, fakeBackend, openProject, routeOf, TODOS } from "./testProject";

const [LIST, CREATE, GET, DELETE] = TODOS as [
  (typeof TODOS)[0],
  (typeof TODOS)[0],
  (typeof TODOS)[0],
  (typeof TODOS)[0],
];
let back: ReturnType<typeof fakeBackend>;

beforeEach(() => {
  localStorage.clear();
  back = fakeBackend((s, r) => {
    if (r.profile === "none") return { status: 401, state: "passed" };
    if (routeOf(s) === "ListTodos")
      return {
        body: [
          { id: "a1", title: "Write it" },
          { id: "b2", title: "Ship it" },
        ],
      };
    return { status: routeOf(s) === "CreateTodo" ? 201 : 200, body: { id: "a1" } };
  });
  openProject();
  useDrafts.setState({ byRoute: {}, confirming: {}, starting: {} });
});
afterEach(() => back.restore());

describe("a request of any endpoint", () => {
  it("is ready to send, with what it needs first", () => {
    const draft = draftOf(GET);
    expect(draft.asks).toEqual([]);
    const { steps } = parseFlow(draft.text);
    expect(stepOf(draft)).toMatchObject({ method: "GET", url: "{{host}}/api/todos/{{todoId}}" });
    expect(steps.find((s) => s.id === stepOf(draft).needs[0])).toMatchObject({ method: "POST" });
    expect(takenValues(draft)).toEqual([{ name: "todoId", noun: "todo", at: 2 }]);
  });
  it("is written to its group's file the first time it is sent, and not again", async () => {
    draftOf(LIST);
    await sendDraft("GET /api/todos");
    const [path] = Object.keys(back.files);
    expect(path).toMatch(/^\/p\/http\/\w+\.http$/);
    const text = back.files[path!];
    await sendDraft("GET /api/todos");
    expect(back.files[path!]).toBe(text);
    expect(back.sent).toHaveLength(2);
  });
  it("keeps an edit and drops an untouched draft when its file changes", () => {
    const file = apiFile("http/todos.http", "### List\nGET {{host}}/api/todos\n");
    openProject({ files: [file] });
    draftOf(LIST);
    const before = { files: [file] };
    useApi.setState({ files: [apiFile("http/todos.http", "### List all\nGET {{host}}/api/todos\n")] });
    refreshDrafts(before);
    expect(useDrafts.getState().byRoute).toEqual({});
    draftOf(LIST);
    changeStep("GET /api/todos", (s) => ({ ...s, title: "Mine" }));
    refreshDrafts({ files: useApi.getState().files });
    expect(stepOf(draftOf(LIST)).title).toBe("Mine");
  });
  it("asks for a value nothing in the project gives, and keeps the answer", async () => {
    const odd = endpoint("GET", "/api/reports/{reportKey}");
    openProject({}, [odd]);
    const draft = draftOf(odd);
    expect(draft.asks.map((a) => a.name)).toEqual(["reportKey"]);
    expect(await sendDraft(draft.route)).toBeNull();
    answerAsk(draft.route, "reportKey", "monthly");
    expect(draftOf(odd).asks).toEqual([]);
    expect(draftOf(odd).text).toContain("@reportKey = monthly");
    expect(await sendDraft(draft.route)).toMatchObject({ passed: true });
  });
});

describe("an existing value instead of a new one", () => {
  it("comes from the endpoint that lists them", async () => {
    draftOf(GET);
    expect(await existing("GET /api/todos/{id}", "todoId")).toEqual([
      { value: "a1", label: "Write it" },
      { value: "b2", label: "Ship it" },
    ]);
  });
  it("is sent without making one first", () => {
    draftOf(GET);
    takeValue("GET /api/todos/{id}", "todoId", "b 2");
    expect(stepOf(draftOf(GET))).toMatchObject({ url: "{{host}}/api/todos/b%202", needs: [] });
  });
  it("is read from any shape of list", () => {
    expect(listed('{"items":[{"orderId":7,"email":"a@b.c"}],"next":null}')).toEqual([{ value: "7", label: "a@b.c" }]);
    expect(listed('{"core":[{"name":"Todos","featureId":"f1","featureGroupId":"g"}],"beta":[]}', "featureId")).toEqual([
      { value: "f1", label: "Todos" },
    ]);
    expect(listed('["x",2]')).toEqual([
      { value: "x", label: "x" },
      { value: "2", label: "2" },
    ]);
    expect(listed("<html>")).toEqual([]);
  });
});

describe("an API other people use", () => {
  it("gets nothing written before someone says yes", async () => {
    openProject({ address: "https://staging.example.com" });
    draftOf(CREATE);
    expect(await sendDraft("POST /api/todos")).toBeNull();
    expect(useDrafts.getState().confirming).toEqual({ "POST /api/todos": "https://staging.example.com" });
    expect(back.sent).toEqual([]);
    await sendDraft("POST /api/todos", { confirmed: true });
    expect(back.sent).toHaveLength(1);
    expect(useDrafts.getState().confirming).toEqual({});
  });
  it("asks again when the request that creates the data is already in its file", async () => {
    draftOf(GET);
    await sendDraft("GET /api/todos/{id}");
    const [path] = Object.keys(back.files);
    const file = apiFile(path!.replace("/p/", ""), back.files[path!]!);
    openProject({ address: "https://staging.example.com", files: [file] });
    useDrafts.setState({ byRoute: {} });
    const draft = draftOf(GET);
    expect(takenOf(draft)).toEqual([{ name: "todoId", from: "POST /api/todos", listed: false }]);
    back.sent.length = 0;
    expect(await sendDraft(draft.route)).toBeNull();
    expect(back.sent).toEqual([]);
  });
  it("is read freely", () => {
    expect(createsElsewhere(draftOf(LIST), "https://staging.example.com")).toBe(false);
    expect(createsElsewhere(draftOf(DELETE), "http://localhost:5000")).toBe(false);
  });
});

it("never deletes the first one of a list by itself", async () => {
  const list = `### List\n# @name listTodos\nGET {{host}}/api/todos\n\n> {%\nclient.global.set("todoId", response.body[0].id);\n%}`;
  const text = `${list}\n\n### Delete\n# @needs listTodos\nDELETE {{host}}/api/todos/{{todoId}}\n`;
  openProject({ files: [apiFile("http/todos.http", text)] });
  const draft = draftOf(DELETE);
  expect(await sendDraft(draft.route)).toBeNull();
  expect(Object.keys(useDrafts.getState().confirming)).toEqual([draft.route]);
  expect(back.sent).toEqual([]);
  // Chosen by someone, it is theirs to delete.
  takeValue(draft.route, "todoId", "b2");
  expect(await sendDraft(draft.route)).not.toBeNull();
});

it("remembers who a request is sent as", async () => {
  sendAs("GET /api/todos", "Admin");
  draftOf(LIST);
  await sendDraft("GET /api/todos");
  expect(back.sent[0]!.request.profile).toBe("Admin");
  sendAs("GET /api/todos", null);
  expect(profileFor("GET /api/todos")).toBeNull();
});

it("runs every flow in order and stops when the API is gone", async () => {
  const flows = ["a", "b"].map((n) => apiFile(`http/flows/${n}.http`, `# @flow ${n}\n### x\nGET {{host}}/api/todos\n`));
  openProject({ flows });
  await runAllFlows();
  expect(back.sent.map((s) => s.request.path)).toEqual(flows.map((f) => f.path));
  back.restore();
  back = fakeBackend(() => ({ state: "failed", status: null, error: "Connection refused" }));
  await runAllFlows();
  expect(back.sent).toHaveLength(1);
});

describe("run as everyone", () => {
  it("fills a grid, notices a changed answer, and becomes a flow", async () => {
    openProject({ setup: { profiles: { Member: {} } } as never });
    await runAsEveryone("Todos as everyone", [LIST]);
    const grid = useEveryone.getState().grids["Todos as everyone"]!;
    expect(grid).toMatchObject({ running: false, profiles: ["Member", "none"] });
    expect(grid.cells[cellKey("GET /api/todos", "Member")]).toMatchObject({ status: 200 });
    expect(grid.cells[cellKey("GET /api/todos", "none")]).toMatchObject({ status: 401 });
    expect(unexpected(grid, { "GET /api/todos": { Member: 200, none: 200 } })).toEqual([
      { route: "GET /api/todos", profile: "none", was: 200, now: 401 },
    ]);
    expect(unexpected(grid, undefined)).toEqual([]);
    await acceptGrid(grid);
    expect(JSON.parse(back.files["/p/http/api.json"]!)).toMatchObject({
      everyone: { "GET /api/todos": { Member: 200, none: 401 } },
    });
    const flow = parseFlow(everyoneFlow(grid));
    expect(flow.steps.map((s) => [s.as, s.checks])).toEqual([
      ["Member", [{ subject: "status", op: "is", value: "200" }]],
      ["none", [{ subject: "status", op: "is", value: "401" }]],
    ]);
  });
  it("gives each profile's request its own data in the flow", () => {
    openProject();
    const route = "DELETE /api/todos/{id}";
    const cells = { [cellKey(route, "Member")]: { status: 204 }, [cellKey(route, "none")]: { status: 401 } };
    const grid = {
      title: "T as everyone",
      routes: [route],
      profiles: ["Member", "none"],
      cells,
      running: false,
      totalMs: 1,
    };
    const text = everyoneFlow(grid as never);
    const { steps } = parseFlow(text);
    expect(steps.map((s) => s.method)).toEqual(["POST", "DELETE", "POST", "DELETE"]);
    expect(new Set(steps.map((s) => s.id)).size).toBe(4);
    expect([steps[1]!.needs, steps[3]!.needs]).toEqual([[steps[0]!.id], [steps[2]!.id]]);
    expect(text).not.toContain("import ");
  });
});
