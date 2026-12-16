import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAction } from "@/platform/actions";
import { commands } from "@/platform/ipc";
import { useDebugRunSessions, useWebRunConfigs } from "@/workbench/contributions";
import { debugAndSend, debugFlowStep, filtersAt, firstStatement, useDebugging } from "./debug";
import { useRuns } from "./runs";
import { draftOf, NotStarted, startApi, useDrafts } from "./send";
import { restart } from "./setupParts";
import { apiFile, fakeBackend, openProject, TODOS } from "./testProject";

const mocks = vi.hoisted(() => ({ confirm: vi.fn() }));
vi.mock("@/workbench/messages", async (original) => ({
  ...(await original<typeof import("@/workbench/messages")>()),
  confirm: mocks.confirm,
}));

it("stops at a method's first statement, past its parameters and comments", () => {
  const code = [
    "public async Task<Outcome> HandleAsync(",
    "    Command request, CancellationToken token)",
    "{",
    "    // Idempotent.",
    "    var todo = await db.Todos.FirstAsync();",
    "}",
  ].join("\n");
  expect(firstStatement(code, 0)).toBe(4);
});

it("stops on the expression of an expression body", () => {
  expect(firstStatement('group.MapGet("/", (Db db) => db.Todos.ToListAsync());', 0)).toBe(0);
  expect(firstStatement("Task<int> Count() =>\n    db.Todos.CountAsync();", 0)).toBe(1);
});

it("stops in a Python handler after its docstring", () => {
  expect(firstStatement('async def create(order: Order):\n    """Creates it."""\n    return save(order)', 0)).toBe(2);
});

it("stays on the line when there is no body to find", () => {
  expect(firstStatement("app.MapGet(Routes.List, Handler);", 0)).toBe(0);
});

describe("what a request passes before its handler", () => {
  const names = (text: string, line: number) => filtersAt(text, line).map((f) => f.name);
  it("is the chain of a minimal API's route, and no other route's", () => {
    const code = [
      "group.MapPost(Routes.Create, CreateAsync)",
      "    .RequireAuthorization()",
      "    .AddEndpointFilter<ValidationFilter<CreateCommand>>()",
      "    .WithName(nameof(Create));",
      "group.MapGet(Routes.List, ListAsync)",
      "    .AddEndpointFilter<OtherFilter>();",
    ].join("\n");
    expect(filtersAt(code, 0)).toEqual([
      { name: "RequireAuthorization", line: 1 },
      { name: "ValidationFilter", line: 2 },
    ]);
    expect(names(code, 4)).toEqual(["OtherFilter"]);
  });
  it("is a method's attributes", () => {
    const code = `[Authorize]\n[HttpGet("{id}")]\n[ServiceFilter(typeof(My.AuditFilter))]\npublic async Task Get()\n{\n    Depends(x)\n}`;
    expect(names(code, 1)).toEqual(["Authorize", "AuditFilter"]);
    expect(names('@PreAuthorize("x")\n@GetMapping\npublic Todo get() {', 1)).toEqual(["PreAuthorize"]);
  });
  it("is a FastAPI handler's dependencies", () => {
    const code = `@router.post("/orders")\nasync def create(\n    order: Order,\n    user: User = Depends(current_user),\n):\n    return save(order)`;
    expect(names(code, 0)).toEqual(["current_user"]);
  });
});

describe("the API under the debugger", () => {
  let back: ReturnType<typeof fakeBackend>;
  const off: (() => void)[] = [];
  const log: string[] = [];
  /** What the run feature does with a start: nothing after Cancel. */
  let starts = true;
  const web = (running: boolean) =>
    useWebRunConfigs.setState({
      configs: [{ id: "api", name: "Api", url: "http://localhost:5000", running, kind: "dotnet" } as never],
    });
  const debugging = () =>
    useDebugRunSessions.setState({
      sessions: [{ id: 1, configId: "api", name: "Api", startedAt: 0, status: "running", paused: false } as never],
    });

  beforeEach(() => {
    back = fakeBackend(() => {
      log.push("sent");
      return {};
    });
    back.files["/p/Todos.cs"] = "\n".repeat(60) + "}";
    log.length = 0;
    starts = true;
    openProject();
    web(false);
    useDebugRunSessions.setState({ sessions: [] });
    useDrafts.setState({ byRoute: {}, confirming: {}, starting: {} });
    off.push(
      registerAction({
        id: "run.startInBackground",
        title: "x",
        run: ({ arg }) => {
          const { debug } = arg as { debug?: boolean };
          log.push(debug ? "debug" : "run");
          if (starts) (debug ? debugging : () => web(true))();
        },
      }),
      registerAction({
        id: "debug.stopOnce",
        title: "x",
        run: ({ arg }) => {
          log.push("stop");
          (arg as { onPlaced: (undo: () => void) => void }).onPlaced(() => log.push("restored"));
        },
      }),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    back.restore();
    for (const o of off.splice(0)) o();
    useDebugRunSessions.setState({ sessions: [] });
    useWebRunConfigs.setState({ configs: [] });
  });

  it("is started once: a debugged API is a running one", async () => {
    await startApi(true);
    await startApi(true);
    await startApi();
    expect(log).toEqual(["debug"]);
  });
  it("replaces a plain run when the debugger is needed", async () => {
    web(true);
    await startApi();
    expect(log).toEqual([]);
    await startApi(true);
    expect(log).toEqual(["debug"]);
  });
  describe("with its port taken by a process from outside the IDE", () => {
    const holder = (more: object = {}) => {
      const stopped: number[] = [];
      commands.httpPortHolder = () =>
        Promise.resolve({ status: "ok", data: { pid: 42, name: "node", forwarder: false, ...more } });
      commands.httpPortRelease = (_, pid) => {
        stopped.push(pid);
        log.push("freed");
        return Promise.resolve({ status: "ok", data: null });
      };
      mocks.confirm.mockReset();
      return stopped;
    };
    it("names it, and starts once it was allowed to stop it", async () => {
      const stopped = holder();
      mocks.confirm.mockResolvedValue(true);
      await restart();
      expect(mocks.confirm.mock.calls[0]![0].message).toContain("“node” (process 42) serves localhost:5000");
      expect(stopped).toEqual([42]);
      expect(log).toEqual(["freed", "run"]);
    });
    it("stops nothing when the answer is no", async () => {
      const stopped = holder();
      mocks.confirm.mockResolvedValue(false);
      await expect(restart()).rejects.toBeInstanceOf(NotStarted);
      expect([stopped, log]).toEqual([[], []]);
    });
    it("never offers to stop a container engine or a tunnel", async () => {
      const stopped = holder({ name: "com.docker.backend", forwarder: true });
      await expect(restart()).rejects.toThrow("Stop the container or tunnel first");
      expect(mocks.confirm).not.toHaveBeenCalled();
      expect([stopped, log]).toEqual([[], []]);
    });
    it("asks nothing when the IDE itself runs it", async () => {
      holder();
      web(true);
      await restart();
      expect(mocks.confirm).not.toHaveBeenCalled();
      expect(log).toEqual(["run"]);
    });
  });
  it("gives up when the start was cancelled, and says nothing happened", async () => {
    vi.useFakeTimers();
    starts = false;
    const end = expect(startApi(true)).rejects.toBeInstanceOf(NotStarted);
    await vi.advanceTimersByTimeAsync(4_000);
    await end;
    expect(log).toEqual(["debug"]);
  });
  it("stops in the handler for one request, then puts the line back", async () => {
    const { route } = draftOf(TODOS[0]!);
    await debugAndSend(route);
    expect(log).toEqual(["debug", "stop", "sent", "restored"]);
  });
  it("runs the whole flow for one of its steps, and forgets it afterwards", async () => {
    const file = apiFile(
      "http/flows/a.http",
      "# @flow A\n\n### One\nGET {{host}}/api/todos\n\n### Two\nGET {{host}}/api/todos\n",
    );
    openProject({ flows: [file] });
    back.files[file.path] = file.text;
    const seen: unknown[] = [];
    off.push(useDebugging.subscribe((s) => seen.push(s.now?.step ?? null)));
    await debugFlowStep(file.path, 1);
    // The stop waits for its step: the one before uses the same handler.
    expect(log).toEqual(["debug", "sent", "stop", "sent", "restored"]);
    expect(seen).toEqual([1, null]);
    expect(useRuns.getState().runs[0]?.results).toHaveLength(2);
  });
});
