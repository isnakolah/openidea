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
  await expect(waiting).toContainText("the tests of #45 and #47 Email confirmation");

  await popup(page)
    .getByRole("button", { name: /^Memory: / })
    .click();
  await popup(page).getByRole("textbox", { name: "Limit: Memory" }).fill("6");
  await page.keyboard.press("Enter");
  await expect(waiting).toHaveCount(0);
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
