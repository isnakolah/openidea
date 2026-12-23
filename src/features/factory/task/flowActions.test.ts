import { beforeEach, describe, expect, it, vi } from "vitest";
import { executeAction, registerAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import type { HttpRunResult, TaskDetail } from "@/platform/ipc";
import { flowScenes } from "../sample/flows";
import { inRoot } from "../sample/task-files";
import { useFactory } from "../store";
import { askKey, registerFlowActions, useFlowAsks } from "./flowActions";

const world = vi.hoisted(() => ({
  here: true,
  openFile: vi.fn(async () => {}),
  notify: vi.fn(),
  shown: vi.fn(),
  lead: vi.fn(),
  arrive: vi.fn(async () => {}),
  subView: vi.fn(async () => {}),
  detail: null as unknown,
  sent: [] as { id: string; arg: Record<string, unknown> }[],
}));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  editorService: () => ({ openFile: world.openFile }),
  notifications: () => ({ notify: world.notify }),
}));
vi.mock("@/workbench/switchCheckout", () => ({ isOpenHere: () => world.here, switchCheckout: world.shown }));
vi.mock("../client", () => ({ factoryClient: () => ({ task: async () => world.detail }) }));
vi.mock("../board/leadAsk", () => ({ askLeadAbout: world.lead }));
vi.mock("./open", () => ({ arrive: world.arrive }));
vi.mock("./taskViews", () => ({ openTaskSubView: world.subView }));
vi.mock("@/platform/project", async (load) => ({
  ...(await load<object>()),
  useProject: { getState: () => ({ project: { root: "/dev/main" } }), subscribe: () => () => {} },
}));

const FILE = "http/flows/place-an-order.http";
const TREE = inRoot(".worktrees/CRT-733");
const PATH = `${TREE}/${FILE}`;
const ref = { task: 52, file: FILE };
/** What the API answered a run with. */
let result = { results: [] } as unknown as HttpRunResult;

const show = (change: (d: TaskDetail) => TaskDetail = (d) => d) => {
  const detail = change(flowScenes.Flow!().tasks![52]!);
  world.detail = detail;
  useFactory.setState({ openTask: 52, details: new Map([[52, detail]]) });
};
const alone = (d: TaskDetail): TaskDetail => ({ ...d, workspace: { ...d.workspace, running: null } });

setContext("projectOpen", true);
registerFlowActions();
for (const id of ["http.runFlow", "http.debugFlowStep", "http.openHandler", "http.openConsole"])
  registerAction({
    id,
    title: id,
    run: ({ arg }) => {
      const { onResult, ...rest } = arg as { onResult?: (r: HttpRunResult) => void };
      world.sent.push({ id, arg: rest });
      onResult?.(result);
    },
  });

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(world, { here: true, sent: [] });
  result = { results: [] } as unknown as HttpRunResult;
  useFlowAsks.setState({ byFlow: {} });
  show();
});

describe("running", () => {
  const run = (arg: object) => executeAction("factory.flows.run", { ...ref, ...arg });

  it("runs the flow against the task's own API", async () => {
    await run({ env: "test" });
    expect(world.sent).toEqual([
      { id: "http.runFlow", arg: { path: PATH, from: null, env: "test", address: "http://localhost:5080" } },
    ]);
    expect(useFlowAsks.getState().byFlow).toEqual({});
  });

  it("goes on from a step", async () => {
    await run({ from: 3, env: "test" });
    expect(world.sent[0]!.arg).toMatchObject({ from: 3 });
  });

  it("offers to start an API that does not run, and starts it in the task's checkout", async () => {
    world.here = false;
    show(alone);
    world.shown.mockResolvedValue("there");
    await run({});
    expect(world.sent).toEqual([]);
    expect(useFlowAsks.getState().byFlow[askKey(ref)]).toEqual({ state: "noApi" });
    await run({ start: true });
    expect(world.shown.mock.calls[0]![0]).toBe(TREE);
    expect(world.shown.mock.calls[0]![3]).toEqual({
      action: "factory.flows.arrive",
      arg: { task: 52, from: "/dev/main", action: "http.runFlow", arg: { path: PATH, from: null, env: null } },
    });
  });

  it("says so when nothing answered", async () => {
    const refused = { status: null, error: "tcp connect error: Connection refused" };
    result = { results: [refused] } as unknown as HttpRunResult;
    await run({});
    expect(useFlowAsks.getState().byFlow[askKey(ref)]?.state).toBe("noApi");
  });

  it("says why it could not run", async () => {
    show((d) => ({ ...d, flows: d.flows!.map((f) => ({ ...f, path: null })) }));
    await run({});
    expect(useFlowAsks.getState().byFlow[askKey(ref)]).toMatchObject({ state: "failed" });
  });
});

describe("a step", () => {
  const on = (action: string) => executeAction(`factory.flows.${action}`, { ...ref, step: 3 });

  it("is debugged where the Tester saw it go wrong", async () => {
    await on("debug");
    expect(world.sent).toEqual([
      {
        id: "http.debugFlowStep",
        arg: { path: PATH, step: 3, stop: { path: `${TREE}/src/Orders/OrderService.cs`, line: 57 } },
      },
    ]);
  });

  it("is debugged in the task's checkout, which is shown at the task", async () => {
    world.here = false;
    world.shown.mockImplementation(async (_path, _name, whenOpen: () => Promise<void>) => {
      await whenOpen();
      return "here";
    });
    await on("debug");
    expect(world.arrive).toHaveBeenCalledWith(52, "/dev/main");
    expect(world.sent.map((s) => s.id)).toEqual(["http.debugFlowStep"]);
  });

  it("says when the checkout was not opened", async () => {
    world.here = false;
    world.shown.mockResolvedValue(false);
    await on("debug");
    expect(world.sent).toEqual([]);
    expect(world.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Can't debug this step" }));
  });

  it("opens the flow's file at the request", async () => {
    await on("openFile");
    const { line } = useFactory.getState().details.get(52)!.flows![0]!.steps[3]!;
    expect(world.openFile).toHaveBeenCalledWith(PATH, { focus: true, selection: { line, col: 0 } });
  });

  it("opens its handler in the task's files", async () => {
    await on("handler");
    expect(world.sent).toEqual([
      { id: "http.openHandler", arg: { method: "POST", url: "{{host}}/orders", root: TREE } },
    ]);
  });

  it("is what the team is asked about", async () => {
    await on("ask");
    expect(world.lead).toHaveBeenCalledWith({
      task: 52,
      label: "Place an order, step 4",
      text: expect.stringContaining("4. At closing time: POST /orders 201"),
      what: "step",
    });
  });

  it("opens its SQL in a console", async () => {
    await executeAction("factory.flows.console", { sql: "select 1;" });
    expect(world.sent).toEqual([{ id: "http.openConsole", arg: { sql: "select 1;" } }]);
  });
});

it("shows the open task's flows at the step that failed", async () => {
  await executeAction("factory.flows.show");
  expect(world.subView).toHaveBeenCalledWith(52, "flows", { path: FILE, step: 3 });
});
