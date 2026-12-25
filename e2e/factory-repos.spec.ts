/** Work in several repositories: the board and its filter, the menu of a card, the title bar and the menu of places. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, scene: string, width = 1440) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${scene}: ${e.stack ?? e.message}`));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?factory=${scene}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const card = (page: Page, id: number) => page.locator(`[data-card="${id}"]`);
const filter = (page: Page) => page.locator("[data-repository-filter]");
const row = (page: Page, name: RegExp) => page.getByRole("menuitemcheckbox", { name });
const mark = (page: Page) => page.locator("header").first().locator("[data-place-repository]");
const places = (page: Page) => page.getByRole("menu", { name: "Where Build and Run work" });

for (const scene of ["ReposBoard", "ReposBoardDark"])
  for (const width of [1440, 900])
    test(`${scene} keeps every card whole (${width} px)`, async ({ page }) => {
      const done = await open(page, scene, width);
      await page.keyboard.press("Escape");
      await expect(card(page, 58).locator("[data-repository=payments]")).toBeAttached();
      await expect(card(page, 47)).toContainText("Waits for CRT-733");
      await expect(card(page, 52).locator("[data-repository]")).toHaveCount(0);
      const wide = await page
        .locator("[data-card]")
        .evaluateAll((all) =>
          all.filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.getAttribute("data-card")),
        );
      expect(wide).toEqual([]);
      // One with a repository is as high as any other.
      const [there, home] = await Promise.all([card(page, 58).boundingBox(), card(page, 49).boundingBox()]);
      expect(there!.height).toBe(home!.height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      done();
    });

test("filters the board to one repository and shows all again, by keyboard", async ({ page }) => {
  const done = await open(page, "ReposBoard");
  await expect(row(page, /^Every Repository/)).toBeChecked();
  await expect(row(page, /^orders/)).toContainText("8");
  await expect(row(page, /^payments/)).toContainText("1");
  await row(page, /^payments/).click();
  await expect(page.locator("[data-card]")).toHaveCount(1);
  await expect(card(page, 58)).toBeVisible();
  await expect(filter(page)).toHaveAccessibleName("Repository: payments");
  await expect(filter(page)).toBeFocused();

  await page.keyboard.press("Enter");
  await row(page, /^Every Repository/).press("Enter");
  await expect(card(page, 49)).toBeVisible();
  await expect(filter(page)).toHaveAccessibleName("Filter by Repository");
  done();
});

test("gives a task to another repository from its menu, and takes it back", async ({ page }) => {
  const done = await open(page, "ReposBoard");
  await page.keyboard.press("Escape");
  await card(page, 53).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Repository", exact: true }).hover();
  await row(page, /^payments/).click();
  await expect(card(page, 53).locator("[data-repository=payments]")).toBeVisible();
  await expect(page.getByText("#53 is in payments now.").first()).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(card(page, 53).locator("[data-repository]")).toHaveCount(0);
  done();
});

for (const scene of ["ReposPlace", "ReposPlaceLight"])
  for (const width of [1440, 900])
    test(`${scene} says the repository in the title bar and groups the places (${width} px)`, async ({ page }) => {
      const done = await open(page, scene, width);
      await expect(places(page).locator("[data-place-group]")).toHaveCount(3);
      await expect(places(page).locator('[data-place-group="payments"]')).toContainText("CRT-840");
      await expect(places(page)).toContainText("now payments, CRT-840");
      const menu = (await places(page).boundingBox())!;
      expect(menu.x).toBeGreaterThanOrEqual(0);
      expect(menu.x + menu.width).toBeLessThanOrEqual(width);
      await page.keyboard.press("Escape");
      await expect(mark(page)).toBeVisible();
      await expect(mark(page)).toHaveAttribute(
        "data-tooltip",
        /^You are in payments\.worktrees\/CRT-840\. The window is still \S+$/,
      );
      const header = page.locator("header").first();
      expect(await header.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
      if (width === 1440) await expect(mark(page)).toHaveText("payments");
      done();
    });

test("has none of it with home alone", async ({ page }) => {
  const done = await open(page, "Main");
  await expect(card(page, 47)).toContainText("After #52");
  await expect(filter(page)).toHaveCount(0);
  await expect(mark(page)).toHaveCount(0);
  await expect(page.locator("[data-card] [data-repository]")).toHaveCount(0);
  done();
});
