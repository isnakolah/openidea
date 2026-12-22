/** The run of the sample's closed shop as the Run feature reads it. */
import type { RecordedRun, RecordedTest } from "@/workbench/contributions";
import { RULE_TEST } from "../sample/checks";

const test = (path: string[], durationMs: number, over: Partial<RecordedTest> = {}): RecordedTest => ({
  id: path.join("\u0000"),
  name: path.at(-1)!,
  path,
  status: "passed",
  durationMs,
  children: [],
  output: [],
  comparison: null,
  location: null,
  ...over,
});

const file = (path: string, tests: [name: string, ms: number, over?: Partial<RecordedTest>][]): RecordedTest => {
  const children = tests.map(([name, ms, over]) => test([path, name], ms, over));
  return test([path], 20, { children, status: children.some((c) => c.status === "failed") ? "failed" : "passed" });
};

export const recordedRun = (): RecordedRun => ({
  tests: [
    file(RULE_TEST, [
      ["accepts an order when the shop is open", 12],
      [
        "refuses an order at closing time",
        4,
        {
          status: "failed",
          output: ["AssertionError: expected undefined to be 'Shop is closed'", " ❯ src/orders/placeOrder.ts:15:10"],
          comparison: { expected: '"Shop is closed"', actual: "undefined" },
          location: { path: RULE_TEST, line: 17, col: 25, resolve: "path" },
        },
      ],
      ["refuses an order after closing", 3],
      ["refuses an order when the shop is away", 2],
    ]),
    file("src/checkout/ClosedNotice.test.tsx", [
      ["says when the shop opens again", 6],
      ["shows nothing while the shop is open", 3],
    ]),
    file("src/menu/menu.test.ts", [
      ["lists the dishes by course", 4],
      ["leaves out a dish that is sold out", 2],
      ["shows a price with its currency", 2],
    ]),
  ],
  passed: 8,
  failed: 1,
  skipped: 0,
  durationMs: 4200,
});
