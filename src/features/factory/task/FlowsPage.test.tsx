import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HttpRunInfo, HttpStepResult, TaskDetail } from "@/platform/ipc";
import { flowScenes } from "../sample/flows";
import { askKey, useFlowAsks } from "./flowActions";
import { applyRun, useFlowRuns } from "./flowRuns";
import { FlowsPage } from "./FlowsPage";
import { forgetFlowsPlaces, placeAfter } from "./flowsPlace";

const world = vi.hoisted(() => ({
  run: vi.fn(async (_id: string, _arg?: unknown) => true),
  at: null as { path?: string; check?: string; step?: number } | null,
  flowRun: vi.fn(),
}));
vi.mock("@/platform/actions", async (load) => ({ ...(await load<object>()), executeAction: world.run }));
vi.mock("../client", () => ({ factoryClient: () => ({ flowRun: world.flowRun }) }));
vi.mock("../board/leadAsk", () => ({ askLeadAbout: vi.fn() }));
vi.mock("./taskViews", () => ({ openTaskSubView: vi.fn(), useTaskSubViewAt: () => world.at }));

const FILE = "http/flows/place-an-order.http";
const ref = { task: 52, file: FILE };

let view: ReturnType<typeof render>;
/** Another view of the task, then this one again. */
async function comeBack(detail: TaskDetail, at: typeof world.at = null) {
  view.unmount();
  world.at = at;
  await act(async () => void (view = render(<FlowsPage detail={detail} />)));
}

async function show(name: "Flow" | "FlowLight" = "Flow", change: (d: TaskDetail) => TaskDetail = (d) => d) {
  const scene = flowScenes[name]!();
  world.flowRun.mockImplementation(async (digest: string) => scene.flowRuns![digest]);
  const detail = change(scene.tasks![52]!);
  // What was recorded is read after the first paint.
  await act(async () => void (view = render(<FlowsPage detail={detail} />)));
  return detail;
}
const steps = () => within(screen.getByRole("list", { name: "Steps" })).getAllByRole("button");
const current = () => steps().findIndex((s) => s.getAttribute("aria-current") === "step") + 1;
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.clearAllMocks();
  world.at = null;
  forgetFlowsPlaces();
  useFlowRuns.setState({ byPath: {} });
  useFlowAsks.setState({ byFlow: {} });
});

describe("a flow that failed", () => {
  it("lists its steps and opens the one that failed", async () => {
    await show();
    expect(steps()).toHaveLength(6);
    expect(current()).toBe(4);
    expect(steps()[3]).toHaveTextContent("At closing time");
    expect(steps()[3]).toHaveTextContent("POST /orders");
    expect(steps()[3]).toHaveTextContent("201");
    expect(within(steps()[3]!).getByRole("img", { name: "failed" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Failed at step 4");
    expect(screen.getByText("Tester 1, 14:36")).toBeInTheDocument();
  });

  it("shows what was expected, what came, and what it did in the database", async () => {
    await show();
    expect(screen.getByRole("heading", { name: "4. At closing time" })).toBeInTheDocument();
    expect(screen.getByText("Expected").nextSibling).toHaveTextContent("409 Conflict");
    expect(screen.getByText("Actual").nextSibling).toHaveTextContent("201 Created");
    expect(screen.getByRole("group", { name: "Request" })).toHaveTextContent("POST {{host}}/orders");
    expect(screen.getByRole("group", { name: "Response" })).toHaveTextContent('"id": 4183');
    expect(screen.getByRole("group", { name: "SQL" })).toHaveTextContent("insert into orders");
    expect(screen.getByText("Order 4183 placed at closing time")).toBeInTheDocument();
  });

  it("says why a later step did not run", async () => {
    await show();
    fireEvent.click(steps()[5]!);
    expect(screen.getByText("Not run. The flow stopped at step 4.")).toBeInTheDocument();
    expect(screen.getByText("Not run")).toBeInTheDocument();
    press("Run from Step 6");
    expect(world.run).toHaveBeenCalledWith("factory.flows.run", { ...ref, step: 5, from: 5, env: "test" });
  });

  it("gives each action the flow and the step", async () => {
    await show();
    press("Rerun from Step 4");
    press("Debug This Step");
    press("Open Handler");
    press("Ask the Team");
    press("place-an-order.http");
    press("Open in a Console");
    press("Endpoints");
    const step = { ...ref, step: 3 };
    expect(world.run.mock.calls).toEqual([
      ["factory.flows.run", { ...step, from: 3, env: "test" }],
      ["factory.flows.debug", step],
      ["factory.flows.handler", step],
      ["factory.flows.ask", step],
      ["factory.flows.openFile", step],
      ["factory.flows.console", { sql: "select *\nfrom orders\nwhere shop_id = '7';" }],
      ["http.status"],
    ]);
  });

  it("runs whole from the first step, the button and ⌘↵", async () => {
    await show();
    press("Run");
    fireEvent.keyDown(steps()[3]!, { key: "Enter", metaKey: true });
    fireEvent.click(steps()[0]!);
    press("Rerun from Step 1");
    expect(world.run.mock.calls).toEqual([
      ["factory.flows.run", { ...ref, env: "test" }],
      ["factory.flows.run", { ...ref, env: "test" }],
      ["factory.flows.run", { ...ref, step: 0, from: null, env: "test" }],
    ]);
  });

  it("is walked with the arrow keys", async () => {
    await show();
    steps()[3]!.focus();
    fireEvent.keyDown(steps()[3]!, { key: "ArrowUp" });
    expect(current()).toBe(3);
    expect(steps()[2]).toHaveFocus();
    fireEvent.keyDown(steps()[2]!, { key: "End" });
    expect(current()).toBe(6);
    fireEvent.keyDown(steps()[5]!, { key: "Home" });
    expect(steps()[0]).toHaveFocus();
    // One stop for Tab.
    expect(steps().filter((s) => s.tabIndex === 0)).toHaveLength(1);
  });
});

it("shows a flow that passed with its time, at the step a link names", async () => {
  world.at = { path: FILE, step: 2 };
  await show("FlowLight");
  expect(screen.getByRole("status")).toHaveTextContent("6 passed, 181 ms");
  expect(current()).toBe(3);
  expect(screen.queryByText("Expected")).toBeNull();
});

it("says that a run is of an older try", async () => {
  await show("Flow", (d) => ({
    ...d,
    flows: d.flows!.map((f) => ({
      ...f,
      steps: f.steps.map((s) => ({ ...s, state: "notRun", status: null, ms: null })),
      run: { ...f.run!, stale: true },
    })),
  }));
  expect(world.flowRun).not.toHaveBeenCalled();
  expect(screen.getByText("It failed on try A. Nobody has run it on what was built since.")).toBeInTheDocument();
});

it("says what is missing when the task has no flow", async () => {
  await show("Flow", (d) => ({ ...d, flows: [] }));
  expect(screen.getByText("No API flow proves this task")).toBeInTheDocument();
});

it("offers to start the API when nothing answers", async () => {
  useFlowAsks.setState({ byFlow: { [askKey(ref)]: { state: "noApi" } } });
  await show();
  press("Start It and Run");
  expect(world.run).toHaveBeenCalledWith("factory.flows.run", { ...ref, start: true });
});

it("follows a run made here over the recorded one", async () => {
  const detail = await show();
  const { flowRuns } = flowScenes.FlowLight!();
  const { run, results } = flowRuns!["flow-passed"]!.result;
  const mine: HttpRunInfo = { ...run, id: "mine", agent: null, startedMs: detail.flows![0]!.run!.atMs + 60_000 };
  act(() => applyRun({ type: "started", run: mine }));
  act(() => applyRun({ type: "stepStarted", run: "mine", step: 0, startMs: 0 }));
  expect(screen.getByText("Running")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();
  act(() => {
    results.forEach((result: HttpStepResult) => applyRun({ type: "stepDone", run: "mine", result }));
    applyRun({ type: "finished", run: "mine", passed: true, stopped: false, totalMs: 181 });
  });
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("6 passed, 181 ms"));
  expect(screen.getByText("You, 14:37")).toBeInTheDocument();
});

describe("when the person comes back from another view", () => {
  it("shows the step they picked", async () => {
    const detail = await show();
    fireEvent.click(steps()[1]!);
    await comeBack(detail);
    expect(current()).toBe(2);
  });

  it("shows the step a link had opened, until another link asks for one", async () => {
    world.at = { path: FILE, step: 2 };
    const detail = await show("FlowLight");
    await comeBack(detail);
    expect(current()).toBe(3);
    await comeBack(detail, { path: FILE, step: 4 });
    expect(current()).toBe(5);
  });

  it("keeps the flow and the environment they chose", async () => {
    const other = "http/flows/book-a-table.http";
    const detail = await show("Flow", (d) => ({
      ...d,
      flows: [
        ...d.flows!,
        { ...d.flows![0]!, file: other, title: "Book a table", run: { ...d.flows![0]!.run!, env: "local" } },
      ],
    }));
    fireEvent.click(screen.getByRole("button", { name: "Flow" }));
    fireEvent.click(await screen.findByRole("option", { name: "Book a table" }));
    expect(screen.getByRole("button", { name: "Environment" })).toHaveTextContent("local");
    fireEvent.click(steps()[2]!);
    await comeBack(detail);
    expect(screen.getByRole("button", { name: "Flow" })).toHaveTextContent("Book a table");
    expect(screen.getByRole("button", { name: "Environment" })).toHaveTextContent("local");
    expect(current()).toBe(3);
  });

  it("keeps the environment over a link to a step", () => {
    const { flows } = flowScenes.Flow!().tasks![52]!;
    const link = { path: FILE, step: 4 };
    const place = placeAfter({ env: "staging", flow: "other.http", step: 1 }, link, flows!);
    expect(place).toEqual({ env: "staging", flow: FILE, step: 4, link });
    expect(placeAfter({ ...place, step: 2 }, link, flows!).step).toBe(2);
  });
});

it("says long times shortly", async () => {
  await show("Flow", (d) => ({
    ...d,
    flows: d.flows!.map((f) => ({ ...f, steps: f.steps.map((s, i) => (i ? s : { ...s, ms: 8000 })) })),
  }));
  expect(steps()[0]).toHaveTextContent("8.0 s");
});
