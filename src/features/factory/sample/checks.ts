/** A task whose checks were run: `/?factory=Checks` has the test that failed, `/?factory=Coverage` what they ran. */
import { executeAction } from "@/platform/actions";
import type { FactoryCoverage, LineCoverage, TaskDetail } from "@/platform/ipc";
import { setNow } from "../shared/format";
import { useChecksView } from "../task/checksActions";
import { openTaskSubView } from "../task/taskViews";
import { at, builder1, busy, lead, team, tester1 } from "./people";
import type { Scene, Scenes } from "./scene";
import { card, tableForTwo } from "./table";
import { placed } from "./task42";
import { putFiles, ROOT } from "./task-files";
import { candidate, checksOf, detailOf, event, proof, say } from "./task-parts";

export const CLOSED = 56;
const BRANCH = "factory/56-closed-shop";
const RULE = "src/orders/placeOrder.ts";
export const RULE_TEST = "src/orders/placeOrder.test.ts";
const NOTICE = "src/checkout/ClosedNotice.tsx";
const NOTICE_TEST = "src/checkout/ClosedNotice.test.tsx";

const files = {
  [RULE]: `import { accept, refuse, type Result } from "./result";
import type { NewOrder, Shop } from "./types";

/** Takes an order while the shop is open; \`now\` is in minutes of its day. */
export function placeOrder(order: NewOrder, shop: Shop, now: number): Result {
  if (now > shop.closesAt) {
    return refuse("Shop is closed");
  }
  if (now < shop.opensAt) {
    return refuse("Not open yet", shop.opensAt);
  }
  if (shop.away) {
    return refuse("Shop is away");
  }
  return accept(order, now);
}
`,
  [RULE_TEST]: `import { expect, it } from "vitest";
import { placeOrder } from "./placeOrder";

const shop = { opensAt: 11 * 60, closesAt: 22 * 60, away: false };
const order = { dish: "Margherita", count: 1 };
const at = (hours: number, minutes = 0) => hours * 60 + minutes;

it("accepts an order when the shop is open", () => {
  const result = placeOrder(order, shop, at(12, 30));

  expect(result.accepted).toBe(true);
});

it("refuses an order at closing time", () => {
  const result = placeOrder(order, shop, at(22));

  expect(result.reason).toBe("Shop is closed");
});

it("refuses an order after closing", () => {
  const result = placeOrder(order, shop, at(22, 30));

  expect(result.reason).toBe("Shop is closed");
});

it("refuses an order when the shop is away", () => {
  const result = placeOrder(order, { ...shop, away: true }, at(12, 30));

  expect(result.reason).toBe("Shop is away");
});
`,
  [NOTICE]: `import { clock } from "../time/clock";

/** Said instead of the Pay button while the shop takes no orders. */
export function ClosedNotice({ opensAt }: { opensAt: number | null }) {
  if (opensAt === null) return null;

  return (
    <p role="status" className="closed">
      The kitchen is closed. You can order again at {clock(opensAt)}.
    </p>
  );
}
`,
  [NOTICE_TEST]: `import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ClosedNotice } from "./ClosedNotice";

it("says when the shop opens again", () => {
  render(<ClosedNotice opensAt={11 * 60} />);

  expect(screen.getByRole("status")).toHaveTextContent("11:00");
});

it("shows nothing while the shop is open", () => {
  render(<ClosedNotice opensAt={null} />);

  expect(screen.queryByRole("status")).toBeNull();
});
`,
};

export const failedRun = `Command: pnpm vitest run --coverage
Commit: 8d31f0c2
Result: exit code 1
Time: 4.2 s

 RUN  v5.0.5 ${ROOT}

 ❯ ${RULE_TEST} (4 tests | 1 failed) 21ms
   ✓ accepts an order when the shop is open 12ms
   × refuses an order at closing time 4ms
   ✓ refuses an order after closing 3ms
   ✓ refuses an order when the shop is away 2ms
 ✓ ${NOTICE_TEST} (2 tests) 9ms
   ✓ says when the shop opens again 6ms
   ✓ shows nothing while the shop is open 3ms
 ✓ src/menu/menu.test.ts (3 tests) 8ms
   ✓ lists the dishes by course 4ms
   ✓ leaves out a dish that is sold out 2ms
   ✓ shows a price with its currency 2ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  ${RULE_TEST} > refuses an order at closing time
AssertionError: expected undefined to be 'Shop is closed' // Object.is equality

- Expected:
"Shop is closed"

+ Received:
undefined

 ❯ ${RULE_TEST}:17:25
 ❯ ${RULE}:15:10

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

 Test Files  1 failed | 2 passed (3)
      Tests  1 failed | 8 passed (9)
   Duration  4.20s (transform 157ms)
`;

const patch = `diff --git a/${RULE} b/${RULE}
--- a/${RULE}
+++ b/${RULE}
@@ -3,6 +3,12 @@
 
 /** Takes an order while the shop is open; \`now\` is in minutes of its day. */
 export function placeOrder(order: NewOrder, shop: Shop, now: number): Result {
+  if (now > shop.closesAt) {
+    return refuse("Shop is closed");
+  }
+  if (now < shop.opensAt) {
+    return refuse("Not open yet", shop.opensAt);
+  }
   if (shop.away) {
     return refuse("Shop is away");
   }
diff --git a/${NOTICE} b/${NOTICE}
new file mode 100644
--- /dev/null
+++ b/${NOTICE}
@@ -0,0 +1,12 @@
${files[NOTICE].trimEnd().replace(/^/gm, "+")}
`;

const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="375" height="120" viewBox="0 0 375 120" font-family="sans-serif">
  <rect width="375" height="120" fill="white"/>
  <rect x="16" y="24" width="343" height="72" rx="8" fill="whitesmoke"/>
  <text x="32" y="56" font-size="15" fill="black">The kitchen is closed.</text>
  <text x="32" y="78" font-size="13" fill="dimgray">You can order again at 11:00.</text>
</svg>`;

/** `[line, hits, branches, taken]`, the line 0-based. */
const lines = (of: readonly (readonly [number, number, number?, number?])[]): LineCoverage[] =>
  of.map(([line, hits, branchesTotal = 0, branchesCovered = 0]) => ({ line, hits, branchesTotal, branchesCovered }));

export const covered = (): FactoryCoverage => ({
  suite: {
    runner: "vitest",
    hasBranches: true,
    files: [
      {
        path: NOTICE,
        lines: lines([
          [3, 2],
          [4, 2, 2, 2],
          [6, 1],
          [7, 1],
        ]),
        linesTotal: 4,
        linesCovered: 4,
        branchesTotal: 2,
        branchesCovered: 2,
      },
      {
        path: "src/menu/menu.ts",
        lines: lines([
          [4, 3],
          [5, 3],
          [9, 0],
        ]),
        linesTotal: 3,
        linesCovered: 2,
        branchesTotal: 0,
        branchesCovered: 0,
      },
      {
        path: RULE,
        lines: lines([
          [5, 4, 2, 2],
          [6, 1],
          [8, 3, 2, 1],
          [9, 0],
          [11, 3, 2, 2],
          [12, 1],
          [14, 2],
        ]),
        linesTotal: 7,
        linesCovered: 6,
        branchesTotal: 6,
        branchesCovered: 5,
      },
    ],
  },
  changed: [
    { path: RULE, lines: [5, 6, 7, 8, 9, 10] },
    { path: RULE_TEST, lines: [13, 14, 15, 16, 17] },
    { path: NOTICE, lines: Array.from({ length: 12 }, (_, i) => i) },
  ],
  folder: "",
  by: "Tester-1",
  atMs: at("14:36"),
});

const run = proof("closed-run", "log", "pnpm vitest run --coverage", "exit code 1, 4.2 s, commit 8d31f0c");
const seen = proof("closed-notice", "screenshot", "The notice at 375 px");
const ran = { by: "Tester-1", atMs: at("14:36"), proof: [run] };

export const closedShop = (): TaskDetail =>
  detailOf(
    card(CLOSED, {
      title: "Take no orders while the shop is closed",
      state: "testing",
      candidate: "A",
      people: ["Tester-1"],
      checksTotal: 4,
      checksPassed: 3,
      checksFailed: 1,
      sinceMs: at("14:31"),
    }),
    {
      goal: "A guest cannot order while the kitchen is closed, and sees when it opens again.",
      checks: checksOf(
        [
          "An order during opening hours is accepted",
          "An order at closing time is refused",
          "A shop that is away takes no orders",
          "The guest sees when the shop opens again",
        ],
        ["passed", "failed", "passed", "passed"],
        "A",
        {
          0: { ...ran, test: `${RULE_TEST} › accepts an order when the shop is open` },
          1: {
            ...ran,
            test: `${RULE_TEST} › refuses an order at closing time`,
            note: "At exactly 22:00 the order is accepted. A minute later it is refused.",
            expected: "At 22:00 the guest is told that the shop is closed.",
            cause: "product",
          },
          2: { ...ran, test: `${RULE_TEST} › refuses an order when the shop is away` },
          3: { ...ran, test: NOTICE_TEST, proof: [run, seen] },
        },
      ),
      people: [
        lead,
        placed(builder1, BRANCH, { state: "idle", task: CLOSED, activity: "handed off" }),
        placed(tester1, BRANCH, busy(CLOSED, "Take no orders while the shop is closed", "14:31")),
      ],
      messages: [
        say("c1", "Builder-1", "14:30", "@Tester Candidate A is ready.", { kind: "handoff", candidate: "A", round: 1 }),
        event("c2", "14:31", "**Moved to Testing**"),
      ],
      candidates: [candidate("A", 1, "8d31f0c2", "Builder-1", "14:30", 4, 52, 0)],
      workspace: { state: "ready", path: ROOT, branch: BRANCH, note: null, running: null },
    },
  );

const scene = (mode: "tests" | "coverage", dark = false): Scene => {
  const base = tableForTwo();
  const detail = closedShop();
  const members = team.map((m) => detail.people.find((p) => p.name === m.name) ?? m);
  return {
    factory: { ...base, cards: [...base.cards, detail.card], members, host: { ...base.host, asOfMs: at("14:38") } },
    tasks: { [CLOSED]: detail },
    texts: { "closed-run": failedRun, "closed-notice": picture, [`${CLOSED}:A`]: patch },
    coverage: { [`${CLOSED}:A`]: covered() },
    dark,
    open: async () => {
      setNow(at("14:38"));
      putFiles(files);
      await executeAction("factory.board.open");
      await executeAction("factory.task.open", { task: CLOSED });
      await openTaskSubView(CLOSED, "checks");
      useChecksView.setState({ mode, passed: true });
    },
  };
};

export const checksScenes: Scenes = {
  Checks: () => scene("tests"),
  ChecksDark: () => scene("tests", true),
  Coverage: () => scene("coverage"),
  CoverageDark: () => scene("coverage", true),
};
