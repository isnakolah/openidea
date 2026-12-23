/** The checks of #52 as its Tester ran them: `/?factory=Checks` has the test that failed, `/?factory=Coverage` what they ran. */
import type { FactoryCoverage, FileCoverage, LineCoverage, TaskCheck, TaskDetail } from "@/platform/ipc";
import { useChecksView } from "../task/checksActions";
import { parsePatch, type PatchFile } from "../task/patch";
import { openTaskSubView } from "../task/taskViews";
import { ORDER_SERVICE, ORDER_TESTS, orderPatch, orderPatches } from "./changes";
import { at } from "./people";
import type { Scene, Scenes } from "./current";
import { taskPageScenes } from "./scenes/taskPage";
import { LATE_TREE, putFiles } from "./task-files";
import { proof } from "./task-parts";

export const LATE = 52;
export const WORKTREE = LATE_TREE;
const COMMAND = 'dotnet test --logger "console;verbosity=normal" --collect "XPlat Code Coverage"';
const CLASS = "Acme.Orders.Tests.OrderServiceShould";

const textOf = (file: PatchFile) =>
  `${file.hunks
    .flatMap((h) => h.lines)
    .filter((l) => l.kind !== "removed")
    .map((l) => l.text)
    .join("\n")}\n`;
export const filesOfPatch = (patch: string): Record<string, string> =>
  Object.fromEntries(parsePatch(patch).map((f) => [f.path, textOf(f)]));

const ORDER_TEST_TIMES: [name: string, ms: number][] = [
  ["Accepts_an_order_when_open", 12],
  ["Refuses_an_order_after_closing", 3],
  ["Refuses_an_order_at_closing_time", 4],
  ["Refuses_an_order_when_away", 2],
  ["Keep_the_time_an_order_was_accepted", 2],
  ["Take_back_an_order_before_it_is_made", 3],
  ["Leave_an_order_that_is_ready", 2],
  ["List_the_oldest_order_first", 5],
  ["Say_why_an_order_cannot_be_taken_back", 2],
  ["Add_up_the_lines_of_an_order", 1],
  ["Take_off_the_discount_of_the_shop", 1],
  ["Give_each_order_its_own_number", 2],
  ["Keep_the_note_of_a_guest", 1],
  ["Mark_an_order_as_ready", 2],
];

/** The other classes of the project, with how many tests each has. */
const OTHERS: [name: string, tests: number][] = [
  ["ShopShould", 9],
  ["MenuServiceShould", 22],
  ["BookingServiceShould", 31],
  ["CheckoutShould", 18],
  ...([
    ["AddressShould", 6],
    ["AllergenListShould", 9],
    ["BasketShould", 14],
    ["CardPaymentShould", 16],
    ["ClockShould", 3],
    ["CourseShould", 5],
    ["CurrencyShould", 7],
    ["DepositRulesShould", 11],
    ["DiscountShould", 8],
    ["DishPhotoShould", 6],
    ["DishShould", 10],
    ["FloorPlanShould", 12],
    ["GuestShould", 5],
    ["HolidayShould", 4],
    ["InvoiceShould", 9],
    ["KitchenQueueShould", 13],
    ["MoneyShould", 11],
    ["NoShowShould", 5],
    ["OpeningHoursShould", 12],
    ["PhoneNumberShould", 6],
    ["PrinterShould", 4],
    ["ReceiptShould", 8],
    ["RefundShould", 7],
    ["ReminderShould", 5],
    ["StaffShould", 6],
    ["TableShould", 9],
    ["TipShould", 4],
    ["WaitingListShould", 3],
  ] as [string, number][]),
];
const DOES = ["Keep", "Refuse", "Show", "Find", "Count", "Change", "Remove", "Copy"];
const WHAT = ["an_empty_name", "the_last_one", "a_second_one", "one_that_is_gone"];

const passedLine = (name: string, ms: number) => `  Passed ${name} [${ms} ms]`;

const failure = [
  `  Failed ${CLASS}.Refuses_an_order_at_closing_time [4 ms]`,
  "  Error Message:",
  "   Assert.Equal() Failure: values differ",
  'Expected: "Shop is closed"',
  "Actual:   null",
  "  Stack Trace:",
  `     at ${CLASS}.Refuses_an_order_at_closing_time() in ${WORKTREE}/${ORDER_TESTS}:line 103`,
  "   at System.Reflection.MethodBaseInvoker.InvokeWithNoArgs(Object obj, BindingFlags invokeAttr)",
];

/** What `dotnet test` printed: 312 tests, one of them failed in the first try. */
export function orderRun(failed: boolean): string {
  const orders = ORDER_TEST_TIMES.flatMap(([name, ms]) =>
    failed && name === "Refuses_an_order_at_closing_time" ? failure : [passedLine(`${CLASS}.${name}`, ms)],
  );
  const others = OTHERS.flatMap(([name, tests]) =>
    Array.from({ length: tests }, (_, i) =>
      passedLine(`Acme.Tests.${name}.${DOES[i % DOES.length]}_${WHAT[Math.floor(i / DOES.length)]}`, 1 + (i % 5)),
    ),
  );
  return `Command: ${COMMAND}
Commit: ${failed ? "2b90f3c" : "7c1e04d"}
Result: exit code ${failed ? 1 : 0}
Time: 4.2 s

Test run for ${WORKTREE}/tests/bin/Debug/net10.0/Acme.Tests.dll (.NETCoreApp,Version=v10.0)
A total of 1 test files matched the specified pattern.
${[...orders, ...others].join("\n")}

Test Run ${failed ? "Failed" : "Successful"}.
Total tests: 312
     Passed: ${failed ? 311 : 312}
${failed ? "     Failed: 1\n" : ""} Total time: 4.2000 Seconds
`;
}

/** `[line, hits, branches, taken]`, the line as the editor numbers it. */
const lines = (of: readonly (readonly [number, number, number?, number?])[]): LineCoverage[] =>
  of.map(([line, hits, branchesTotal = 0, branchesCovered = 0]) => ({
    line: line - 1,
    hits,
    branchesTotal,
    branchesCovered,
  }));

const measured = (
  path: string,
  [linesCovered, linesTotal]: [number, number],
  [branchesCovered, branchesTotal]: [number, number],
  at: LineCoverage[] = [],
): FileCoverage => ({ path, lines: at, linesTotal, linesCovered, branchesTotal, branchesCovered });

/** What the run covered of the project and of the change. */
export const orderCoverageOf = (failed: boolean): FactoryCoverage => ({
  suite: {
    runner: "dotnet",
    hasBranches: true,
    files: [
      measured(
        ORDER_SERVICE,
        [failed ? 41 : 42, 43],
        [failed ? 9 : 10, 10],
        lines([
          [56, 9],
          [57, 9],
          [58, 9, 2, failed ? 1 : 2],
          [59, 2],
          [60, 7, 2, 2],
          [61, 1],
          [63, 6],
        ]),
      ),
      measured("src/Orders/OrdersController.cs", [62, 68], [10, 12]),
      measured("src/Orders/Kitchen/KitchenQueue.cs", [108, 116], [31, 36]),
      measured("src/Shops/Shop.cs", [24, 25], [2, 2]),
      measured("src/Shops/Hours/OpeningHours.cs", [94, 106], [20, 25]),
      measured("src/Menu/MenuService.cs", [180, 214], [52, 70]),
      measured("src/Menu/DishPhotos.cs", [130, 155], [36, 52]),
      measured("src/Bookings/BookingService.cs", [255, 297], [70, 88]),
      measured("src/Bookings/TablePlan.cs", [200, 232], [50, 66]),
      measured("src/Payments/CardPayments.cs", [819, 943], [121, 148]),
    ],
  },
  changed: parsePatch(orderPatch).map((f) => ({
    path: f.path,
    lines: f.hunks.flatMap((h) => h.lines.filter((l) => l.kind === "added").map((l) => l.after! - 1)),
  })),
  folder: "",
  by: "Tester-1",
  atMs: at(failed ? "14:36" : "14:51"),
});

const TESTED = ["Refuses_an_order_after_closing", "Refuses_an_order_at_closing_time", "Accepts_an_order_when_open"];

/** The checks of the task with the tests that prove them, as they stood after its first or its second try. */
function tested(detail: TaskDetail, failed: boolean): TaskDetail {
  const run = proof("orders-run", "log", COMMAND, `exit code ${failed ? 1 : 0}, 4.2 s`);
  const checks = detail.checks.map((check, i): TaskCheck => {
    const test = `OrderServiceShould.${TESTED[i]}`;
    if (check.state === "notRun") return { ...check, test };
    return {
      ...check,
      test,
      note: null,
      expected: null,
      by: "Tester-1",
      atMs: at(failed ? "14:36" : "14:51"),
      proof: [run],
    };
  });
  // The Tester is still at the third check when the first try has one that failed.
  const candidates = detail.candidates.map((c) => (failed ? { ...c, state: "testing" as const } : c));
  return { ...detail, checks, candidates };
}

const task = (name: string): Scene => taskPageScenes[name]!();
/** #52 after its first try (`failed`), or in review after the second. */
export const lateOrders = (failed = true): TaskDetail =>
  tested(task(failed ? "TaskFailed" : "Task").tasks![LATE]!, failed);

function scene(mode: "tests" | "coverage", dark: boolean): Scene {
  const failed = mode === "tests";
  const base = task(failed ? "TaskFailed" : "Task");
  const letter = failed ? "A" : "B";
  return {
    ...base,
    tasks: { ...base.tasks, [LATE]: tested(base.tasks![LATE]!, failed) },
    texts: { ...base.texts, "orders-run": orderRun(failed) },
    coverage: { [`${LATE}:${letter}`]: orderCoverageOf(failed) },
    dark,
    open: async () => {
      putFiles(filesOfPatch(orderPatches[`${LATE}:${letter}`]!), WORKTREE);
      await base.open?.();
      useChecksView.setState({ mode, passed: true });
      await openTaskSubView(LATE, "checks");
    },
  };
}

export const checksScenes: Scenes = {
  Checks: () => scene("tests", false),
  ChecksDark: () => scene("tests", true),
  Coverage: () => scene("coverage", false),
  CoverageDark: () => scene("coverage", true),
};
