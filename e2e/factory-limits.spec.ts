/** The ring in the status bar and its popup: open, change a limit in place, what waits at a limit. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const ring = (page: Page) => page.getByRole("button", { name: /^Limits: / });
const popup = (page: Page) => page.getByRole("dialog", { name: "Limits", exact: true });

test("the ring opens the popup, Escape closes it and the focus is on the ring again", async ({ page }) => {
  const done = await open(page, "Limits");
  await page.keyboard.press("Escape");
  await expect(popup(page)).toHaveCount(0);
  await expect(ring(page)).toHaveAccessibleName("Limits: memory is the fullest, at 73%");

  await ring(page).click();
  await expect(popup(page)).toBeVisible();
  await expect(ring(page)).toHaveAttribute("aria-expanded", "true");
  await expect(popup(page)).toBeInViewport({ ratio: 0.99 });
  await expect(popup(page).getByRole("row", { name: /OpenIDEA/ })).toContainText("0.7 GB");
  await page.keyboard.press("Escape");
  await expect(popup(page)).toHaveCount(0);
  await expect(ring(page)).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(popup(page)).toBeVisible();
  // The ring closes what it opened.
  await ring(page).click();
  await expect(popup(page)).toHaveCount(0);
  done();
});

test("a limit is changed in its place with the keyboard", async ({ page }) => {
  const done = await open(page, "Limits");
  const memory = popup(page).getByRole("button", { name: /^Memory: / });
  await memory.focus();
  await page.keyboard.press("Enter");
  const field = popup(page).getByRole("textbox", { name: "Limit: Memory" });
  await expect(field).toBeFocused();

  await field.fill("lots");
  await page.keyboard.press("Enter");
  await expect(popup(page).getByRole("alert")).toContainText("Type a number");
  // Escape leaves the field, not the popup.
  await page.keyboard.press("Escape");
  await expect(memory).toBeFocused();
  await expect(memory).toHaveText("2.9 of 4 GB");

  await page.keyboard.press("Enter");
  await field.fill("8");
  await page.keyboard.press("Enter");
  await expect(memory).toHaveText("2.9 of 8 GB");
  await expect(memory).toBeFocused();
  await expect(ring(page)).toHaveAccessibleName(/the plan is the fullest, at 61%/);
  done();
});

test("a click elsewhere saves the field and closes the popup", async ({ page }) => {
  const done = await open(page, "Limits");
  await popup(page)
    .getByRole("button", { name: /^Memory: / })
    .click();
  await popup(page).getByRole("textbox", { name: "Limit: Memory" }).fill("8");
  await page.mouse.click(300, 400);
  await expect(popup(page)).toHaveCount(0);
  await expect(ring(page)).toHaveAccessibleName(/the plan is the fullest/);
  done();
});

test("at a limit the popup says what waits, and more memory lets it go on", async ({ page }) => {
  const done = await open(page, "LimitsFull");
  await expect(ring(page)).toHaveAccessibleName("Limits: memory is at its limit, 2 starts wait");
  // Amber: work waits, nothing is broken.
  const tones = await ring(page).evaluate((el) => {
    const of = (name: string, from: Element) => getComputedStyle(from).getPropertyValue(name).trim();
    return { ring: of("--tone", el), warning: of("--warning", document.documentElement) };
  });
  expect(tones.ring).toBe(tones.warning);
  const waiting = popup(page).getByRole("status").filter({ hasText: "Memory is at its limit." });
  await expect(waiting).toContainText("2 starts wait and go on by themselves");
  await expect(waiting).toContainText("#53 Staff view of the day and the tests of #45");

  await popup(page)
    .getByRole("button", { name: /^Memory: / })
    .click();
  await popup(page).getByRole("textbox", { name: "Limit: Memory" }).fill("6");
  await page.keyboard.press("Enter");
  await expect(waiting).toHaveCount(0);
  done();
});

test("a limit is no more than the machine has, and the field says so", async ({ page }) => {
  const done = await open(page, "Limits");
  const processor = popup(page).getByRole("button", { name: /^Processor: / });
  await processor.click();
  const field = popup(page).getByRole("textbox", { name: "Limit: Processor" });
  await field.fill("99999999999");
  await page.keyboard.press("Enter");
  await expect(popup(page).getByRole("alert")).toHaveText("atlas has 16 cores. Type 16 or less");
  await expect(field).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(processor).toHaveText("1.8 of 4 cores");
  done();
});

test("Escape in the cleanup leaves the popup, with the focus on what opened it", async ({ page }) => {
  // Too small for both beside each other.
  await page.setViewportSize({ width: 900, height: 600 });
  const done = await open(page, "Limits");
  const cleanUp = popup(page).getByRole("button", { name: "Clean Up…" });
  const question = page.getByRole("dialog", { name: "Clean up finished work?" });
  for (const openIt of [() => cleanUp.press("Enter"), () => cleanUp.click()]) {
    await openIt();
    await expect(question.getByText("Build caches")).toBeVisible();
    await question.getByRole("button", { name: "Clean Up 2.3 GB Now" }).click({ trial: true });
    await page.keyboard.press("Escape");
    await expect(question).toHaveCount(0);
    await expect(popup(page)).toBeVisible();
    await expect(cleanUp).toBeFocused();
  }
  done();
});

test("a limit for the spend is set in its sentence", async ({ page }) => {
  const done = await open(page, "Limits");
  const spend = popup(page).getByRole("button", { name: /^Spend: / });
  await expect(spend).toHaveText("no limit is set");
  await spend.click();
  await popup(page).getByRole("textbox", { name: "Limit: Spend" }).fill("110");
  await page.keyboard.press("Enter");
  await expect(spend).toHaveText("$107.90 of $110 in all");
  await expect(spend).toBeFocused();
  await expect(ring(page)).toHaveAccessibleName("Limits: the spend is the fullest, at 98%");
  done();
});

test("a task opened from the popup takes its place", async ({ page }) => {
  const done = await open(page, "LimitsFull");
  await popup(page).getByRole("button", { name: "#45" }).click();
  await expect(popup(page)).toHaveCount(0);
  done();
});

test("a row without room for its words shows them in a tooltip", async ({ page }) => {
  const done = await open(page, "Limits");
  await popup(page).getByText("editor, servers, index").hover();
  await expect(page.getByRole("tooltip")).toContainText("editor, servers, index");
  done();
});

test("the ring is amber when every Builder that may work does", async ({ page }) => {
  const done = await open(page, "Limits");
  await popup(page).getByRole("button", { name: "Change…" }).click();
  await page.getByLabel("Builders at once").fill("1");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(ring(page)).toHaveAccessibleName("Limits: 1 of 1 Builders are at work");
  await expect(ring(page)).toHaveAttribute("data-tone", "full");
  await ring(page).click();
  await expect(popup(page).getByRole("button", { name: /^Builders: 1 of 1/ })).toBeVisible();
  done();
});

test("By Day and Task opens on the days and the tasks", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 640 });
  const done = await open(page, "Limits");
  await popup(page).getByRole("button", { name: "By Day and Task" }).click();
  await expect(popup(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "By day" })).toBeInViewport();
  await expect(page.getByRole("group", { name: "By Day and Task" })).toBeFocused();
  done();
});

test("the popup fits a small window", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  const done = await open(page, "LimitsFull");
  await expect(popup(page)).toBeInViewport({ ratio: 0.99 });
  await popup(page).getByRole("button", { name: "By Day and Task" }).scrollIntoViewIfNeeded();
  await expect(popup(page).getByRole("button", { name: "By Day and Task" })).toBeInViewport();
  done();
});
