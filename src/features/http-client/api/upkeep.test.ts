import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerActions } from "@/platform/actions";
import { commands, type HttpArrival } from "@/platform/ipc";
import {
  provideAgentsService,
  registerEndpointProvider,
  type AgentCommandEvent,
  type AgentsService,
  type EndpointEntry,
} from "@/workbench/contributions";
import { useFlowTests } from "./saveTest";
import { useProposals } from "./proposals";
import { useRuns } from "./runs";
import { apiFile, endpoint, fakeBackend, openProject } from "./testProject";
import {
  canSend,
  checklist,
  checkTurn,
  finishedRequests,
  finishWithout,
  installUpkeep,
  GATE_TRIES,
  isDone,
  isNew,
  newEndpoints,
  settleSlips,
  useGates,
  type Covering,
} from "./upkeep";

/** Claude's commands and the requests that reach the API while one runs. */
describe("a command's own requests", () => {
  const real = { ...commands };
  let arrivals: HttpArrival[] = [];
  let run: (e: AgentCommandEvent) => void;
  let off = () => {};
  let ended: string[] = [];
  const interrupt = vi.fn(() => Promise.resolve());
  const told: string[] = [];
  let at = 5000;
  const arrive = (over: Partial<HttpArrival> = {}) =>
    void arrivals.push({
      trace: "",
      at: (at += 10),
      ms: 4,
      status: 201,
      method: "POST",
      path: "/api/todos",
      agent: "Python-urllib/3.13",
      ...over,
    });
  const command = (text: string, running: boolean) => run({ taskId: "t", id: "c", command: text, running });
  const slips = () => (useGates.getState().slips.t ?? []).map((s) => `${s.method} ${s.path}`);

  beforeEach(() => {
    vi.useFakeTimers();
    arrivals = [];
    told.length = 0;
    interrupt.mockClear();
    openProject({});
    useGates.setState({ byTask: {}, slips: {} });
    Object.assign(commands, {
      httpArrivals: (since: number | null) =>
        Promise.resolve({
          status: "ok",
          data: { now: at, requests: since === null ? [] : arrivals.filter((r) => r.at! > since) },
        }),
    });
    provideAgentsService({
      interrupt,
      sendToTask: (_id: string, text: string) => (told.push(text), Promise.resolve()),
      onAgentCommand: (listener: typeof run) => ((run = listener), () => {}),
      onTurnEnd: () => () => {},
    } as unknown as AgentsService);
    ended = [];
    const actions = registerActions([
      {
        id: "run.stopAgentCommand",
        title: "Stop",
        run: ({ arg }) => void ended.push((arg as { command: string }).command),
      },
    ]);
    const stop = installUpkeep();
    off = () => (stop(), actions());
  });
  afterEach(() => {
    off();
    provideAgentsService(undefined);
    Object.assign(commands, real);
    vi.useRealTimers();
  });

  it("stop a script at the first one, and ask for each to be sent from here", async () => {
    command("python3 check.py", true);
    await vi.advanceTimersByTimeAsync(500);
    expect(interrupt).not.toHaveBeenCalled();
    arrive();
    await vi.advanceTimersByTimeAsync(500);
    arrive({ path: "/api/todos/42", method: "GET" });
    await vi.advanceTimersByTimeAsync(500);
    command("python3 check.py", false);
    await vi.advanceTimersByTimeAsync(50);
    expect(interrupt).toHaveBeenCalledOnce();
    expect(ended).toEqual(["python3 check.py"]);
    expect(interrupt).toHaveBeenCalledWith("t", expect.stringContaining("it sent POST /api/todos"));
    expect(slips()).toEqual(["POST /api/todos", "GET /api/todos/42"]);
  });

  it("are found when the script was over before anyone looked, and the turn waits for them", async () => {
    command("make seed", true);
    arrive();
    command("make seed", false);
    const turn = checkTurn({ taskId: "t", edited: [] });
    await vi.advanceTimersByTimeAsync(50);
    await turn;
    expect(interrupt).not.toHaveBeenCalled();
    expect(told[0]).toContain("- POST /api/todos");
  });

  it("are found at the turn's end when the script goes on after its command returned", async () => {
    command("./load.sh", true);
    await vi.advanceTimersByTimeAsync(50);
    command("./load.sh", false);
    await vi.advanceTimersByTimeAsync(50);
    arrive({ agent: "k6/1.0" });
    await checkTurn({ taskId: "t", edited: [] });
    expect(slips()).toEqual(["POST /api/todos"]);
    // Told once: the next turn has nothing new.
    useGates.setState({ byTask: {}, slips: {} });
    await checkTurn({ taskId: "t", edited: [] });
    expect(slips()).toEqual([]);
  });

  it("aren't those of the IDE, a browser's page, an earlier command or a test suite", async () => {
    arrive({ at: at - 5000 });
    command("python3 check.py", true);
    arrive({ agent: "OpenIDEA-HttpClient/1.0" });
    arrive({ agent: "Mozilla/5.0 (Macintosh)" });
    await vi.advanceTimersByTimeAsync(500);
    command("python3 check.py", false);
    await vi.advanceTimersByTimeAsync(50);
    command("dotnet test", true);
    arrive();
    command("dotnet test", false);
    await vi.advanceTimersByTimeAsync(50);
    expect(slips()).toEqual([]);
  });
});

describe("which endpoints are new", () => {
  const old = '[HttpGet("/a")]\npublic Get() {}';
  it("knows an added mapping from one that only moved", () => {
    expect(isNew({ line: 0, methodName: "Get" }, old, old)).toBe(false);
    expect(isNew({ line: 1, methodName: "Get" }, `\n${old}`, old)).toBe(false);
    expect(isNew({ line: 2, methodName: "Add" }, `${old}\n[HttpPost("/a")]\npublic Add() {}`, old)).toBe(true);
  });
  it("sees a changed route and a new file", () => {
    expect(isNew({ line: 0, methodName: "Get" }, old.replace("/a", "/b"), old)).toBe(true);
    expect(isNew({ line: 0, methodName: "Get" }, old, null)).toBe(true);
  });
  it("sees the same attribute on another method", () => {
    const one = "[HttpGet]\npublic List() {}";
    expect(isNew({ line: 0, methodName: "Find" }, "[HttpGet]\npublic Find() {}", one)).toBe(true);
  });
});

describe("requests that went past the IDE", () => {
  const trace = "0af7651916cd43dd8448eb211c80319c";
  it.each([
    [
      "ASP.NET Core",
      `${trace} Request finished HTTP/1.1 POST http://localhost:5000/api/todos - 201 12 application/json 8.5 ms`,
      "POST",
      "/api/todos",
      201,
    ],
    ["Serilog", `[${trace}] HTTP GET /api/todos/42 responded 200 in 4.1 ms`, "GET", "/api/todos/42", 200],
  ])("are read from the log of %s", (_name, line, method, path, status) => {
    expect(finishedRequests([line, line, "something else"])).toMatchObject([{ method, path, status, traceId: trace }]);
  });
  it("only come from commands that can send some", () => {
    expect(
      ["python seed.py", "node load.mjs", "k6 run x.js", "cd a && ./seed.sh", "bash scripts/try.sh"].every(canSend),
    ).toBe(true);
    expect(["dotnet test", "dotnet build", "git status", "pytest -q", "npm test", "ls"].some(canSend)).toBe(false);
  });
  it("are settled by the same request sent from here", () => {
    const slip = {
      method: "GET",
      path: "/api/todos/42",
      status: 200,
      ms: 1,
      traceId: trace,
      at: null,
      sentAgain: false,
    };
    useGates.setState({ byTask: {}, slips: { t: [slip] } });
    settleSlips("t", "POST", "http://localhost:5000/api/todos/42");
    expect(useGates.getState().slips.t![0]!.sentAgain).toBe(false);
    settleSlips("t", "GET", "http://localhost:5000/api/users/42");
    expect(useGates.getState().slips.t![0]!.sentAgain).toBe(false);
    settleSlips("t", "GET", "http://localhost:5000/api/todos/43");
    expect(useGates.getState().slips.t![0]!.sentAgain).toBe(true);
  });
});

describe("an agent's checklist", () => {
  const item: Covering = {
    route: "POST /a",
    title: null,
    steps: 0,
    flow: false,
    flowPassed: false,
    test: null,
    testCompiles: false,
    testPassed: false,
    problem: null,
  };
  const flow = { ...item, title: "A", flow: true };
  const passed = { ...flow, flowPassed: true };
  const test = { ...passed, test: "ATests.cs" };
  it("names the next thing to do for each endpoint", () => {
    const told = (i: Covering) => checklist([i], "test");
    expect(told(item)).toContain("propose_flow");
    expect(told(flow)).toContain("run_flow");
    expect(told(passed)).toContain("save_flow_as_test");
    expect(told(test)).toContain("save_flow_as_test");
    expect(told({ ...test, testCompiles: true, problem: "Expected 201\nat x" })).toContain(
      "ATests.cs fails: fix it, or the code if that is wrong, and run it again with save_flow_as_test (Expected 201)",
    );
  });
  it("is done when the project's rule is met", () => {
    expect(isDone(passed, "flow")).toBe(true);
    expect(isDone(passed, "test")).toBe(false);
    expect(isDone({ ...test, testCompiles: true, testPassed: true }, "test")).toBe(true);
  });
});

describe("the end of an agent's turn", () => {
  const told: string[] = [];
  let back: ReturnType<typeof fakeBackend>;
  const real = { ...commands };
  // The turn's end reads the endpoints again.
  let endpoints: EndpointEntry[] = [];
  let off: () => void;
  const turn = { taskId: "t", edited: ["/p/src/Todos.cs"] };
  const gate = () => useGates.getState().byTask.t!;

  beforeEach(() => {
    told.length = 0;
    back = fakeBackend();
    back.files["/p/src/Todos.cs"] = `\n[List]\n\n[Create]\n\n[Get]\n\n[Delete]\n`;
    Object.assign(commands, {
      vcsFileAt: () =>
        Promise.resolve({ status: "ok", data: "\n[List]\n\n[Get]\n\n[Delete]\nlistTodo getTodo deleteTodo" }),
    });
    endpoints = [
      endpoint("GET", "/api/todos", { line: 1, methodName: "listTodo" }),
      endpoint("POST", "/api/todos", { line: 3, methodName: "createTodo" }),
    ];
    off = registerEndpointProvider({ id: "test", endpoints: () => Promise.resolve(endpoints) });
    openProject({}, endpoints);
    useGates.setState({ byTask: {}, slips: {} });
    useProposals.setState({ list: [], building: [] });
    useFlowTests.setState({ byFlow: {}, runs: {} });
    provideAgentsService({
      sendToTask: (_id: string, text: string) => (told.push(text), Promise.resolve()),
    } as unknown as AgentsService);
  });
  afterEach(() => {
    off();
    provideAgentsService(undefined);
    back.restore();
    Object.assign(commands, real);
  });

  it("finds a new endpoint by the file that declares it and by the generated one that maps it", async () => {
    back.files["/p/src/Archive.cs"] = `\n[ActionCommand(Archive)]\nrecord Archive;`;
    back.files["/p/src/Endpoints.cs"] = `\napp.MapPost("/archive", static async (`;
    openProject({}, [
      endpoint("POST", "/archive", {
        path: "/p/src/Archive.cs",
        line: 1,
        methodName: "Archive",
        mapped: { path: "/p/src/Endpoints.cs", line: 1 },
      }),
    ]);
    const found = async (...files: string[]) => (await newEndpoints(files)).map((e) => e.url);
    expect(await found("/p/src/Archive.cs")).toEqual(["/archive"]);
    expect(await found("/p/src/Endpoints.cs")).toEqual(["/archive"]);
    expect(await found("/p/src/Archive.cs", "/p/src/Endpoints.cs")).toEqual(["/archive"]);
    expect(await found("/p/src/Other.cs")).toEqual([]);
  });

  it("goes back to the agent while a new endpoint has no flow, three times at most", async () => {
    for (let n = 1; n <= GATE_TRIES; n++) {
      // oxlint-disable-next-line no-await-in-loop -- one try after the other
      await checkTurn(turn);
      expect(gate()).toMatchObject({ state: "open", tries: n });
    }
    expect(told).toHaveLength(GATE_TRIES);
    expect(told[0]).toContain("- POST /api/todos: no flow covers it");
    expect(told[0]).not.toContain("GET /api/todos:");
    await checkTurn(turn);
    expect(gate().state).toBe("stuck");
    expect(told).toHaveLength(GATE_TRIES);
    finishWithout("t");
    expect(gate().state).toBe("waived");
  });

  it("ends once a flow covers it and passed, when the project asks for a flow only", async () => {
    const flow = apiFile("http/flows/a.http", "# @flow A\n### Create\nPOST {{host}}/api/todos\n");
    openProject({ flows: [flow], setup: { upkeep: { agents: "flow" } } as never }, endpoints);
    useRuns.setState({
      flows: { [flow.path]: { passed: true, failedAt: null, steps: 1, totalMs: 1, at: 1 } },
    });
    await checkTurn(turn);
    expect(gate().state).toBe("done");
    expect(told).toEqual([]);
  });

  it("doesn't end on a flow that passed before it gained a step", async () => {
    const flow = apiFile(
      "http/flows/a.http",
      "# @flow A\n### Create\nPOST {{host}}/api/todos\n\n### List\nGET {{host}}/api/todos\n",
    );
    openProject({ flows: [flow], setup: { upkeep: { agents: "flow" } } as never }, endpoints);
    useRuns.setState({
      flows: { [flow.path]: { passed: true, failedAt: null, steps: 1, totalMs: 1, at: 1 } },
    });
    await checkTurn(turn);
    expect(gate().state).not.toBe("done");
    expect(told).toHaveLength(1);
  });

  it("says nothing when the agent touched no endpoint", async () => {
    await checkTurn({ taskId: "t", edited: ["/p/README.md"] });
    expect(useGates.getState().byTask).toEqual({});
    expect(told).toEqual([]);
  });

  it("asks for requests that slipped past to be sent again", async () => {
    useGates.setState({
      byTask: {},
      slips: {
        t: [{ method: "GET", path: "/api/todos", status: 200, ms: 1, traceId: "x", at: null, sentAgain: false }],
      },
    });
    await checkTurn({ taskId: "t", edited: [] });
    expect(told[0]).toContain("- GET /api/todos");
    expect(told[0]).toContain("send_request");
  });
});
