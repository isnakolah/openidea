/** The Work tab's board: what needs the person, what changed outside, Done, and the way through it by keys. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const card = (page: Page, id: number) => page.locator(`[data-card="${id}"]`);
/** The card itself: its name, which opens it. */
const named = (page: Page, id: number) => page.locator(`[data-card="${id}"] > button`);
const lane = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

test("a card that needs you opens its question, and the answer moves it on", async ({ page }) => {
  const done = await open(page, "Main");
  const needs = page.getByRole("button", { name: "3 need you" });
  await expect(needs).toBeVisible();
  await card(page, 50)
    .getByRole("button", { name: /Needs your/ })
    .click();
  const question = page.getByRole("dialog").filter({ hasText: "Allow a change to a payment rule?" });
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: "Allow for #50 Only" }).click();
  await expect(question).toBeHidden();
  await expect(card(page, 50).getByRole("button", { name: /Needs your/ })).toHaveCount(0);
  await expect(card(page, 50)).toContainText("You answered: Allow for #50 Only");
  await expect(page.getByRole("button", { name: "2 need you" })).toBeVisible();
  done();
});

test("the status bar opens the question that waits longest", async ({ page }) => {
  const done = await open(page, "Main");
  await page.getByRole("button", { name: /3 decisions/ }).click();
  await expect(page.getByRole("dialog").filter({ hasText: "Open its pull request?" })).toBeVisible();
  done();
});

test("Done is a strip until it is opened, and the board then scrolls sideways", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  const done = await open(page, "Main");
  const rail = page.getByRole("button", { name: "Show Done, 7 tasks" });
  await expect(rail).toHaveAttribute("aria-expanded", "false");
  await rail.click();
  const column = lane(page, "Done");
  await expect(column.locator("[data-card]")).toHaveCount(7);
  await expect(column).toBeInViewport({ ratio: 0.99 });
  await expect(named(page, 46)).toBeFocused();
  const sideways = await column.evaluate((el) => el.parentElement!.scrollLeft);
  expect(sideways).toBeGreaterThan(0);
  await column.getByRole("button", { name: "Collapse Done" }).click();
  await expect(rail).toBeFocused();
  done();
});

test("only updates: the cards that changed outside, until they were looked at", async ({ page }) => {
  const done = await open(page, "Main");
  const updates = page.getByRole("button", { name: "3 updates" });
  await updates.click();
  await expect(updates).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-card]")).toHaveCount(3);
  await expect(card(page, 60).locator("[data-update=comment]")).toContainText("Noor Bakr Support gets about ten");
  await page.getByRole("button", { name: /^\d+ min ago$/ }).click();
  await page.getByRole("menuitem", { name: "Mark Everything as Seen" }).click();
  await expect(page.getByText("No card matches.")).toBeVisible();
  await page.getByRole("button", { name: "Show All Cards" }).click();
  await expect(card(page, 53)).toBeVisible();
  await expect(page.locator("[data-update]")).toHaveCount(0);
  done();
});

test("a search with no match says so and is cleared", async ({ page }) => {
  const done = await open(page, "Main");
  await named(page, 53).focus();
  await page.keyboard.press("Meta+f");
  const field = page.getByRole("textbox", { name: "Search cards" });
  await expect(field).toBeFocused();
  await field.fill("waiting");
  await expect(page.locator("[data-card]")).toHaveCount(1);
  await field.fill("loyalty");
  await expect(page.getByText("No card matches.")).toBeVisible();
  await page.getByRole("button", { name: "Show All Cards" }).click();
  await expect(field).toHaveCount(0);
  await expect(card(page, 49)).toBeVisible();
  done();
});

test("the arrows walk the cards, and the dots hold the rest", async ({ page }) => {
  const done = await open(page, "Main");
  await named(page, 53).focus();
  await page.keyboard.press("ArrowDown");
  await expect(named(page, 47)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(named(page, 49)).toBeFocused();
  await page.keyboard.press("End");
  await expect(named(page, 61)).toBeFocused();
  // The focused card shows a ring of its own.
  const ring = await card(page, 61).evaluate((el) => getComputedStyle(el).outlineWidth);
  expect(ring).toBe("2px");

  await card(page, 49).getByRole("button", { name: "More actions for Waiting list" }).click();
  await expect(page.getByRole("menuitem", { name: "Set Aside" })).toBeVisible();
  await page.keyboard.press("Escape");
  await named(page, 53).focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Move Down" }).click();
  await expect(lane(page, "Planned").locator("[data-card]").first()).toHaveAttribute("data-card", "47");
  done();
});

test("a paused factory says so and goes on", async ({ page }) => {
  const done = await open(page, "Paused");
  await expect(page.getByText("The factory is paused.")).toBeVisible();
  await expect(page.getByText("Factory paused")).toBeVisible();
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(page.getByText("The factory is paused.")).toHaveCount(0);
  done();
});

test("the first day and the first reading of Jira show the board they are for", async ({ page }) => {
  const first = await open(page, "Empty");
  await expect(lane(page, "Planned")).toContainText("Nothing planned. Ask the Lead for something.");
  first();
  const reading = await open(page, "Loading");
  await expect(page.getByText("Reading your Jira tickets.")).toBeVisible();
  await expect(card(page, 49)).toBeVisible();
  await expect(page.locator("[aria-busy], [data-lane=testing]").first()).toBeVisible();
  reading();
});
