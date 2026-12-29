/** A quick task from one line to what landed: made, seen, changed, kept, dropped and brought back. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const SCREENS =
  "QuickNew QuickNewChecks QuickBoard QuickReady QuickBuildFails QuickSuiteFails QuickLimit QuickKeeping QuickTested QuickKept QuickDropped QuickResult QuickResultChanges QuickResultKeeping QuickResultSuiteFails QuickResultLimit QuickResultNarrow";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const card = (page: Page, id: number) => page.locator(`[data-card="${id}"]`);
const named = (page: Page, id: number) => page.locator(`[data-card="${id}"] > button`);
const dock = (page: Page) => page.getByRole("region", { name: "Needs you" });
const answer = (page: Page, name: string) => dock(page).getByRole("button", { name, exact: true });
const news = (page: Page) => page.locator("[data-status-news]");
/** The window says nothing of what changes while a project opens. */
const settled = (page: Page) => page.waitForTimeout(2500);

for (const screen of SCREENS.split(" "))
  test(`${screen} opens`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    (await open(page, screen))();
  });

test("one line makes a quick task, which is seen, changed and kept", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const done = await open(page, "QuickBoard");
  await settled(page);
  await page.getByRole("button", { name: "New Task" }).click();
  await page.getByRole("textbox", { name: "What do you want?" }).fill("A map under the address");
  await page.keyboard.press("Enter");
  await expect(named(page, 58)).toBeFocused();
  await expect(card(page, 58)).toContainText("Quick");

  await expect(dock(page)).toContainText("A map under the address is ready. Keep it?");
  await answer(page, "See It Running").click();
  await expect(page.getByRole("button", { name: "Which copy runs: #58" })).toBeVisible();
  await expect(page.locator("[data-sample-page]")).toBeVisible();
  await expect(answer(page, "Keep")).toBeFocused();
  await expect(answer(page, "See It Running")).toHaveCount(0);

  await answer(page, "Ask for Changes").click();
  const words = dock(page).getByPlaceholder("Say what should change.");
  await words.fill("Make it smaller");
  await page.keyboard.press("Escape");
  await expect(answer(page, "Ask for Changes")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(words).toHaveValue("Make it smaller");
  await dock(page).getByRole("button", { name: "Send" }).click();
  await expect(dock(page)).toHaveCount(0);

  await answer(page, "Keep").click();
  await expect(page.getByText("The whole suite runs: 211 of 312")).toBeVisible();
  await expect(news(page)).toContainText("A map under the address landed as Version 8.");
  await expect(news(page)).toContainText("312 tests pass.");
  await news(page).getByRole("button", { name: "Restore Version 7" }).click();
  await expect(page.getByRole("dialog")).toContainText("version 7");
  done();
});

test("a dropped task comes back with its question", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const done = await open(page, "QuickReady");
  await settled(page);
  await answer(page, "Drop").click();
  await expect(card(page, 56)).toHaveCount(0);
  await expect(news(page)).toContainText("Opening hours on the home page is dropped.");
  await news(page).getByRole("button", { name: "Undo" }).click();
  await expect(named(page, 56)).toBeFocused();
  await expect(dock(page)).toContainText("Opening hours on the home page is ready. Keep it?");
  done();
});

test("in a narrow window the status bar asks, and leads to the first answer", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 800 });
  const done = await open(page, "QuickResultNarrow");
  await expect(page.locator("[data-sample-page]")).toBeVisible();
  await expect(dock(page)).toHaveCount(0);
  await expect(news(page)).toContainText("Opening hours on the home page is ready.");
  await expect(news(page)).toContainText("Nobody has tested it.");
  await news(page).getByRole("button", { name: "Keep It?" }).click();
  await expect(answer(page, "Keep")).toBeFocused();
  done();
});
