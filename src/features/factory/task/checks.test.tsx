import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordedTestReader } from "@/features/run/recordedTests";
import type { FactoryCoverage, TaskDetail } from "@/platform/ipc";
import { provideRecordedTests } from "@/workbench/contributions";
import { ORDER_SERVICE, ORDER_TESTS, orderPatch } from "../sample/changes";
import { filesOfPatch, LATE, lateOrders, orderCoverageOf, orderRun, WORKTREE } from "../sample/checks";
import { tableForTwo } from "../sample/table";
import { proof } from "../sample/task-parts";
import { useFactory } from "../store";
import { forgetLeft } from "../shared/left";
import { useChecksView } from "./checksActions";
import { ChecksPage } from "./ChecksPage";
import { usePickedProof } from "./proof";

const world = vi.hoisted(() => ({
  run: vi.fn(async () => true),
  openFile: vi.fn(async () => {}),
  openSubView: vi.fn(async () => {}),
  at: null as { check?: string } | null,
  coverage: null as unknown,
  texts: {} as Record<string, string>,
  files: {} as Record<string, string>,
}));
vi.mock("@/platform/actions", async (load) => ({ ...(await load<object>()), executeAction: world.run }));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  editorService: () => ({ openFile: world.openFile }),
}));
vi.mock("./taskViews", () => ({
  openTaskSubView: world.openSubView,
  useTaskSubViewAt: () => world.at,
  registerTaskSubView: () => () => {},
}));
vi.mock("../client", () => ({
  factoryClient: () => ({
    proof: async (digest: string) => ({
      mime: "text/plain",
      text: world.texts[digest] ?? `<svg xmlns="http://www.w3.org/2000/svg"/>`,
      base64: null,
      path: digest,
    }),
    readFile: async (path: string) => {
      const text = world.files[path];
      if (text === undefined) throw new Error("no such file");
      return text;
    },
    candidateDiff: async () => orderPatch,
    coverage: async () => world.coverage,
  }),
}));

const show = (detail: TaskDetail = lateOrders()) => {
  useFactory.setState({ factory: tableForTwo(), openTask: LATE, details: new Map([[LATE, detail]]) });
  return render(<ChecksPage detail={detail} />);
};
const rows = () => within(screen.getByRole("tree")).getAllByRole("treeitem");
const heading = () => screen.getByRole("heading", { level: 2 });

let digests = 0;
/** A run is read once per window: each test has its own. */
const ranAs = (text: string, detail = lateOrders()): TaskDetail => {
  const digest = `run-${++digests}`;
  world.texts[digest] = text;
  const run = proof(digest, "log", "dotnet test");
  return { ...detail, checks: detail.checks.map((c) => (c.proof.length ? { ...c, proof: [run] } : c)) };
};

beforeEach(() => {
  vi.clearAllMocks();
  forgetLeft();
  world.at = null;
  world.coverage = orderCoverageOf(true) satisfies FactoryCoverage;
  world.texts = { "orders-run": orderRun(true) };
  world.files = Object.fromEntries(
    Object.entries(filesOfPatch(orderPatch)).map(([path, text]) => [`${WORKTREE}/${path}`, text]),
  );
  useChecksView.setState({ mode: "tests", passed: true });
  usePickedProof.setState({ digest: null });
  return provideRecordedTests(recordedTestReader);
});

describe("the tests of a task", () => {
  it("are listed by class with their times, new ones marked, the failed one picked", async () => {
    show();
    await screen.findByRole("tree", { name: "Tests" });
    expect(rows()[0]).toHaveTextContent(/^OrderServiceShould13 passed, 1 failed$/);
    expect(rows()[1]).toHaveTextContent(/^Accepts_an_order_when_open12 ms$/);
    await waitFor(() => expect(rows()[2]).toHaveTextContent(/^Refuses_an_order_after_closingnew3 ms$/));
    expect(rows()[3]).toHaveAttribute("aria-selected", "true");
    expect(rows().at(-1)).toHaveTextContent(/^28 more classes218 tests$/);
    expect(screen.getByText("311 passed, 1 failed")).toBeInTheDocument();
    expect(screen.getByText("Tester, 14:36, 4.2 s")).toBeInTheDocument();
  });

  it("show the rest of a class when it is asked for, and keep the picked test beside it", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "10 more" }));
    expect(screen.getByText("List_the_oldest_order_first")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByText("10 more"));
    expect(heading()).toHaveTextContent("Refuses_an_order_at_closing_time");
  });

  it("come back at the row that was picked, not at the check that once led here", async () => {
    world.at = { check: "check-1" };
    const { unmount } = show();
    fireEvent.mouseDown(await screen.findByText("Accepts_an_order_when_open"));
    const picked = () => rows().find((r) => r.getAttribute("aria-selected") === "true");
    expect(picked()).toHaveTextContent("Accepts_an_order_when_open");
    unmount();
    show();
    await screen.findByRole("tree", { name: "Tests" });
    expect(picked()).toHaveTextContent("Accepts_an_order_when_open");
  });

  it("show the failure: both values, the line, the code and what the runner said", async () => {
    show();
    expect(await screen.findByText('"Shop is closed"', { selector: "dd" })).toBeInTheDocument();
    expect(screen.getByText("null", { selector: "dd" })).toBeInTheDocument();
    const code = await screen.findByRole("group", { name: "The code of the test" });
    expect([...code.querySelectorAll("[data-line]")].map((l) => l.getAttribute("data-line"))).toEqual([
      "98",
      "99",
      "100",
      "101",
      "102",
      "103",
      "104",
    ]);
    expect(screen.getByLabelText("Output")).toHaveTextContent("Assert.Equal() Failure: values differ. Failed in 4 ms.");
    fireEvent.click(screen.getByRole("button", { name: "OrderServiceShould.cs:103" }));
    await waitFor(() =>
      expect(world.openFile).toHaveBeenCalledWith(`${WORKTREE}/${ORDER_TESTS}`, {
        selection: { line: 102, col: 0 },
        focus: true,
      }),
    );
  });

  it("lead back to the check they prove", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "An order at closing time exactly is refused" }));
    expect(world.openSubView).toHaveBeenCalledWith(LATE, null);
  });

  it("show what the Tester wrote", async () => {
    const detail = lateOrders();
    detail.checks[1] = {
      ...detail.checks[1]!,
      note: "At exactly 22:00 the order is accepted.",
      expected: "The guest is told that the shop is closed.",
      cause: "product",
    };
    show(detail);
    expect(await screen.findByText("At exactly 22:00 the order is accepted.")).toBeInTheDocument();
    expect(screen.getByText("The guest is told that the shop is closed.")).toBeInTheDocument();
    expect(screen.getByText("The product is wrong")).toBeInTheDocument();
  });

  it("open the other files a stack names", async () => {
    world.files[`${WORKTREE}/${ORDER_SERVICE}`] = "code";
    const frame = `     at Acme.Orders.OrderService.Place(NewOrder order) in ${WORKTREE}/${ORDER_SERVICE}:line 58`;
    show(ranAs(orderRun(true).replace("  Stack Trace:\n", `  Stack Trace:\n${frame}\n`)));
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(`${ORDER_SERVICE}.*58`) }));
    await waitFor(() =>
      expect(world.openFile).toHaveBeenCalledWith(`${WORKTREE}/${ORDER_SERVICE}`, {
        selection: { line: 57, col: 0 },
        focus: true,
      }),
    );
  });

  it("are debugged where they stand in the task's checkout", async () => {
    show();
    const debug = await screen.findByRole("button", { name: "Debug" });
    await waitFor(() => expect(debug).toBeEnabled());
    fireEvent.click(debug);
    expect(world.run).toHaveBeenCalledWith("factory.checks.debug", {
      task: LATE,
      path: `${WORKTREE}/${ORDER_TESTS}`,
      line: 102,
    });
  });

  it("run again, all of them or the failed ones, while that is possible", () => {
    const { unmount } = show();
    fireEvent.click(screen.getByRole("button", { name: "Rerun" }));
    fireEvent.click(screen.getByRole("button", { name: "Rerun Failed Tests" }));
    expect(world.run.mock.calls).toEqual([
      ["factory.checks.rerun", { task: LATE }],
      ["factory.checks.rerunFailed", { task: LATE }],
    ]);
    unmount();
    const detail = lateOrders();
    show({ ...detail, card: { ...detail.card, state: "done" } });
    expect(screen.getByRole("button", { name: "Rerun" })).toBeDisabled();
  });

  it("are shown from their check, with the pictures it has", async () => {
    world.at = { check: "check-1" };
    const detail = lateOrders();
    const picture = proof("notice", "screenshot", "The notice at 375 px");
    detail.checks[0] = { ...detail.checks[0]!, proof: [...detail.checks[0]!.proof, picture] };
    show(detail);
    expect(await screen.findByRole("heading", { level: 2 })).toHaveTextContent("Refuses_an_order_after_closing");
    expect(await screen.findByRole("img", { name: "The notice at 375 px" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Command" })).toBeNull();
  });

  it("show the whole run when it was asked for as evidence", async () => {
    world.at = { check: "check-1" };
    usePickedProof.setState({ digest: "orders-run" });
    show();
    expect(await screen.findByRole("button", { name: "Command" })).toBeInTheDocument();
  });

  it("leave out what passed", async () => {
    show();
    await screen.findByText("ShopShould");
    fireEvent.click(screen.getByRole("button", { name: "Show Passed" }));
    expect(rows().map((r) => r.textContent)).toEqual([
      expect.stringContaining("OrderServiceShould"),
      expect.stringContaining("Refuses_an_order_at_closing_time"),
    ]);
  });

  it("draw the sign of a check that turns to passed while the page is open", () => {
    const at = (state: "running" | "passed"): TaskDetail => {
      const detail = lateOrders();
      return { ...detail, checks: detail.checks.map((c, i) => ({ ...c, proof: [], ...(i === 0 ? { state } : {}) })) };
    };
    const page = show(at("running"));
    const { text } = at("running").checks[0]!;
    const sign = () =>
      screen
        .getByText(text, { selector: "[role=treeitem] *" })
        .closest("[role=treeitem]")!
        .querySelector<HTMLElement>("[data-mo]")!;
    const { mo: name, moV: before } = sign().dataset;
    expect(before).toBe("false");
    expect(sign().closest("[data-mo-group]")).not.toBeNull();
    page.rerender(<ChecksPage detail={at("passed")} />);
    expect(sign().dataset).toMatchObject({ mo: name, moV: "true" });
  });

  it("are counted as the runner counts them when it names only what failed", async () => {
    show(ranAs(orderRun(true).replace(/^ {2}Passed .*\n/gm, "")));
    expect(await screen.findByText("311 passed, 1 failed")).toBeInTheDocument();
  });
});

describe("the coverage of a task", () => {
  const open = () => act(() => useChecksView.setState({ mode: "coverage" }));

  it("says how much of the change ran and goes to a line that did not", async () => {
    show();
    open();
    expect(await screen.findByText("100% of changed lines, 1 branch missed")).toBeInTheDocument();
    expect(screen.getByText("whole project 87%")).toBeInTheDocument();
    expect(screen.getByText("changed lines 4 of 4, branches 1 of 2")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Line 58" }));
    expect(world.openSubView).toHaveBeenCalledWith(LATE, "changes", { path: ORDER_SERVICE, line: 58 });
  });

  it("has the whole report in its folders, open where something changed", async () => {
    show();
    open();
    await screen.findByRole("tree", { name: "Coverage" });
    expect(rows()[0]).toHaveTextContent("src87% (1 913/2 199)79% (401/509)");
    expect(rows()[1]).toHaveTextContent("Orders93% (211/227)");
    expect(within(rows()[3]!).getByRole("img", { name: "Changed by this task" })).toBeInTheDocument();
    expect(screen.queryByText("MenuService.cs")).toBeNull();
    fireEvent.mouseDown(screen.getByText("OrdersController.cs"));
    expect(screen.getByText("not changed by this task")).toBeInTheDocument();
  });

  it("opens the report in the editor with whole paths, named after the ticket", async () => {
    const detail = lateOrders();
    show(detail);
    const factory = tableForTwo();
    const cards = factory.cards.map((c) => (c.id === LATE ? detail.card : c));
    act(() => useFactory.setState({ factory: { ...factory, cards } }));
    open();
    fireEvent.contextMenu(await screen.findByText("OrderService.cs", { selector: "[role=treeitem] *" }));
    const { useContextMenuStore } = await import("@/ui");
    const items = useContextMenuStore.getState().menu!.items;
    const item = items.find((i) => "label" in i && i.label === "Show in Editor") as { run: () => void };
    await act(async () => item.run());
    await waitFor(() => expect(world.openFile).toHaveBeenCalled());
    const [id, given] = world.run.mock.calls[0] as unknown as [
      string,
      { name: string; data: FactoryCoverage["suite"] },
    ];
    expect(id).toBe("coverage.showSuite");
    expect(given.name).toMatch(/^CRT-733 [A-Z]$/);
    expect(given.data.files.map((f) => f.path)).toContain(`${WORKTREE}/${ORDER_SERVICE}`);
    expect(world.openFile).toHaveBeenCalledWith(`${WORKTREE}/${ORDER_SERVICE}`, {
      selection: { line: 57, col: 0 },
      focus: true,
    });
  });

  it("says so when no report was left", async () => {
    world.coverage = null;
    show();
    open();
    expect(await screen.findByText("No coverage was recorded")).toBeInTheDocument();
  });
});
