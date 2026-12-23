/** The Checks view of a task: the test that failed, running it again, and what the tests ran of the change. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  const view = page.locator("[data-factory-checks]");
  await expect(view).toBeVisible();
  return { view, done: () => expect(errors, "uncaught page errors").toEqual([]) };
}

test("the test that failed is shown first, with its values, its code and a link to the line", async ({ page }) => {
  const { view, done } = await open(page, "Checks");
  await expect(view.getByText("8 passed, 1 failed")).toBeVisible();
  await expect(view.getByRole("treeitem").first()).toContainText("An order at closing time is refused");
  await expect(view.getByRole("definition").filter({ hasText: '"Shop is closed"' })).toBeVisible();
  await expect(view.locator("[data-line='17']")).toContainText('expect(result.reason).toBe("Shop is closed")');
  await view.getByRole("button", { name: "src/orders/placeOrder.ts:15:10" }).click();
  // The file's editor: the Lead's message box is an editor too.
  const editor = page.locator(".cm-editor[data-language]:visible");
  await expect(editor).toContainText("return accept(order, now);");
  await expect(editor.locator(".cm-activeLine")).toContainText("return accept(order, now);");
  done();
});

test("the list is walked with the keyboard", async ({ page }) => {
  const { view, done } = await open(page, "Checks");
  const heading = view.getByRole("heading", { level: 2 });
  await view.getByRole("treeitem").first().click();
  await expect(heading).toHaveText("An order at closing time is refused");
  await page.keyboard.press("ArrowDown");
  await expect(heading).toHaveText("refuses an order at closing time");
  await page.keyboard.press("ArrowDown");
  await expect(heading).toHaveText("An order during opening hours is accepted");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(heading).toHaveText("accepts an order when the shop is open");
  // Jump to Source from the row.
  await page.keyboard.press("F4");
  await expect(page.locator(".cm-editor:visible .cm-activeLine")).toContainText(
    "accepts an order when the shop is open",
  );
  done();
});

test("Run Again asks the Tester, and the results wait for the new run", async ({ page }) => {
  const { view, done } = await open(page, "Checks");
  await view.getByRole("button", { name: "Run Again" }).click();
  await expect(page.getByText("The Tester runs them again in the task’s worktree").first()).toBeVisible();
  await expect(view.getByText("8 passed, 1 failed")).toHaveCount(0);
  await expect(view.getByText("It has not run on the newest candidate yet")).toBeVisible();
  done();
});

test("a line no test runs opens in the changes", async ({ page }) => {
  const { view, done } = await open(page, "Coverage");
  await expect(view.getByText("87% of changed lines, 1 branch missed")).toBeVisible();
  await expect(view.locator("[data-file='src/orders/placeOrder.ts']")).toContainText("75% (3/4)");
  await expect(view.locator("[data-line='10']")).toHaveAttribute("data-mark", "uncovered");
  await view.getByRole("button", { name: "Line 10", exact: true }).click();
  await expect(view).toHaveCount(0);
  // The changes are a view of the task's own tab.
  await expect(page.locator("[data-factory-task]")).toHaveAttribute("data-view", "changes");
  await expect(page.getByText('return refuse("Not open yet", shop.opensAt);').first()).toBeVisible();
  done();
});

test("Show in Editor gives the report to the Coverage tool window", async ({ page }) => {
  const { view, done } = await open(page, "Coverage");
  await view.getByRole("button", { name: "Show in Editor" }).click();
  await expect(page.getByRole("tree", { name: "Coverage" })).toBeVisible();
  await expect(page.locator(".cm-editor:visible")).toContainText("export function placeOrder");
  done();
});

// In both themes; each screen is a page load of its own.
for (const screen of ["Checks", "ChecksDark", "Coverage", "CoverageDark"])
  test(`${screen} keeps to a narrow page`, async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 640 });
    const { view, done } = await open(page, screen);
    expect(await view.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    done();
  });
