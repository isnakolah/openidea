import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAction } from "@/platform/actions";
import { commands } from "@/platform/ipc";
import { useDebugRunSessions, useWebRunConfigs } from "@/workbench/contributions";
import { debugAskedStep, openAskedConsole, openAskedHandler, runAskedFlow } from "./outside";
import { apiFile, fakeBackend, openProject } from "./testProject";

const mocks = vi.hoisted(() => ({
  openFile: vi.fn(async () => {}),
  console: vi.fn(async () => {}),
  setup: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  editorService: () => ({ openFile: mocks.openFile }),
  maybeDatabaseService: () => ({ openConsoleWith: mocks.console }),
  notifications: () => ({ notify: mocks.notify }),
}));
vi.mock("./open", async (load) => ({ ...(await load<object>()), openSetup: mocks.setup }));

const TEXT = "# @flow A\n\n### One\nGET {{host}}/api/todos\n\n### Two\nPOST {{host}}/api/todos\n";
/** The same project, checked out for a task. */
const THERE = "/w/task-52";

let back: ReturnType<typeof fakeBackend>;
const off: (() => void)[] = [];
const file = apiFile("http/flows/a.http", TEXT);

beforeEach(() => {
  vi.clearAllMocks();
  back = fakeBackend();
  openProject({ flows: [file] });
  back.files[file.path] = TEXT;
  back.files[`${THERE}/http/flows/a.http`] = TEXT;
});
afterEach(() => {
  back.restore();
  for (const o of off.splice(0)) o();
  useWebRunConfigs.setState({ configs: [] });
  useDebugRunSessions.setState({ sessions: [] });
});

describe("a flow another feature asks to run", () => {
  it("is read from its own checkout and sent to where that one answers", async () => {
    const onResult = vi.fn();
    await runAskedFlow({
      path: `${THERE}/http/flows/a.http`,
      from: 1,
      env: "test",
      address: "http://localhost:5080",
      onResult,
    });
    expect(back.sent[0]!.request).toMatchObject({
      path: `${THERE}/http/flows/a.http`,
      text: TEXT,
      from: 1,
      env: "test",
      address: "http://localhost:5080",
      overrides: [["host", "http://localhost:5080"]],
    });
    expect(onResult).toHaveBeenCalledOnce();
  });

  it("goes to the project's own API without an address", async () => {
    await runAskedFlow({ path: file.path });
    expect(back.sent[0]!.request).toMatchObject({ address: "http://localhost:5000", overrides: [], from: null });
  });

  it("says when its file is gone", async () => {
    await expect(runAskedFlow({ path: "/p/http/flows/gone.http" })).rejects.toThrow("There is no file");
    expect(back.sent).toEqual([]);
  });
});

it("stops the debugger on the line that was recorded, not at the handler's start", async () => {
  const stops: unknown[] = [];
  off.push(
    registerAction({
      id: "run.startInBackground",
      title: "x",
      run: () =>
        useDebugRunSessions.setState({
          sessions: [{ id: 1, configId: "api", name: "Api", startedAt: 0, status: "running", paused: false } as never],
        }),
    }),
    registerAction({
      id: "debug.stopOnce",
      title: "x",
      run: ({ arg }) => {
        const { path, line, onPlaced } = arg as { path: string; line: number; onPlaced: (undo: () => void) => void };
        stops.push({ path, line });
        onPlaced(() => {});
      },
    }),
  );
  useWebRunConfigs.setState({
    configs: [{ id: "api", name: "Api", url: "http://localhost:5000", running: false, kind: "dotnet" } as never],
  });
  await debugAskedStep({ path: file.path, step: 1, stop: { path: "/p/src/Service.cs", line: 57 } });
  expect(stops).toEqual([{ path: "/p/src/Service.cs", line: 57 }]);
});

describe("where a step leads", () => {
  it("opens the handler in the checkout the step belongs to", async () => {
    await openAskedHandler({ method: "POST", url: "{{host}}/api/todos", root: THERE });
    expect(mocks.openFile).toHaveBeenCalledWith(`${THERE}/src/Todos.cs`, {
      selection: { line: 3, col: 0 },
      focus: true,
    });
  });

  it("says when nothing in the code answers the request", async () => {
    await expect(openAskedHandler({ method: "PUT", url: "{{host}}/nothing/{{id}}" })).rejects.toThrow(
      "Nothing in the code answers PUT /nothing/{id}",
    );
  });

  it("fills in a console of the API's database", async () => {
    const before = commands.dbSources;
    commands.dbSources = (async () => ({ status: "ok", data: [{ id: "s1", name: "Orders" }] })) as never;
    off.push(() => void (commands.dbSources = before));
    openProject({ setup: { database: "Orders" } as never });
    await openAskedConsole({ sql: "select 1;" });
    expect(mocks.console).toHaveBeenCalledWith("s1", "select 1;");
  });

  it("opens API Setup when it names no database, and says why", async () => {
    await openAskedConsole({ sql: "select 1;" });
    expect(mocks.console).not.toHaveBeenCalled();
    expect(mocks.setup).toHaveBeenCalledOnce();
    expect(mocks.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Choose the API's database first" }));
  });
});
