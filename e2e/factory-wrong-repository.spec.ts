/** Software Factory: a task that belongs in another repository, found halfway and answered on its page. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const THEMES = ["dark", "light"] as const;

async function open(page: Page, screen: string, width = 1440, theme?: (typeof THEMES)[number]) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  if (theme) await page.evaluate((to) => (document.documentElement.dataset.theme = to), theme);
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const ask = (page: Page) => page.getByRole("region", { name: "In the wrong repository" });
const button = (page: Page, name: string) => ask(page).getByRole("button", { name, exact: true });

for (const theme of THEMES)
  for (const width of [1440, 900])
    test(`the question fits its page, ${theme}, ${width}`, async ({ page }) => {
      const done = await open(page, "ReposWrong", width, theme);
      await expect(ask(page)).toContainText("Written in orders so far: 2 files, +18 −3.");
      const wide = await ask(page).evaluate((el) => {
        const edge = el.getBoundingClientRect().right;
        return [...el.querySelectorAll<HTMLElement>("*")]
          .filter((at) => at.getBoundingClientRect().right > edge + 1)
          .map((at) => `${at.tagName} ${at.className}`);
      });
      expect(wide).toEqual([]);
      done();
    });

test("moved, and taken back with Undo", async ({ page }) => {
  const done = await open(page, "ReposWrong");
  await button(page, "Move It to payments").press("Enter");
  await expect(ask(page)).toBeHidden();
  await expect(page.getByText("Moved to payments by you, 14:31.")).toBeVisible();
  await expect(page.getByText("CRT-846 goes on in payments.")).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect(ask(page)).toBeVisible();
  done();
});

test("it needs both: the brief waits with two repositories", async ({ page }) => {
  const done = await open(page, "ReposWrong");
  await button(page, "It Needs Both").click();
  await expect(ask(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Approve, Make 2 Sub-tasks" }).first()).toBeVisible();
  done();
});

test("stay: the Builder goes on, and nothing is asked any more", async ({ page }) => {
  const done = await open(page, "ReposWrong");
  await button(page, "Stay in orders").click();
  await expect(ask(page)).toBeHidden();
  await expect(page.getByText("CRT-846 goes on in orders.")).toBeVisible();
  done();
});

test("home alone says nothing of it", async ({ page }) => {
  const done = await open(page, "TaskPlanned");
  await expect(ask(page)).toHaveCount(0);
  done();
});
