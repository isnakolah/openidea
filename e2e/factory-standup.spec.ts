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
    ["Moving", 3],
    ["Held up", 4],
    ["Next", 2],
  ] as const)
    await expect(section(page, name).getByRole("listitem")).toHaveCount(count);
  await expect(item(page, 46)).toContainText("Released today, Version 7");
  await expect(item(page, 46)).toContainText("6 files, +212 −148");
  await expect(item(page, 49)).toContainText("Building");
  await expect(page.getByText("up to 15:06")).toBeVisible();
  await expect(item(page, 45)).toContainText("Ask Noor Bakr");
  await expect(item(page, 47)).toContainText("After CRT-733");
  await expect(item(page, 52).getByRole("button", { name: "CRT-733", exact: true })).toHaveCount(1);
  await expect(page.locator("body")).not.toContainText("#CRT");
  done();
});

test("a chip's question is answered under its task and can be removed", async ({ page }) => {
  const done = await open(page, "Standup");
  const chip = page.getByRole("button", { name: "What is still open on #48?" });
  await chip.click();
  await expect(item(page, 48)).toContainText("Two comments from Noor Bakr on pull request 8761");
  await expect(chip).toHaveCount(0);
  await item(page, 48).getByRole("button", { name: "Remove" }).focus();
  await page.keyboard.press("Enter");
  await expect(item(page, 48)).not.toContainText("Two comments from Noor Bakr on pull request 8761");
  await expect(item(page, 48).getByRole("button", { name: /^Pages fit small phones/ })).toBeFocused();
  done();
});

test("a section is asked about, and the form chips change only it", async ({ page }) => {
  const done = await open(page, "Standup");
  await page.getByRole("button", { name: "Ask About Moving" }).click();
  await expect(page.getByRole("button", { name: "About Moving", exact: true })).toBeVisible();
  await expect(box(page)).toHaveAttribute("placeholder", "Ask about Moving, or say what to change");
  await expect(box(page)).toBeFocused();
  await page.getByRole("button", { name: "Make It Shorter" }).click();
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
  // The chip names it; nothing else in the box does.
  await expect(page.getByRole("button", { name: /^About / })).toHaveCount(0);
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
  await page.getByRole("button", { name: "Add Who Worked on Each" }).click();
  await expect(faces).toHaveCount(2);
  await page.getByRole("button", { name: "Leave Out Who Worked on It" }).click();
  await expect(faces).toHaveCount(0);
  done();
});

test("it is copied as text and as Markdown", async ({ page, context: browser }) => {
  await browser.grantPermissions(["clipboard-read", "clipboard-write"]);
  const done = await open(page, "Standup");
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  await page.getByRole("button", { name: "Copy the Standup as Text", exact: true }).click();
  await expect
    .poll(copied)
    .toContain("- #46 Phone checkout takes three steps instead of five (Released today, Version 7)");
  expect(await copied()).toContain("- CRT-733 Orders placed after closing are refused");
  await page.keyboard.press("Meta+Shift+A");
  await page.keyboard.type("Copy the Standup as Markdown");
  await expect(page.getByRole("option", { name: /Copy the Standup as Markdown/ }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect.poll(copied).toContain("- #46 **Phone checkout takes three steps instead of five**");
  expect(await copied()).toContain(
    "- [CRT-733](https://jira.example.org/browse/CRT-733) **Orders placed after closing",
  );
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
  await expect(item(page, 52).getByRole("button", { name: /^Orders placed after closing/ })).toBeFocused();
  done();
});

test("an earlier standup is opened from the range, and today's again", async ({ page }) => {
  const done = await open(page, "Standup");
  await page.getByRole("button", { name: "Since yesterday, 09:15" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Monday, 21 December" }).click();
  await expect(page.getByText("Nothing was released yet.")).toBeVisible();
  await expect(box(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Show Today" }).focus();
  await page.keyboard.press("Enter");
  await expect(box(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Since yesterday, 09:15" })).toBeFocused();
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
  const send = page
    .locator("form")
    .filter({ has: box(page) })
    .getByRole("button", { name: "Send", exact: true });
  for (const width of [700, 900, 1100]) {
    await page.setViewportSize({ width, height: 600 });
    for (const scope of ["Whole standup", "#48"]) {
      if (scope === "#48")
        await item(page, 48)
          .getByRole("button", { name: /^Pages fit small phones/ })
          .click();
      const about = page.getByRole("button", { name: "About Whole standup", exact: true });
      await expect(scope === "#48" ? context(page) : about).toBeInViewport();
      await expect(send).toBeInViewport();
      expect((await box(page).boundingBox())!.width).toBeGreaterThanOrEqual(150);
    }
    await page.keyboard.press("Escape");
    await expect(context(page)).toHaveCount(0);
  }
  done();
});

test("a long branch name loses its middle, and nothing goes past the edge", async ({ page }) => {
  const done = await open(page, "StandupLongName");
  const name = item(page, 49).getByRole("button", { name: /^feature\/waiting-list.*frees-up$/ });
  for (const width of [1440, 900, 700]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(name).toBeVisible();
    for (const row of [item(page, 49), item(page, 47), page.locator("form").filter({ has: box(page) })])
      expect(await row.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
  }
  done();
});

test("long words and long wishes are read in full", async ({ page }) => {
  const done = await open(page, "Standup");
  const url = `https://dev.example.com/${"a-very-long-name/".repeat(12)}pull/8768`;
  await box(page).fill(`${url} ${"w".repeat(200)}`);
  await page.keyboard.press("Enter");
  const note = page.locator("[data-note]");
  await expect(note).toContainText(url);
  const wish = `From now on, say it so that somebody new understands it, ${"and without any numbers, ".repeat(5)}please`;
  await box(page).fill(wish);
  await page.keyboard.press("Enter");
  const cut = (el: HTMLElement) => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;
  for (const width of [1440, 700]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await note.evaluate(cut)).toBe(false);
    expect(await page.getByText(wish).evaluate(cut)).toBe(false);
  }
  done();
});

test("a task without facts is asked about as well", async ({ page }) => {
  const done = await open(page, "Standup");
  const about = item(page, 53).getByRole("button", { name: "Ask About #53" });
  await item(page, 53).hover();
  await expect(about).toHaveCSS("opacity", "1");
  await about.click();
  await expect(context(page)).toContainText("#53 Staff view of the day");
  await expect(box(page)).toBeFocused();
  done();
});
