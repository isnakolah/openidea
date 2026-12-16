/** The smaller views around a request: its queries, what is missing, the debugger, and the menus. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerAction } from "@/platform/actions";
import type { SqlQuery } from "@/platform/serverLog";
import {
  provideAgentsService,
  provideEditorService,
  useDebugRunSessions,
  useWebRunConfigs,
  type AgentsService,
} from "@/workbench/contributions";
import type { MenuItem } from "@/ui";
import { requestLog, useDebugging } from "../debug";
import { useFlowStep } from "../open";
import { uncoveredErrors } from "../openapi";
import { useApi } from "../project";
import { useRowChanges } from "../rows";
import { newRun, useRuns } from "../runs";
import { apiFile, endpoint, exchange, fakeBackend, openProject, result, TODOS, TODOS_DOC } from "../testProject";
import { useTraces } from "../trace";
import { DebugNotice } from "./DebugNotice";
import { DebugPanel } from "./DebugPanel";
import { endpointMenu, groupMenu } from "./endpointMenu";
import { FirstSendNotice, SeenNote, TraceNotice } from "./Notices";
import { matching, PickEndpoint } from "./PickEndpoint";
import { foldColumns, SqlList } from "./SqlList";

const ID = "b".repeat(32);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const FLOW = apiFile(
  "http/flows/keep.http",
  `# @flow Keep a todo
### Create a todo
# @name create
POST {{host}}/api/todos

> {%
client.global.set("todoId", response.body.id);
%}

### Read it back
GET {{host}}/api/todos/{{todoId}}
`,
);

let back: ReturnType<typeof fakeBackend>;
let offs: (() => void)[] = [];
const told: string[] = [];
const opened: unknown[] = [];

beforeEach(() => {
  localStorage.clear();
  told.length = opened.length = 0;
  back = fakeBackend();
  openProject({ flows: [FLOW] });
  useTraces.setState({ byId: {} });
  useRowChanges.setState({ byTrace: {} });
  useWebRunConfigs.setState({ configs: [] });
  useDebugRunSessions.setState({ sessions: [] });
  provideAgentsService({} as AgentsService);
  provideEditorService({
    openInput: (i: unknown) => (opened.push(i), Promise.resolve()),
    openFile: (path: string, at: unknown) => (opened.push({ path, at }), Promise.resolve()),
  } as never);
  offs = [
    registerAction({
      id: "agents.enqueue",
      title: "x",
      run: (c) => void told.push((c.arg as { text: string }).text),
    }),
  ];
});
afterEach(() => {
  cleanup();
  offs.forEach((f) => f());
  useDebugging.setState({ now: null });
  provideAgentsService(undefined);
  provideEditorService(undefined);
  back.restore();
});

describe("a request's queries", () => {
  const query = (sql: string, more: Partial<SqlQuery> = {}): SqlQuery => ({
    ms: 2,
    sql,
    values: null,
    verb: sql.split(" ")[0]!,
    tables: ["Role"],
    at: null,
    ...more,
  });
  const show = (queries: SqlQuery[]) => render(<SqlList queries={queries} entry={TODOS[0]!} place="p" />);

  it("is one line until it is opened, and keeps its values hidden until you ask", () => {
    show([query('SELECT "Id" FROM "Role" WHERE "Id" = @id', { values: "@id='42'" })]);
    const line = document.querySelector("[aria-expanded]")!;
    expect(line.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(line);
    expect(document.body.textContent).toContain("@id");
    expect(document.body.textContent).not.toContain("42");
    fireEvent.click(button("Show Values"));
    expect(document.body.textContent).toContain("42");
    fireEvent.click(button("Hide Values"));
    expect(document.body.textContent).not.toContain("42");
  });
  it("says when the log has no values", () => {
    show([query('SELECT "Id" FROM "Role" WHERE "Id" = @id')]);
    fireEvent.click(document.querySelector("[aria-expanded]")!);
    expect(document.body.textContent).toContain("not in the server's log");
    expect(screen.queryByRole("button", { name: "Show Values" })).toBeNull();
  });
  it("points at a query that runs once per row, and has Claude fix it", async () => {
    show(Array.from({ length: 12 }, () => query('SELECT "Id" FROM "Role" WHERE "Id" = @id')));
    expect(screen.getByText("One query could load every Role.")).toBeTruthy();
    expect(screen.getByText("12 times")).toBeTruthy();
    fireEvent.click(button("Ask Claude to Fix"));
    const fix = await screen.findByText("Fix the Code");
    fireEvent.click(fix);
    await waitFor(() => expect(told[0]).toContain("runs 12 times in one request"));
  });
  it("folds a long list of columns, never one inside a function", () => {
    const sql = "SELECT a, COALESCE(b, c), d, e, f\nFROM t";
    expect(foldColumns(sql)).toMatchObject({ more: 4, tail: "\nFROM t" });
    expect(foldColumns("SELECT a, COALESCE(b, c, d, e) FROM t")).toBeNull();
    expect(foldColumns("UPDATE t SET a = 1")).toBeNull();
  });
});

describe("what is missing around a request", () => {
  const answered = () => result({ traceId: ID });
  const noTrace = () => {
    useRuns.setState({ runs: [{ ...newRun({ id: "r", steps: [] } as never), results: [answered()] }] });
    useTraces.setState({ byId: { [ID]: { lines: null, queries: [], changes: [] } as never } });
  };
  const config = (running: boolean, kind = "dotnet") =>
    useWebRunConfigs.setState({
      configs: [{ id: "api", name: "Api", url: "http://localhost:5000", running, kind }] as never,
    });

  it("offers to restart an API that was started elsewhere", () => {
    noTrace();
    config(false);
    render(<TraceNotice result={answered()} />);
    expect(screen.getByText("SQL needs the API to be started from here.")).toBeTruthy();
    expect(button("Restart from Here")).toBeTruthy();
    fireEvent.click(button("Show How to Add It"));
    expect(opened).toMatchObject([{ kind: "api-setup" }]);
  });
  it("is said once: Not Now stays closed", () => {
    noTrace();
    config(false);
    render(<TraceNotice result={answered()} />);
    fireEvent.click(button("Not Now"));
    expect(screen.queryByText(/SQL needs/)).toBeNull();
    cleanup();
    render(<TraceNotice result={answered()} />);
    expect(screen.queryByText(/SQL needs/)).toBeNull();
  });
  it("is quiet when the SQL is seen, and when the project turned it off", () => {
    useTraces.setState({ byId: { [ID]: { lines: [], queries: [], changes: [] } as never } });
    render(<TraceNotice result={answered()} />);
    expect(document.body.textContent).toBe("");
    cleanup();
    noTrace();
    useApi.setState({ setup: { trace: false } as never });
    render(<TraceNotice result={answered()} />);
    expect(document.body.textContent).toBe("");
  });
  it("explains a first send without values before it", () => {
    const changes = [{ table: { source: "d", schema: null, table: "Todo" }, kind: "added", key: "1", columns: [] }];
    useRowChanges.setState({ byTrace: { [ID]: { compared: false, changes } as never } });
    render(<FirstSendNotice traceId={ID} />);
    fireEvent.click(button("Got It"));
    expect(document.body.textContent).toBe("");
    cleanup();
    localStorage.clear();
    useRowChanges.setState({ byTrace: { [ID]: { compared: true, changes } as never } });
    render(<FirstSendNotice traceId={ID} />);
    expect(document.body.textContent).toBe("");
  });
  it("says the fields come from earlier requests when nothing describes them", () => {
    useApi.setState({ openapi: null });
    let json = 0;
    const show = () => render(<SeenNote entry={TODOS[1]!} asJson={false} onJson={() => json++} />);
    show();
    expect(screen.getByText(/the form fills in as you use it/)).toBeTruthy();
    cleanup();
    const step = { method: "POST", url: "http://localhost:5000/api/todos", request: 0, neededBy: null };
    const sent = (id: string) => ({
      ...newRun({ id, steps: [step], only: 0 } as never),
      results: [result({ exchange: "x" })],
    });
    useRuns.setState({
      runs: [sent("1"), sent("2"), sent("3"), sent("4")],
      exchanges: { x: exchange(201, {}, { body: '{"title":"a"}' }) },
    });
    show();
    expect(screen.getByText("Fields come from your last 3 requests. Nothing is marked required.")).toBeTruthy();
    fireEvent.click(button("Edit as JSON"));
    expect(json).toBe(1);
    cleanup();
    useApi.setState({ openapi: TODOS_DOC });
    show();
    expect(document.body.textContent).toBe("");
  });
});

describe("while a step is debugged", () => {
  let resumed = 0;
  const begin = (paused: boolean) => {
    resumed = 0;
    useWebRunConfigs.setState({
      configs: [{ id: "api", name: "Api", url: "http://localhost:5000", running: true }] as never,
    });
    useDebugRunSessions.setState({
      sessions: [{ id: 1, configId: "api", name: "Api", status: "paused", paused, resume: () => resumed++ } as never],
    });
    const steps = FLOW.flow.steps.map((s, request) => ({
      method: s.method,
      url: s.url,
      request,
      neededBy: null,
      file: FLOW.path,
    }));
    const run = newRun({ id: "r", file: FLOW.path, only: null, steps } as never);
    useRuns.setState({ runs: [{ ...run, results: [result({ totalMs: 30 }), null], current: 1, traces: ["x", ID] }] });
    useDebugging.setState({
      now: {
        path: FLOW.path,
        title: "Keep a todo",
        step: 1,
        through: [
          { path: "/p/src/Auth.cs", line: 3, role: "filter", label: "RequireUser", filter: true },
          { path: "/p/src/Todos.cs", line: 5, role: "handler", label: "GetTodo" },
        ],
      },
    });
  };

  it("shows the held step, what ran before it and what the request went through", () => {
    begin(true);
    render(<DebugPanel />);
    const steps = screen.getAllByRole("listitem");
    expect(steps[0]!.textContent).toContain("30 ms");
    expect(steps[1]!.getAttribute("aria-current")).toBe("step");
    expect(steps[1]!.textContent).toContain("paused");
    expect(screen.getByText("RequireUser").parentElement!.textContent).toContain("passed");
    fireEvent.click(screen.getByText("GetTodo"));
    expect(opened).toMatchObject([{ path: "/p/src/Todos.cs", at: { selection: { line: 5 } } }]);
    fireEvent.click(button("Resume"));
    expect(resumed).toBe(1);
    fireEvent.click(button("Stop"));
    // A stopped run lets the held API go on.
    expect(resumed).toBe(2);
  });
  it("is gone when nothing is debugged", () => {
    render(<DebugPanel />);
    expect(document.body.textContent).toBe("");
  });
  it("names the step in the Debug window, with this request's own log", () => {
    begin(true);
    useTraces.setState({
      byId: { [ID]: { lines: ["12:00:00.100 info: Reading todo"], queries: [], changes: [] } as never },
    });
    render(
      <DebugNotice
        configId="api"
        paused
        at={{ path: "/p/src/Todos.cs", line: 6 }}
        showConsole={() => opened.push("log")}
      />,
    );
    expect(screen.getByText("Paused by step 2 of “Keep a todo”")).toBeTruthy();
    expect(screen.getByText("Paused at Todos.cs:7")).toBeTruthy();
    fireEvent.click(button("Show All Requests"));
    fireEvent.click(screen.getByText("Paused by step 2 of “Keep a todo”"));
    expect(opened).toMatchObject(["log", { kind: "api-flow" }]);
    expect(useFlowStep.getState().byPath[FLOW.path]).toBe(1);
    cleanup();
    render(<DebugNotice configId="other" paused={false} at={null} showConsole={() => {}} />);
    expect(document.body.textContent).toBe("");
  });
  it("puts log lines and queries in the order they happened", () => {
    const at = Date.UTC(1970, 0, 1, 12, 0, 0, 200);
    const queries: SqlQuery[] = [
      { ms: 3, sql: 'SELECT "Id" FROM "Todo"', values: null, verb: "SELECT", tables: ["Todo"], at: at % 86_400_000 },
    ];
    const log = requestLog({
      lines: ["12:00:00.100 info: Reading todo", "12:00:00.300 info: Read todo"],
      queries,
    } as never);
    expect(log.map((l) => l.sql)).toEqual([false, true, false]);
    expect(requestLog(null)).toEqual([]);
  });
});

describe("the commands of endpoints", () => {
  const labels = (items: readonly MenuItem[]) => items.flatMap((i) => ("label" in i ? [i.label] : []));
  it("offers one endpoint its flow, its handler and a way out of the rule", () => {
    const items = endpointMenu([TODOS[3]!]);
    expect(labels(items)).toEqual([
      "Create Flow",
      "Add to “Keep a todo”",
      "Add to Flow",
      "Ask Claude to Cover It",
      "Send",
      "Debug and Send",
      "Open in Editor Tab",
      "Open Handler",
      "Doesn't Need a Flow",
    ]);
    const handler = items.find((i) => "id" in i && i.id === "handler") as { run: () => void };
    handler.run();
    expect(opened).toMatchObject([{ path: "/p/src/Todos.cs", at: { selection: { line: 7 } } }]);
  });
  it("offers several a flow of them, and everyone once there are profiles", () => {
    expect(labels(endpointMenu(TODOS))).toEqual(["Create Flow from 4 Endpoints", "Add to Flow"]);
    useApi.setState({ profiles: [{ name: "Member", signedIn: false }] as never });
    expect(labels(endpointMenu(TODOS))).toContain("Run as Everyone");
    expect(labels(groupMenu("Todos", TODOS))).toEqual(["Run as Everyone", "Create Flow", "Ask Claude to Cover It"]);
    provideAgentsService(undefined);
    expect(labels(groupMenu("Todos", TODOS))).toEqual(["Run as Everyone", "Create Flow"]);
  });
});

describe("picking an endpoint", () => {
  it("finds it by any words of its method and path", () => {
    expect(matching(TODOS, "todo post").map((e) => e.method)).toEqual(["POST"]);
    expect(matching(TODOS, "")).toHaveLength(4);
    expect(matching([endpoint("GET", "/a")], "b")).toEqual([]);
  });
  it("works from the keyboard", () => {
    const picked: string[] = [];
    render(<PickEndpoint label="Add Step" onPick={(e) => picked.push(`${e.method} ${e.url}`)} />);
    fireEvent.click(button("Add Step"));
    const field = screen.getByLabelText("Search endpoints");
    const list = screen.getByRole("listbox");
    expect(within(list).getAllByRole("option")).toHaveLength(4);
    fireEvent.keyDown(field, { key: "ArrowUp" });
    expect(within(list).getAllByRole("option")[3]!.getAttribute("aria-selected")).toBe("true");
    act(() => void fireEvent.change(field, { target: { value: "post" } }));
    fireEvent.keyDown(field, { key: "Enter" });
    expect(picked).toEqual(["POST /api/todos"]);
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});

it("lists the documented errors no step expects", () => {
  const expects = (value: string) => [{ checks: [{ subject: "status", op: "is" as const, value }] }];
  expect(uncoveredErrors(TODOS_DOC, "GET", "/api/todos/{id}", []).map((e) => e.status)).toEqual([404]);
  expect(uncoveredErrors(TODOS_DOC, "GET", "/api/todos/{id}", expects("404"))).toEqual([]);
  expect(uncoveredErrors(TODOS_DOC, "POST", "/api/todos", expects("201")).map((e) => e.status)).toEqual([400]);
  expect(uncoveredErrors(TODOS_DOC, "GET", "/unknown", [])).toEqual([]);
});
