import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HttpStepResult } from "@/bindings";
import { registerAction } from "@/platform/actions";
import { emitLocalIdeEvent } from "@/platform/ipc";
import { provideRunOutput, useWebRunConfigs } from "@/workbench/contributions";
import { diffLines } from "./diff";
import { parseFlow } from "./flowFile";
import { countDiff, describeDiff, diffFields, installReload, sendWaiting, toggleReload, useReload } from "./reload";
import { useRuns } from "./runs";
import { draftOf, sendDraft, useDrafts } from "./send";
import { fakeBackend, openProject, TODOS } from "./testProject";

describe("what differs between two answers", () => {
  it("lists fields by path", () => {
    const diff = diffFields(
      { id: 1, title: "a", owner: { name: "x" }, tags: [{ n: 1 }] },
      { id: 1, title: "b", owner: {}, tags: [{ n: 2 }], completedBy: "y" },
    );
    expect(diff).toEqual({ added: ["completedBy"], removed: ["owner.name"], changed: ["title", "tags[0].n"] });
    expect(describeDiff(diff)).toBe("completedBy added; owner.name removed; title, tags[0].n changed");
  });
  it("says so when nothing does", () => {
    expect(describeDiff(diffFields([1], [1]))).toBe("no difference");
  });
});

describe("two answers line by line", () => {
  const marks = (a: string, b: string) =>
    diffLines(a, b).map((l) => `${{ same: " ", added: "+", removed: "-" }[l.kind]}${l.text}`);
  it("marks only the field that is new, not the comma before it", () => {
    expect(marks('{\n  "a": 1\n}', '{\n  "a": 1,\n  "b": 2\n}')).toEqual([" {", '   "a": 1,', '+  "b": 2', " }"]);
  });
  it("finds changes apart from each other", () => {
    expect(marks("a\nb\nc\nd\ne", "a\nB\nc\ne\nf")).toEqual([" a", "-b", "+B", " c", "-d", " e", "+f"]);
  });
  it("starts from nothing and ends in nothing", () => {
    expect(marks("", "a")).toEqual(["-", "+a"]);
    expect(marks("a\nb", "a\nb")).toEqual([" a", " b"]);
  });
});

describe("sending again after a save", () => {
  const [list, create, get] = [TODOS[0]!, TODOS[1]!, TODOS[2]!];
  const LIST = "GET /api/todos";
  let back: ReturnType<typeof fakeBackend>;
  let body: unknown;
  let builds: boolean;
  let uses: HttpStepResult["uses"];
  let off: (() => void)[];
  let launches: unknown[];
  /** What the API's console shows. */
  let output: string[];
  const save = (path: string) => emitLocalIdeEvent({ type: "fsChanged", created: [], modified: [path], removed: [] });
  const log = (route = LIST) => useReload.getState().log[route];
  let reloads: string | undefined;
  const running = (on: boolean) =>
    useWebRunConfigs.setState({
      configs: [{ id: "api", name: "Api", url: "http://localhost:5000", running: on, reloads }],
    } as never);

  beforeEach(() => {
    vi.useFakeTimers();
    body = { id: 1 };
    output = [];
    launches = [];
    reloads = "dotnet watch";
    uses = [];
    builds = true;
    back = fakeBackend(() => ({ body, uses }));
    openProject({ address: "http://localhost:5000" });
    useRuns.setState({ runs: [], exchanges: {} });
    useDrafts.setState({ byRoute: {}, confirming: {}, starting: {} });
    useReload.setState({ on: {}, log: {}, waiting: {}, taking: null });
    running(true);
    provideRunOutput({
      subscribe: () => () => {},
      sessionLinesMatching: (is: (l: string) => boolean) => [
        { configId: "api", name: "Api", cwd: null, args: [], running: true, lines: output.filter(is) },
      ],
    } as never);
    off = [
      installReload(),
      () => provideRunOutput(undefined),
      registerAction({
        id: "run.startInBackground",
        title: "x",
        run: ({ arg }) => {
          launches.push(arg);
          running(builds);
          if (!builds) return;
          output = ["dotnet watch Hot reload enabled", "Now listening on: http://localhost:5000"];
        },
      }),
    ];
  });
  afterEach(() => {
    off.forEach((f) => f());
    running(false);
    back.restore();
    vi.useRealTimers();
  });
  const on = async (entry: typeof list, route: string) => {
    draftOf(entry);
    await sendDraft(route, { confirmed: true });
    back.sent.length = 0;
    toggleReload(route);
  };

  it("waits until the API has the change, then says what it brought", async () => {
    await on(list, LIST);
    save("/p/src/Todos.cs");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(back.sent).toHaveLength(0);
    body = { id: 1, completedBy: "Dana" };
    output.push("dotnet watch C# and Razor changes applied in 274ms.");
    await vi.advanceTimersByTimeAsync(300);
    expect(back.sent).toHaveLength(1);
    expect(log()).toMatchObject([
      {
        file: "Todos.cs",
        what: "completedBy added",
        status: 200,
        how: "reloaded",
        sent: { before: '{\n  "id": 1\n}' },
      },
    ]);
    expect(countDiff(log()![0]!.fields)).toBe("1 field added");
    expect(launches).toEqual([]);
  });

  it("restarts an API that doesn't take changes by itself, and watches from then on", async () => {
    reloads = undefined;
    running(true);
    await on(list, LIST);
    save("/p/src/Todos.cs");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(launches).toEqual([{ id: "api", debug: false, watch: true }]);
    expect(log()).toMatchObject([{ what: "no difference", how: "restarted" }]);
    body = { id: 1, name: "A" };
    save("/p/src/Todos.cs");
    output.push("dotnet watch No managed code changes to apply.");
    await vi.advanceTimersByTimeAsync(400);
    output.push("dotnet watch C# and Razor changes applied in 65ms.");
    await vi.advanceTimersByTimeAsync(400);
    expect(launches).toHaveLength(1);
    expect(log()).toMatchObject([{ how: "reloaded" }, { how: "restarted" }]);
  });

  it("starts the API again before it says a hot reload made no difference", async () => {
    await on(list, LIST);
    save("/p/src/Program.cs");
    await vi.advanceTimersByTimeAsync(300);
    expect(useReload.getState().taking).toBe("Program.cs");
    output.push("dotnet watch C# and Razor changes applied in 65ms.");
    await vi.advanceTimersByTimeAsync(1_500);
    expect(launches).toHaveLength(1);
    expect(log()).toMatchObject([{ what: "no difference", how: "restarted" }]);
    expect(log()).toHaveLength(1);
    expect(useReload.getState().taking).toBeNull();
  });

  it("always starts an API again whose build writes source files", async () => {
    reloads = undefined;
    running(true);
    await on(list, LIST);
    save("/p/src/Todo.cs");
    await vi.advanceTimersByTimeAsync(50);
    save("/p/src/Todo.Mapping.cs");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(launches).toHaveLength(1);
    body = { id: 1, name: "A" };
    save("/p/src/Todo.cs");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(launches).toHaveLength(2);
    expect(log()).toMatchObject([{ what: "name added", how: "restarted" }, {}]);
  });

  it("starts the API with the next change after a build that failed", async () => {
    reloads = undefined;
    running(true);
    await on(list, LIST);
    builds = false;
    save("/p/src/Todo.cs");
    await vi.advanceTimersByTimeAsync(4_000);
    expect(log()).toMatchObject([{ what: "didn't build, not sent", how: null }]);
    builds = true;
    body = { id: 1, name: "A" };
    save("/p/src/Todo.cs");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(log()).toMatchObject([{ what: "name added", how: "restarted" }, {}]);
  });

  it("keeps asking for the same record, change after change", async () => {
    uses = [{ name: "todoId", value: "a1", secret: false, from: 0 }];
    await on(get, "GET /api/todos/{id}");
    // Given by hand, as the runner reports a value it was sent with.
    uses = [{ name: "todoId", value: "a1", secret: false, from: null }];
    for (const [i, name] of ["A", "B", "C"].entries()) {
      body = { id: 1, name };
      save("/p/src/Todos.cs");
      // oxlint-disable-next-line no-await-in-loop -- one save after the other
      await vi.advanceTimersByTimeAsync(400);
      output.push("changes applied");
      // oxlint-disable-next-line no-await-in-loop
      await vi.advanceTimersByTimeAsync(400);
      expect(back.sent[i]!.request.overrides).toEqual([["todoId", "a1"]]);
    }
  });

  it("takes files a build writes as part of the same change", async () => {
    await on(list, LIST);
    save("/p/src/Todo.cs");
    await vi.advanceTimersByTimeAsync(200);
    save("/p/src/Todo.Mapping.cs");
    output.push("changes applied");
    await vi.advanceTimersByTimeAsync(400);
    expect(back.sent).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(back.sent).toHaveLength(1);
    expect(log()).toMatchObject([{ file: "Todo.cs" }]);
  });

  it("notices a reload that was done before the save was reported", async () => {
    await on(list, LIST);
    output.push("changes applied");
    save("/p/src/Todos.cs");
    await vi.advanceTimersByTimeAsync(700);
    expect(log()).toHaveLength(1);
  });

  it("says so when the API never comes back", async () => {
    await on(list, LIST);
    save("/p/src/Todos.cs");
    await vi.advanceTimersByTimeAsync(400);
    back.restore();
    back = fakeBackend(() => ({ body }), { answers: () => false });
    await vi.advanceTimersByTimeAsync(121_000);
    expect(log()).toMatchObject([{ what: "the API didn't come back", how: null }]);
  });

  it("doesn't send code that didn't compile, and goes on with the next save", async () => {
    await on(list, LIST);
    save("/p/src/Todos.cs");
    await vi.advanceTimersByTimeAsync(400);
    output.push("Todos.cs(7,19): error CS0029: Cannot implicitly convert type");
    await vi.advanceTimersByTimeAsync(400);
    expect(back.sent).toHaveLength(0);
    expect(log()).toMatchObject([{ what: "didn't compile, not sent", status: null, how: null, sent: null }]);
    body = { id: 1, name: "A" };
    save("/p/src/Todos.cs");
    await vi.advanceTimersByTimeAsync(400);
    output.push("dotnet watch C# and Razor changes applied in 65ms.");
    await vi.advanceTimersByTimeAsync(400);
    expect(back.sent).toHaveLength(1);
  });

  it("repeats every request it is on for", async () => {
    await on(list, LIST);
    await on(get, "GET /api/todos/{id}");
    save("/p/src/Todos.cs");
    await vi.advanceTimersByTimeAsync(400);
    output.push("changes applied");
    await vi.advanceTimersByTimeAsync(400);
    expect(log()).toHaveLength(1);
    expect(log("GET /api/todos/{id}")).toHaveLength(1);
  });

  it("asks for the same record again instead of creating another one", async () => {
    uses = [{ name: "todoId", value: "a1", secret: false, from: 0 }];
    await on(get, "GET /api/todos/{id}");
    save("/p/src/Todos.cs");
    await vi.advanceTimersByTimeAsync(400);
    output.push("changes applied");
    await vi.advanceTimersByTimeAsync(400);
    const { request } = back.sent[0]!;
    expect(request.overrides).toEqual([["todoId", "a1"]]);
    expect(parseFlow(request.text).steps[request.only!]!.needs).toEqual([]);
  });

  it("asks before it repeats one that writes", async () => {
    await on(create, "POST /api/todos");
    save("/p/src/Todos.cs");
    await vi.advanceTimersByTimeAsync(400);
    output.push("changes applied");
    await vi.advanceTimersByTimeAsync(400);
    expect(back.sent).toHaveLength(0);
    expect(useReload.getState().waiting).toMatchObject({ "POST /api/todos": { file: "Todos.cs", how: "reloaded" } });
    sendWaiting("POST /api/todos");
    await vi.advanceTimersByTimeAsync(100);
    expect(back.sent).toHaveLength(1);
    expect(useReload.getState().waiting).toEqual({});
  });

  it("sends once when turned on without an answer, so the first change has something to differ from", async () => {
    draftOf(list);
    toggleReload(LIST);
    await vi.advanceTimersByTimeAsync(10);
    expect(back.sent).toHaveLength(1);
    expect(log()).toEqual([]);
  });

  it("ignores build output, the API's own files and files that aren't code", async () => {
    await on(list, LIST);
    for (const path of ["/p/src/obj/Debug/x.cs", "/p/http/todos.json", "/p/README.md"]) save(path);
    output.push("changes applied");
    await vi.advanceTimersByTimeAsync(1500);
    expect(back.sent).toHaveLength(0);
  });
});
