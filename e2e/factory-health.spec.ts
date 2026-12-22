/** Health of the software factory: what is suggested, agreed to, put off and counted. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Health", level: 1 })).toBeVisible();
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const part = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const row = (page: Page, name: string) => page.getByRole("article", { name, exact: true });

test("a suggestion is agreed to and stands in effect, and Undo brings it back", async ({ page }) => {
  const done = await open(page, "Health");
  await expect(part(page, "The Lead suggests").getByRole("article")).toHaveCount(3);
  await row(page, "Sent back for the same reason").getByRole("button", { name: "Add the Check" }).click();
  await expect(part(page, "The Lead suggests").getByRole("article")).toHaveCount(2);
  const rule = part(page, "In effect, and what it changed").getByRole("article").first();
  await expect(rule).toContainText("Tested at each edge of a range it changes");
  await expect(rule).toContainText("4 of 9");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(row(page, "Sent back for the same reason")).toBeVisible();
  done();
});

test("Show the Tasks lists them and hides them again", async ({ page }) => {
  const done = await open(page, "Health");
  const permission = row(page, "Asks you for the same permission");
  await permission.getByRole("button", { name: "Show the Tasks" }).click();
  const task = permission.getByRole("button", { name: "#49 Waiting list for full evenings" });
  await expect(task).toBeVisible();
  await permission.getByRole("button", { name: "Show the Tasks" }).click();
  await expect(task).toHaveCount(0);
  done();
});

test("what is put off waits below and comes back, from the keyboard", async ({ page }) => {
  const done = await open(page, "Health");
  const wait = row(page, "Finished work waits for a Tester");
  await wait.getByRole("button", { name: "Not Now" }).press("Enter");
  await expect(part(page, "Put off").getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "The Lead suggests" })).toBeFocused();
  await part(page, "Put off").getByRole("button", { name: "Bring Back" }).press("Enter");
  await expect(part(page, "Put off")).toHaveCount(0);
  await expect(part(page, "The Lead suggests").getByRole("article")).toHaveCount(3);
  done();
});

test("the numbers are read for another time", async ({ page }) => {
  const done = await open(page, "HealthApplied");
  await expect(part(page, "The Lead suggests").getByRole("article")).toHaveCount(1);
  const range = page.getByRole("button", { name: /^This week/ });
  await range.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menu").getByText("Last Four Weeks", { exact: true }).click();
  await expect(page.getByRole("button", { name: /^Last four weeks/ })).toBeVisible();
  done();
});

test("Health fits a narrow window", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  const done = await open(page, "Health");
  const wide = await page
    .getByRole("heading", { name: "Health", level: 1 })
    .evaluate((h) => {
      const scroller = h.closest("header")!.parentElement!.parentElement!;
      return scroller.scrollWidth > scroller.clientWidth;
    });
  expect(wide).toBe(false);
  done();
});
