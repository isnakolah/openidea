/** Where following starts: the viewfinder on a card, in menus, on a task's page and on the Team page. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const SCENES = ["FollowStart", "FollowStartLight", "FollowStartTask", "FollowStartTaskLight"] as const;
const LATE = "Refuse orders after closing";

async function open(page: Page, screen: string, width = 1440) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const card = (page: Page, id: number) => page.locator(`[data-card="${id}"]`);
const named = (page: Page, id: number) => page.locator(`[data-card="${id}"] > button`);
const follow = (page: Page, id: number) => card(page, id).getByRole("button", { name: /^Follow / });
const taskPage = (page: Page) => page.locator('[data-factory-task="52"]');

/** The one Follow tab is in front. */
async function followed(page: Page) {
  const tab = page.getByRole("tablist", { name: "Editor tabs" }).getByRole("tab", { name: /^Follow/ });
  await expect(tab).toHaveCount(1);
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

for (const scene of SCENES)
  for (const width of [1440, 900])
    test(`${scene} opens at ${width}`, async ({ page }) => {
      const done = await open(page, scene, width);
      if (scene.startsWith("FollowStartTask")) await expect(taskPage(page)).toBeVisible();
      else await expect(page.getByRole("menuitem", { name: /^Follow/ })).toBeVisible();
      done();
    });

test("the icon comes with the mouse on a card, and with the keyboard on it", async ({ page }) => {
  const done = await open(page, "FollowStart");
  await page.keyboard.press("Escape");
  await named(page, 53).focus();
  await page.mouse.move(0, 0);
  await expect(follow(page, 52)).toBeHidden();
  await named(page, 52).focus();
  await expect(follow(page, 52)).toBeVisible();
  await named(page, 53).focus();
  await card(page, 52).hover();
  await follow(page, 52).click();
  await followed(page);
  done();
});

test("a card's menu leads there by the keyboard alone", async ({ page }) => {
  const done = await open(page, "FollowStart");
  await page.keyboard.press("Escape");
  await named(page, 52).press("Shift+F10");
  await page.getByRole("menuitem", { name: /^Follow/ }).press("Enter");
  await followed(page);
  done();
});

test("nothing leads there from a Jira ticket or from a task nobody has begun", async ({ page }) => {
  const done = await open(page, "FollowStart");
  await page.keyboard.press("Escape");
  for (const id of [62, 53]) {
    await card(page, id).hover();
    await expect(follow(page, id)).toHaveCount(0);
  }
  await expect(card(page, 62).getByText("Watching")).toBeVisible();
  done();
});

test("the head of a task leads there, and its menu where the head is narrow", async ({ page }) => {
  const done = await open(page, "FollowStartTask");
  await taskPage(page)
    .locator("header")
    .getByRole("button", { name: `Follow ${LATE}` })
    .press("Enter");
  await followed(page);
  done();
});

test("the menu of a task has it in every width", async ({ page }) => {
  const done = await open(page, "FollowStartTask", 900);
  await taskPage(page).getByRole("button", { name: "More About This Task" }).press("Enter");
  await page.getByRole("menuitem", { name: /^Follow/ }).press("Enter");
  await followed(page);
  done();
});

test("the line about who is at work leads there", async ({ page }) => {
  const done = await open(page, "FollowStartTask");
  await taskPage(page).locator("[data-typing]").getByRole("button", { name: "Follow Builder 5" }).click();
  await followed(page);
  done();
});

test("a member's row on the Team page leads there", async ({ page }) => {
  const done = await open(page, "FollowStart");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "More Pages" }).click();
  await page.getByRole("menuitem", { name: "Team" }).click();
  await page.getByRole("button", { name: "Follow Builder 5", exact: true }).click();
  await followed(page);
  done();
});
