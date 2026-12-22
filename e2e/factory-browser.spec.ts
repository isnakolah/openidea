/** The Browser view of Work: watching the product run, taking it over, and starting it. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const bar = (page: Page) => page.getByRole("toolbar", { name: "Browser" });
const product = (page: Page) => page.locator("[data-sample-page]");
const width = (page: Page) =>
  product(page)
    .locator("iframe")
    .evaluate((el) => Math.round(el.clientWidth));

test("Take Over makes the Tester wait and Hand Back lets it go on", async ({ page }) => {
  const done = await open(page, "Browser");
  await expect(product(page)).toBeVisible();
  await expect(bar(page).getByRole("status")).toContainText("The Tester is driving");
  await bar(page).getByRole("button", { name: "Take Over" }).focus();
  await page.keyboard.press("Enter");
  await expect(bar(page).getByRole("status")).toContainText("You are driving");
  await expect(page.getByText("You are driving. The Tester waits.")).toBeVisible();
  await expect(bar(page).getByRole("button", { name: "Hand Back" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bar(page).getByRole("status")).toContainText("The Tester is driving");
  done();
});

test("the device menu changes the size of the page", async ({ page }) => {
  const done = await open(page, "Browser");
  expect(await width(page)).toBe(393);
  await bar(page).getByRole("button", { name: "Phone, 393" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Small phone, 320" }).click();
  await expect(bar(page).getByRole("button", { name: "Small phone, 320" })).toBeFocused();
  expect(await width(page)).toBe(320);
  done();
});

test("the toolbar is one Tab stop and the arrows walk it", async ({ page }) => {
  const done = await open(page, "Browser");
  await bar(page).getByRole("button", { name: "#52" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(bar(page).getByRole("button", { name: "Back", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar(page).getByRole("button", { name: "#52" })).toBeFocused();
  done();
});

test("a result is started from the empty view, and another chosen from the menu", async ({ page }) => {
  const done = await open(page, "BrowserEmpty");
  await expect(page.getByText("Nothing is running")).toBeVisible();
  await page.getByRole("button", { name: "Start the Result of #52" }).click();
  await expect(product(page)).toBeVisible();
  await expect(bar(page).getByRole("textbox", { name: "Address" })).toHaveValue("localhost:5173/checkout");

  await bar(page).getByRole("button", { name: "#52" }).click();
  await page.getByRole("menuitem", { name: "Start the Merged Result" }).click();
  await expect(bar(page).getByRole("textbox", { name: "Address" })).toHaveValue("localhost:5174/");
  await bar(page).getByRole("button", { name: "Merged result" }).click();
  await page.getByRole("menu").getByText(/^#52/).click();
  await expect(bar(page).getByRole("textbox", { name: "Address" })).toHaveValue("localhost:5173/checkout");
  done();
});

test("a product that is no web page is pointed to its own tab", async ({ page }) => {
  const done = await open(page, "BrowserGame");
  await expect(page.getByText("This product runs in Game, not in a browser")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  done();
});
