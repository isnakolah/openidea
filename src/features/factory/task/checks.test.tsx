import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FactoryCoverage, TaskDetail } from "@/platform/ipc";
import { provideRecordedTests } from "@/workbench/contributions";
import { CLOSED, closedShop, covered, failedRun, RULE_TEST } from "../sample/checks";
import { tableForTwo } from "../sample/table";
import { ROOT } from "../sample/task-files";
import { useFactory } from "../store";
import { useChecksView } from "./checksActions";
import { ChecksPage } from "./ChecksPage";
import { recordedRun } from "./recordedRun.fixture";

const SOURCE = Array.from({ length: 24 }, (_, i) =>
  i === 13 ? 'it("refuses an order at closing time", () => {' : `  code of line ${i + 1};`,
).join("\n");

const world = vi.hoisted(() => ({
  run: vi.fn(async () => true),
  openFile: vi.fn(async () => {}),
  openSubView: vi.fn(async () => {}),
  at: null as { check?: string } | null,
  coverage: null as unknown,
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
      text: digest === "closed-run" ? failedRun : `<svg xmlns="http://www.w3.org/2000/svg"/>`,
      base64: null,
      path: digest,
    }),
    readFile: async (path: string) => {
      if (path.startsWith(`${ROOT}/src/`)) return SOURCE;
      throw new Error("no such file");
    },
    coverage: async () => world.coverage,
  }),
}));

const show = (detail: TaskDetail = closedShop()) => {
  useFactory.setState({ factory: tableForTwo(), openTask: CLOSED, details: new Map([[CLOSED, detail]]) });
  return render(<ChecksPage detail={detail} />);
};

beforeEach(() => {
  vi.clearAllMocks();
  world.at = null;
  world.coverage = covered() satisfies FactoryCoverage;
  useChecksView.setState({ mode: "tests", passed: true });
  return provideRecordedTests({
    read: () => recordedRun(),
    links: (line) => {
      const start = line.indexOf("src/orders/placeOrder.ts");
      return start < 0
        ? []
        : [
            {
              start,
              end: line.length,
              location: { path: "src/orders/placeOrder.ts", line: 15, col: 10, resolve: "path" as const },
            },
          ];
    },
    open: async () => {},
  });
});

describe("the tests of a task", () => {
  it("lists each check with its test and who ran it, the failed one first", async () => {
    show();
    const tree = await screen.findByRole("tree", { name: "Tests" });
    await within(tree).findByText("src/menu/menu.test.ts");
    const rows = within(tree).getAllByRole("treeitem");
    expect(rows[0]).toHaveTextContent("An order at closing time is refused");
    expect(rows[0]).toHaveTextContent(`${RULE_TEST} › refuses an order at closing time`);
    expect(rows[0]).toHaveTextContent("Tester 1 14:36");
    expect(rows[1]).toHaveTextContent("refuses an order at closing time");
    expect(screen.getByText("8 passed, 1 failed")).toBeInTheDocument();
  });

  it("shows the failure: both values, the line, the code and what the Tester wrote", async () => {
    show();
    expect(await screen.findByText('"Shop is closed"')).toBeInTheDocument();
    expect(screen.getByText("undefined")).toBeInTheDocument();
    expect(screen.getByText(/^At exactly 22:00 the order is accepted/)).toBeInTheDocument();
    expect(screen.getByText("At 22:00 the guest is told that the shop is closed.")).toBeInTheDocument();
    expect(screen.getByText("The product is wrong")).toBeInTheDocument();
    const code = screen.getByRole("group", { name: "The code of the test" });
    expect(code.querySelector("[data-line='14']")).not.toBeNull();
    expect(code.querySelector("[data-line='17']")).toHaveTextContent("code of line 17");
  });

  it("opens the file a line of the stack names", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "src/orders/placeOrder.ts:15:10" }));
    await waitFor(() =>
      expect(world.openFile).toHaveBeenCalledWith(`${ROOT}/src/orders/placeOrder.ts`, {
        selection: { line: 14, col: 9 },
        focus: true,
      }),
    );
  });

  it("debugs the test where it stands in the task's checkout", async () => {
    show();
    const debug = await screen.findByRole("button", { name: "Debug This Test" });
    await waitFor(() => expect(debug).toBeEnabled());
    fireEvent.click(debug);
    expect(world.run).toHaveBeenCalledWith("factory.checks.debug", {
      task: CLOSED,
      path: `${ROOT}/${RULE_TEST}`,
      line: 16,
    });
  });

  it("runs all of them again, or the failed ones, while that is possible", () => {
    const { unmount } = show();
    fireEvent.click(screen.getByRole("button", { name: "Run Again" }));
    fireEvent.click(screen.getByRole("button", { name: "Rerun Failed Tests" }));
    expect(world.run.mock.calls).toEqual([
      ["factory.checks.rerun", { task: CLOSED }],
      ["factory.checks.rerunFailed", { task: CLOSED }],
    ]);
    unmount();
    const detail = closedShop();
    show({ ...detail, card: { ...detail.card, state: "done" } });
    expect(screen.getByRole("button", { name: "Run Again" })).toBeDisabled();
  });

  it("shows the check it was opened from, with its picture", async () => {
    world.at = { check: "check-4" };
    show();
    expect(await screen.findByRole("heading", { name: /^The guest sees when/ })).toBeInTheDocument();
    expect(await screen.findByRole("img", { name: "The notice at 375 px" })).toBeInTheDocument();
  });

  it("leaves out what passed", async () => {
    show();
    await screen.findByText("src/menu/menu.test.ts");
    fireEvent.click(screen.getByRole("button", { name: "Show Passed" }));
    expect(screen.queryByText("src/menu/menu.test.ts")).toBeNull();
    expect(screen.getAllByRole("treeitem")).toHaveLength(2);
  });
});

describe("the coverage of a task", () => {
  const open = () => act(() => useChecksView.setState({ mode: "coverage" }));

  it("says how much of the change ran and goes to a line that did not", async () => {
    show();
    open();
    expect(await screen.findByText("87% of changed lines, 1 branch missed")).toBeInTheDocument();
    expect(screen.getByText("whole project 85%")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Line 10" }));
    expect(world.openSubView).toHaveBeenCalledWith(CLOSED, "changes", { path: "src/orders/placeOrder.ts", line: 10 });
  });

  it("opens the report in the editor with whole paths", async () => {
    show();
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Show in Editor" }));
    await waitFor(() => expect(world.openFile).toHaveBeenCalled());
    const [id, given] = world.run.mock.calls[0] as unknown as [string, { data: FactoryCoverage["suite"] }];
    expect(id).toBe("coverage.showSuite");
    expect(given.data.files.map((f) => f.path)).toContain(`${ROOT}/src/orders/placeOrder.ts`);
    expect(world.openFile).toHaveBeenCalledWith(`${ROOT}/src/orders/placeOrder.ts`, {
      selection: { line: 8, col: 0 },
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
