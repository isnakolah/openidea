/** Software Factory: one ticket in several repositories, on the board and on its page. */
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

const card = (page: Page, id: number) => page.locator(`[data-card="${id}"]`);
const list = (page: Page) => page.getByRole("region", { name: "Sub-tasks" });

/** What reaches over the right edge of `selector`. */
const over = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((all) =>
    all.flatMap((el) => {
      const edge = el.getBoundingClientRect().right;
      return [...el.querySelectorAll<HTMLElement>("*")]
        .filter((at) => at.getBoundingClientRect().right > edge + 1)
        .map((at) => `${at.tagName} ${at.className}`);
    }),
  );

for (const theme of THEMES)
  for (const width of [1440, 900]) {
    test(`sub-tasks on their cards, ${theme}, ${width}`, async ({ page }) => {
      const done = await open(page, "BriefSubTasks", width, theme);
      await expect(card(page, 57).getByRole("img", { name: "0 of 3 sub-tasks done" })).toBeVisible();
      await expect(card(page, 61).locator("[data-parent]")).toContainText("CRT-820");
      await expect(card(page, 62)).toContainText("Waits for CRT-831");
      for (const id of [57, 61, 62, 63]) expect(await over(page, `[data-card="${id}"]`)).toEqual([]);
      done();
    });

    test(`sub-tasks on the page of their parent, ${theme}, ${width}`, async ({ page }) => {
      const done = await open(page, "BriefParent", width, theme);
      await expect(list(page).getByRole("button")).toHaveCount(3);
      await expect(list(page)).toContainText("waits for CRT-831");
      expect(await over(page, "[data-sub-tasks]")).toEqual([]);
      done();
    });
  }

test("from the parent to a sub-task and back, by keyboard", async ({ page }) => {
  const done = await open(page, "BriefParent");
  await list(page).getByRole("button").first().focus();
  await page.keyboard.press("Enter");
  const back = page.getByRole("button", { name: /^CRT-820\s*Guests can cancel an order$/ }).first();
  await expect(back).toBeVisible();
  await back.focus();
  await page.keyboard.press("Enter");
  await expect(list(page)).toBeVisible();
  done();
});

test("the mark on a sub-task opens its parent", async ({ page }) => {
  const done = await open(page, "BriefSubTasks");
  await card(page, 61).locator("[data-parent]").click();
  await expect(list(page)).toBeVisible();
  done();
});

test("one repository shows the sub-task there with its parent", async ({ page }) => {
  const done = await open(page, "BriefSubTasks");
  await page.locator("[data-repository-filter]").click();
  await page.getByRole("menuitemcheckbox", { name: /^shared-contracts/ }).click();
  await expect(card(page, 61)).toBeVisible();
  await expect(card(page, 57)).toBeVisible();
  await expect(card(page, 62)).toHaveCount(0);
  done();
});

test("the question about the brief opens from its card", async ({ page }) => {
  const done = await open(page, "BriefCard");
  const question = page.getByRole("dialog", { name: "Three repositories change. Is the brief right?" });
  await expect(question).toBeVisible();
  await expect(question.getByRole("button", { name: "Approve, Make 3 Sub-tasks" })).toBeVisible();
  done();
});
