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
  await expect(view.getByText("311 passed, 1 failed")).toBeVisible();
  await expect(view.getByRole("treeitem", { selected: true })).toContainText("Refuses_an_order_at_closing_time");
  await expect(view.getByRole("definition").filter({ hasText: '"Shop is closed"' })).toBeVisible();
  await expect(view.locator("[data-line='103']")).toContainText('Assert.Equal("Shop is closed", result.Reason);');
  await view.getByRole("button", { name: "OrderServiceShould.cs:103" }).click();
  // In the file’s own tab: the Lead’s message box is an editor too.
  const editor = page.getByRole("tabpanel", { name: "OrderServiceShould.cs" }).locator(".cm-editor");
  await expect(editor.locator(".cm-activeLine")).toContainText('Assert.Equal("Shop is closed", result.Reason);');
  done();
});

test("the list is walked with the keyboard", async ({ page }) => {
  const { view, done } = await open(page, "Checks");
  const heading = view.getByRole("heading", { level: 2 });
  await view.getByRole("treeitem").first().click();
  await expect(heading).toHaveText("OrderServiceShould");
  await page.keyboard.press("ArrowDown");
  await expect(heading).toHaveText("Accepts_an_order_when_open");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown");
  // The row that holds the rest leaves the test before it on show until it is opened.
  await expect(view.getByRole("treeitem", { selected: true })).toContainText("10 more");
  await expect(heading).toHaveText("Refuses_an_order_when_away");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(heading).toHaveText("Keep_the_time_an_order_was_accepted");
  await view.getByRole("treeitem").filter({ hasText: "Refuses_an_order_at_closing_time" }).click();
  // Jump to Source from the row.
  await page.keyboard.press("F4");
  const editor = page.getByRole("tabpanel", { name: "OrderServiceShould.cs" }).locator(".cm-editor");
  await expect(editor.locator(".cm-activeLine")).toContainText('Assert.Equal("Shop is closed", result.Reason);');
  done();
});

test("Rerun asks the Tester, and the results wait for the new run", async ({ page }) => {
  const { view, done } = await open(page, "Checks");
  await view.getByRole("button", { name: "Rerun", exact: true }).click();
  await expect(page.getByText("The Tester runs them again in the task’s worktree.").first()).toBeVisible();
  await expect(view.getByText("311 passed, 1 failed")).toHaveCount(0);
  await expect(view.getByText("It has not run on the newest candidate yet")).toBeVisible();
  done();
});

test("a branch no test takes opens in the changes", async ({ page }) => {
  const { view, done } = await open(page, "Checks");
  await view.getByRole("button", { name: /^Coverage/ }).click();
  await expect(view.getByText("100% of changed lines, 1 branch missed")).toBeVisible();
  await expect(view.locator("[data-file='src/Orders/OrderService.cs']")).toContainText("95% (41/43)");
  await expect(view.locator("[data-line='58']")).toHaveAttribute("data-mark", "partial");
  await view.getByRole("button", { name: "Line 58", exact: true }).click();
  await expect(view).toHaveCount(0);
  // The changes are a view of the task's own tab.
  await expect(page.locator("[data-factory-task]")).toHaveAttribute("data-view", "changes");
  await expect(page.getByText("if (now > shop.ClosesAt)").first()).toBeVisible();
  done();
});

test("Show in Editor gives the report to the Coverage tool window", async ({ page }) => {
  const { view, done } = await open(page, "Coverage");
  await view.getByRole("treeitem").filter({ hasText: "OrderService.cs" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Show in Editor" }).click();
  await expect(page.getByRole("tree", { name: "Coverage" }).last()).toBeVisible();
  const editor = page.getByRole("tabpanel", { name: "OrderService.cs" }).locator(".cm-editor");
  await expect(editor).toContainText("public Result<Order> Place");
  done();
});

test("nothing of the run lies over something else at any width", async ({ page }) => {
  const { view, done } = await open(page, "Checks");
  await expect(view.getByRole("button", { name: "Debug" })).toBeVisible();
  for (const width of [1440, 1100, 900, 820, 700]) {
    await page.setViewportSize({ width, height: 500 });
    const overlaps = await view.getByRole("heading", { level: 2 }).evaluate((h2) => {
      const parts = [...h2.closest("header")!.parentElement!.children].map((el) => {
        const boxes = [el, ...el.querySelectorAll("*")].map((e) => e.getBoundingClientRect());
        return { top: el.getBoundingClientRect().top, bottom: Math.max(...boxes.map((b) => b.bottom)) };
      });
      return parts.slice(1).filter((p, i) => p.top < parts[i]!.bottom - 1).length;
    });
    expect(overlaps, `parts over the next one at ${width}`).toBe(0);
  }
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
