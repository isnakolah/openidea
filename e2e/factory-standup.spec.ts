/** The standup of the Work tab: what it says, asking about it, and answering what waits, in place. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Standup", exact: true })).toBeVisible();
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const item = (page: Page, task: number) => page.locator(`li[data-task="${task}"]`);
const box = (page: Page) => page.getByRole("textbox", { name: "Ask about the standup, or say what to change" });
const context = (page: Page) => page.locator("[data-context]");

test("every task stands in its section with where it is", async ({ page }) => {
  const done = await open(page, "Standup");
  await expect(page.getByText("Written by the Lead, 09:12")).toBeVisible();
  for (const [name, count] of [
    ["Done", 2],
    ["Moving", 4],
    ["Held up", 3],
    ["Next", 2],
  ] as const)
    await expect(section(page, name).getByRole("listitem")).toHaveCount(count);
  await expect(item(page, 46)).toContainText("Released today, Version 7");
  await expect(item(page, 46)).toContainText("6 files, +212 −148");
  await expect(item(page, 45)).toContainText("Ask Noor Bakr");
  await expect(item(page, 47)).toContainText("After #52");
  done();
});

test("a chip's question is answered under its task and can be removed", async ({ page }) => {
  const done = await open(page, "Standup");
  const chip = page.getByRole("button", { name: "What is still open on #48?" });
  await chip.click();
  await expect(item(page, 48)).toContainText("Two comments from Noor Bakr on pull request 8761");
  await expect(chip).toHaveCount(0);
  await item(page, 48).getByRole("button", { name: "Remove" }).click();
  await expect(item(page, 48)).not.toContainText("Two comments from Noor Bakr on pull request 8761");
  done();
});

test("a section is asked about, and the form chips change only it", async ({ page }) => {
  const done = await open(page, "Standup");
  await page.getByRole("button", { name: "Ask About Moving" }).click();
  await expect(page.getByRole("button", { name: "About Moving", exact: true })).toBeVisible();
  await expect(box(page)).toHaveAttribute("placeholder", "Ask about Moving, or say what to change");
  await expect(box(page)).toBeFocused();
  await page.getByRole("button", { name: "Make it shorter" }).click();
  await expect(item(page, 48)).not.toContainText("8761");
  await expect(item(page, 46)).toContainText("8755 merged");
  done();
});

test("a sentence puts its task into the question and takes it out again", async ({ page }) => {
  const done = await open(page, "Standup");
  const sentence = item(page, 48).getByRole("button", { name: /^Pages fit small phones/ });
  await sentence.click();
  await expect(sentence).toHaveAttribute("aria-pressed", "true");
  await expect(context(page)).toContainText("#48 Narrow-screen fixes");
  await expect(page.getByRole("button", { name: "About #48", exact: true })).toBeVisible();
  await expect(box(page)).toHaveAttribute("placeholder", "Ask about it, or say what to change");
  await expect(box(page)).toBeFocused();

  await sentence.click();
  await expect(context(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "About Whole standup" })).toBeVisible();

  await item(page, 48).hover();
  await item(page, 48).getByRole("button", { name: "Ask About #48" }).click();
  await page.getByRole("button", { name: "Take #48 Narrow-screen fixes out of the question" }).click();
  await expect(context(page)).toHaveCount(0);
  await expect(sentence).toHaveAttribute("aria-pressed", "false");
  done();
});

test("everyone who worked on a task is named, and left out again", async ({ page }) => {
  const done = await open(page, "Standup");
  const faces = item(page, 46).getByRole("img", { name: /Builder 1|Tester 1/ });
  await expect(faces).toHaveCount(0);
  await page.getByRole("button", { name: "Add who worked on each" }).click();
  await expect(faces).toHaveCount(2);
  await page.getByRole("button", { name: "Leave out who worked on it" }).click();
  await expect(faces).toHaveCount(0);
  done();
});

test("it is copied as text and as Markdown", async ({ page, context: browser }) => {
  await browser.grantPermissions(["clipboard-read", "clipboard-write"]);
  const done = await open(page, "Standup");
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect
    .poll(copied)
    .toContain("- #46 Phone checkout takes three steps instead of five (Released today, Version 7)");
  await page.getByRole("button", { name: "Copy As…" }).click();
  await page.getByRole("menuitem", { name: "Copy as Markdown" }).click();
  await expect.poll(copied).toContain("- #46 **Phone checkout takes three steps instead of five**");
  done();
});

test("what waits for the person is answered in place", async ({ page }) => {
  const done = await open(page, "Standup");
  const badge = item(page, 52).getByRole("button", { name: /Needs you|Needs your/ });
  await badge.click();
  const question = page.getByRole("dialog");
  await expect(question).toContainText("Add opensAt to the refusal?");
  await question.getByRole("button", { name: /^Add it/i }).click();
  await expect(badge).toHaveCount(0);
  await expect(item(page, 52)).toContainText("In review");
  done();
});

test("an earlier standup is opened from the range, and today's again", async ({ page }) => {
  const done = await open(page, "Standup");
  await page.getByRole("button", { name: "Since yesterday, 09:15" }).click();
  await page.getByRole("menuitemcheckbox", { name: /^Monday,? 21 December$/ }).click();
  await expect(page.getByText("Nothing was released yet.")).toBeVisible();
  await expect(box(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Show Today" }).click();
  await expect(box(page)).toBeVisible();
  done();
});

test("a question is asked with the keyboard alone", async ({ page }) => {
  const done = await open(page, "StandupAsk");
  await expect(item(page, 48)).toContainText("Added by the Lead, 09:21");
  const sentence = item(page, 45).getByRole("button", { name: "Every dish on the menu shows a photo" });
  await sentence.focus();
  await page.keyboard.press("Enter");
  await expect(box(page)).toBeFocused();
  await page.keyboard.type("When was it raised?");
  await page.keyboard.press("Enter");
  await expect(item(page, 45)).toContainText("When was it raised?");
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(context(page)).toHaveCount(0);
  await expect(box(page)).toBeFocused();
  done();
});

test("a narrow window cuts nothing off", async ({ page }) => {
  const done = await open(page, "Standup");
  await page.setViewportSize({ width: 760, height: 600 });
  await expect(box(page)).toBeInViewport();
  const wider = await item(page, 52).evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(wider).toBe(false);
  done();
});
