import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Action } from "@/platform/actions";
import type { FactoryAction, TaskDetail } from "@/platform/ipc";
import { at } from "../sample/people";
import { tableForTwo } from "../sample/table";
import { detailOf } from "../sample/task-parts";
import { usageDetail } from "../sample/usage";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { byAgent } from "./usage";
import { UsagePage } from "./UsagePage";
import { activateUsage } from "./usageActions";
import { setUsageView } from "./usageView";

const world = vi.hoisted(() => ({
  actions: new Map<string, { run: (c: { arg?: unknown }) => unknown }>(),
  asked: vi.fn(),
  notify: vi.fn(),
  act: vi.fn(),
  task: vi.fn(),
  taskTrace: vi.fn(),
  copied: vi.fn(),
  opened: vi.fn(),
}));
vi.mock("@/platform/actions", async (load) => ({
  ...(await load<object>()),
  registerActions: (list: Action[]) => {
    for (const a of list) world.actions.set(a.id, a as never);
    return () => {};
  },
  executeAction: async (id: string, arg?: unknown) => {
    world.asked(id, arg);
    await world.actions.get(id)?.run({ arg });
    return true;
  },
}));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  notifications: () => ({ notify: world.notify }),
}));
vi.mock("@/ui", async (load) => ({ ...(await load<object>()), copyText: world.copied }));
vi.mock("./taskViews", () => ({ registerTaskSubView: () => () => {}, openTaskSubView: world.opened }));
vi.mock("../client", () => ({
  factoryClient: () => ({
    act: world.act,
    task: world.task,
    taskTrace: world.taskTrace,
    snapshot: async () => tableForTwo(),
  }),
}));

let detail: TaskDetail;

/** The page as the task's tab shows it: with the detail of the store. */
function Shown() {
  const known = useFactory((s) => s.details.get(52));
  return known ? <UsagePage detail={known} /> : null;
}

function show(of: TaskDetail, time = "14:52") {
  detail = of;
  setNow(at(time));
  const base = tableForTwo();
  useFactory.setState({
    factory: { ...base, limits: { ...base.limits, cpuCores: 4, memoryGb: null, diskGb: 40 } },
    openTask: 52,
    details: new Map([[52, of]]),
  });
  return render(<Shown />);
}

const box = (name: string) => within(screen.getByRole("region", { name }));
const tile = (name: string) => screen.getByText(name, { selector: "dt" }).nextElementSibling!;
const pick = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: /^Show usage of/ }));
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
};

beforeEach(() => {
  vi.clearAllMocks();
  world.actions.clear();
  useFactory.setState(useFactory.getInitialState(), true);
  setUsageView(0, { table: false });
  world.task.mockImplementation(async () => detail);
  world.act.mockImplementation(async (action: FactoryAction) => {
    if (action.type === "setTaskServers") detail = { ...detail, usage: { ...detail.usage!, serversOff: action.off } };
    return { revision: 2, task: 52, message: null, made: null, next: null, repeated: false };
  });
  activateUsage();
});

describe("the whole task", () => {
  it("adds up tokens, cost, time, calls and what being sent back cost", () => {
    show(usageDetail());
    expect(tile("Tokens")).toHaveTextContent("412k240k from cache");
    expect(tile("Cost")).toHaveTextContent("$2.60as the agents report it");
    expect(tile("Working")).toHaveTextContent("1 h 12 minof 1 h 22 min open");
    expect(tile("Tool calls")).toHaveTextContent("14848 of them Read");
    expect(tile("Sent back")).toHaveTextContent("1 time115k tokens, 28% of all");
    expect(box("By status").getByText("Being sent back cost 115k tokens, 28% of the task.")).toBeInTheDocument();
  });

  it("says whose session is shown, what was read of the memory, and how long it waited in line", () => {
    show(usageDetail());
    expect(box("Context").getByText("the Builder's session")).toBeInTheDocument();
    const loaded = box("Loaded for the agents");
    expect(loaded.getByText("OpenIDEA, Jira, Azure DevOps, Browser")).toBeInTheDocument();
    expect(loaded.getByText("3 notes read")).toBeInTheDocument();
    const { factory } = useFactory.getState();
    const waited = { atMs: at("13:33"), kind: "wait" as const, text: "It waits", task: 52, bytes: null };
    act(() => useFactory.setState({ factory: { ...factory!, usage: { ...factory!.usage, record: [waited] } } }));
    expect(box("Machine").getByText(/Waited 2 min in line once\.$/)).toBeInTheDocument();
  });

  it("counts a return by the Tester and a new round of the person alike", () => {
    const of = usageDetail();
    const { unmount } = show({ ...of, rounds: [...of.rounds, { ...of.rounds[0]!, number: 2 }] });
    expect(tile("Sent back")).toHaveTextContent("2 times");
    unmount();
    show({ ...of, card: { ...of.card, returns: 0 } });
    expect(tile("Sent back")).toHaveTextContent("Not yet");
  });

  it("shows the same numbers as tables", () => {
    show(usageDetail());
    const bars = box("By agent").getAllByRole("listitem");
    expect(bars[0]).toHaveTextContent(/Builder.*231k\$1\.52$/);
    fireEvent.click(screen.getByRole("button", { name: "Show as Tables" }));
    const rows = within(screen.getByRole("table", { name: "By agent" })).getAllByRole("row");
    expect(rows).toHaveLength(bars.length + 1);
    const cells = within(rows[1]!)
      .getAllByRole("cell")
      .map((c) => c.textContent);
    const { fresh, cached, all } = byAgent(usageDetail().usage!)[0]!.tokens;
    expect(all).toBe(231_000);
    expect(cells).toEqual([fresh, cached, all, 9].map((n) => n.toLocaleString()).concat("$1.52"));
    expect(within(screen.getByRole("table", { name: "Per turn" })).getAllByRole("row")).toHaveLength(23);
  });

  it("measures the worktree against the limits, and leaves out a limit that is not set", () => {
    show(usageDetail());
    const rows = box("Machine").getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Processor0.8 cores, peak 2.1 of 4",
      "Memory1.1 GB, peak 1.9",
      "Disk1.2 GB, peak 1.2 of 40",
    ]);
    const limits = box("Machine").getByRole("button", { name: "Limits" });
    fireEvent.click(limits);
    expect(world.asked).toHaveBeenCalledWith("factory.limits.open", { anchor: limits });
    expect(limits).toHaveFocus();
  });
});

it("shows one agent alone when it is picked", () => {
  show(usageDetail());
  pick("Tester");
  expect(tile("Tokens")).toHaveTextContent("96k52k from cache");
  expect(tile("Cost")).toHaveTextContent("$0.48the Tester alone");
  expect(box("By status").getAllByRole("listitem")).toHaveLength(2);
  expect(box("By status").getByText("Being sent back cost 40k tokens here, 42% of all.")).toBeInTheDocument();
  expect(box("Time").queryByText("Waiting in line")).toBeNull();
  pick("Whole Task");
  expect(tile("Tokens")).toHaveTextContent("412k");
});

it("moves with the task while it is worked on", () => {
  show(usageDetail(14, true), "14:34");
  const before = tile("Tokens").textContent;
  expect(screen.getByRole("img", { name: /^Turn 15, Testing again: it runs/ })).toBeInTheDocument();
  act(() => useFactory.setState({ details: new Map([[52, usageDetail(15)]]) }));
  expect(tile("Tokens").textContent).not.toBe(before);
  expect(screen.getByRole("img", { name: /^Turn 15, Testing again: 13/ })).toBeInTheDocument();
});

it("does not call the tokens of a running turn zero, as a bar or in the table", () => {
  show(usageDetail(14, true), "14:34");
  const row = box("By status").getAllByRole("listitem").at(-1)!;
  expect(row).toHaveTextContent(/^Testing again–$/);
  expect(row).toHaveAttribute("data-tooltip", "Testing again: it runs, and its tokens come when it ends");
  fireEvent.click(screen.getByRole("button", { name: "Show as Tables" }));
  const cells = within(screen.getByRole("table", { name: "By status" }))
    .getAllByRole("row")
    .at(-1)!;
  expect(cells).toHaveTextContent(/^Testing again–––1$/);
});

describe("servers nobody called", () => {
  it("are turned off for this task, and back on with Undo", async () => {
    show(usageDetail());
    const loaded = box("Loaded for the agents");
    expect(loaded.getByText("Jira and Browser were never called here: about 6k tokens in every turn.")).toBeVisible();
    const link = loaded.getByRole("button", { name: "Turn Them Off for This Task" });
    link.focus();
    fireEvent.click(link);
    const on = await loaded.findByRole("button", { name: "Turn On Again" });
    expect(world.act).toHaveBeenCalledWith({ type: "setTaskServers", task: 52, off: ["Jira", "Browser"] });
    expect(loaded.queryByText(/never called/)).toBeNull();
    expect(on).toHaveFocus();

    const { actions } = world.notify.mock.lastCall![0] as { actions: { label: string; run: () => void }[] };
    expect(actions[0]!.label).toBe("Undo");
    act(() => actions[0]!.run());
    await waitFor(() => expect(world.act).toHaveBeenLastCalledWith({ type: "setTaskServers", task: 52, off: [] }));
    await loaded.findByRole("button", { name: "Turn Them Off for This Task" });
  });

  it("are not offered on a task that is done", () => {
    const done = usageDetail();
    show({ ...done, card: { ...done.card, state: "done" } });
    expect(screen.queryByRole("button", { name: "Turn Them Off for This Task" })).toBeNull();
  });
});

describe("the trace", () => {
  it("opens in the page, shows a turn's calls, and leads back", () => {
    show(usageDetail());
    fireEvent.click(screen.getByRole("button", { name: "Open Trace" }));
    expect(screen.getByRole("button", { name: "Back to Usage" })).toHaveFocus();
    const turns = screen.getAllByRole("button", { expanded: false });
    expect(turns).toHaveLength(22);
    fireEvent.click(turns[2]!);
    expect(turns[2]).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByText("Read").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Back to Usage" }));
    expect(screen.getByRole("button", { name: "Open Trace" })).toHaveFocus();
  });

  it("goes back to Usage with Escape, from anywhere in the task's page", () => {
    const left = vi.fn();
    detail = usageDetail();
    show(detail).unmount();
    render(
      <div onKeyDown={left}>
        <div data-factory-task={52} tabIndex={-1} data-testid="page">
          <UsagePage detail={detail} />
        </div>
      </div>,
    );
    for (const from of [
      () => screen.getByRole("button", { name: "Back to Usage" }),
      () => screen.getByTestId("page"),
    ]) {
      fireEvent.click(screen.getByRole("button", { name: "Open Trace" }));
      fireEvent.keyDown(from(), { key: "Escape" });
      expect(screen.getByRole("button", { name: "Open Trace" })).toHaveFocus();
    }
    expect(left).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByTestId("page"), { key: "Escape" });
    expect(left).toHaveBeenCalledOnce();
  });

  it("is copied as the factory writes it, and a failure is said", async () => {
    world.taskTrace.mockResolvedValueOnce("{}");
    show(usageDetail());
    await act(async () => void (await world.actions.get("factory.usage.copyTrace")!.run({ arg: { task: 52 } })));
    expect(world.copied).toHaveBeenCalledWith("{}");
    expect(world.notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: "The trace is copied in OpenTelemetry format." }),
    );
    world.taskTrace.mockRejectedValueOnce(new Error("Nothing is recorded"));
    await act(async () => void (await world.actions.get("factory.usage.copyTrace")!.run({ arg: { task: 52 } })));
    expect(world.notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ level: "error", body: "Nothing is recorded" }),
    );
  });
});

it("says so when nothing was recorded", () => {
  const { unmount } = show({ ...detailOf(usageDetail().card), usage: null });
  expect(screen.getByText("What this task used was not recorded")).toBeInTheDocument();
  unmount();
  const planned = usageDetail().card;
  show(detailOf({ ...planned, state: "planned" }));
  expect(screen.getByText("Nothing used yet")).toBeInTheDocument();
});
