/** Health in Work › Factory: five numbers, folded suggestions, and what was fixed by itself. */
import type { Page } from "@playwright/test";
import { expect, runFromNews, test } from "./fixtures";

const SCENES = ["Factory", "FactoryOpen", "FactoryLight", "FactoryApplied", "CommitHealth", "MotionHealth"] as const;
const EDGE = "Sent back for the same reason";
const PERMISSION = "Asks you for the same permission";
const WAITING = "Finished work waits for a Tester";

async function open(page: Page, screen: string, width = 1440) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  // Without motion no copy of a row on its way is in the page.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Health", level: 1 })).toBeVisible();
  await expect(part(page, "The Lead suggests")).toBeVisible();
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const part = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const row = (page: Page, name: string) => page.locator("li[data-row]").filter({ has: heading(page, name) });
const tiles = (page: Page) => page.locator("[data-tile]");

/** What of the page is wider than its place, or cut without an ellipsis. */
const cut = (page: Page) =>
  page.getByRole("heading", { name: "Health", level: 1 }).evaluate((h) => {
    const frame = h.closest("[data-mo-page]")!;
    const edge = frame.getBoundingClientRect().right;
    const clipped = (el: Element) => {
      for (let at = el.parentElement; at && at !== frame; at = at.parentElement)
        if (getComputedStyle(at).overflowX !== "visible") return true;
      return false;
    };
    const shown = (el: Element) => el.getClientRects().length > 0 && !el.closest("[aria-hidden=true]");
    const wide = [...frame.querySelectorAll<HTMLElement>("*")].filter(
      (el) => shown(el) && !clipped(el) && el.getBoundingClientRect().right > edge + 1,
    );
    const buttons = [...frame.querySelectorAll<HTMLElement>("li[data-row] button")].filter(
      (el) => shown(el) && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow !== "ellipsis",
    );
    return [...wide, ...buttons].map((el) => `${el.tagName} ${el.className} ${el.textContent?.slice(0, 40)}`);
  });

for (const screen of SCENES)
  for (const width of [1440, 1100, 900])
    test(`${screen} fits ${width} pixels`, async ({ page }) => {
      const done = await open(page, screen, width);
      await expect(tiles(page)).toHaveCount(5);
      expect(await cut(page)).toEqual([]);
      const heights = await page
        .locator("li[data-row] button[aria-expanded=false]:not([aria-haspopup])")
        .evaluateAll((all) => all.map((b) => b.closest("li")!.getBoundingClientRect().height));
      expect(heights.length).toBeGreaterThan(0);
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(46);
      done();
    });

test("the numbers stand in one strip with bars of four pixels", async ({ page }) => {
  const done = await open(page, "Factory");
  const tops = await tiles(page).evaluateAll((all) => all.map((t) => Math.round(t.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  const bars = await tiles(page)
    .first()
    .locator("i[data-state]")
    .evaluateAll((all) => all.map((b) => b.getBoundingClientRect()).map(({ width, height }) => ({ width, height })));
  expect(bars).toHaveLength(7);
  expect(bars.every((b) => b.width === 4 && b.height <= 18)).toBe(true);
  await expect(tiles(page).filter({ hasText: "Sent back" })).toContainText(/\d+ of \d+/);
  done();
});

test("the whole row opens, and one at a time", async ({ page }) => {
  const done = await open(page, "Factory");
  await expect(page.locator("li[data-row] button[aria-expanded=true]")).toHaveCount(0);
  // Its second line, away from every button.
  await row(page, EDGE).click({ position: { x: 60, y: 34 } });
  await expect(heading(page, EDGE)).toHaveAttribute("aria-expanded", "true");
  await expect(row(page, EDGE)).toContainText("Adds a check to every new task");
  await expect(row(page, EDGE)).toContainText("From the record:");
  await heading(page, PERMISSION).click();
  await expect(heading(page, EDGE)).toHaveAttribute("aria-expanded", "false");
  await expect(row(page, PERMISSION)).toContainText("Changes a permission");
  done();
});

test("an open suggestion shows all of its record when asked", async ({ page }) => {
  const done = await open(page, "FactoryOpen");
  await expect(heading(page, EDGE)).toHaveAttribute("aria-expanded", "true");
  const record = row(page, EDGE).getByRole("group", { name: "From the record" });
  await expect(record.getByRole("listitem")).toHaveCount(3);
  await record.getByRole("button", { name: /^Show All/ }).click();
  await expect(record.getByRole("listitem")).toHaveCount(4);
  done();
});

test("a check is added and taken back from the keyboard", async ({ page }) => {
  const done = await open(page, "Factory");
  await heading(page, EDGE).focus();
  await page.keyboard.press("Enter");
  await expect(heading(page, EDGE)).toHaveAttribute("aria-expanded", "true");
  await row(page, EDGE).getByRole("button", { name: "Add the Check" }).press("Enter");
  await expect(row(page, EDGE)).toHaveCount(0);
  await expect(heading(page, PERMISSION)).toBeFocused();
  await runFromNews(page, "The check is in every new task.", "Undo");
  await expect(row(page, EDGE)).toBeVisible();
  await expect(heading(page, EDGE)).toHaveAttribute("aria-expanded", "false");
  done();
});

test("what is put off waits at the end and comes back", async ({ page }) => {
  const done = await open(page, "Factory");
  await heading(page, WAITING).press("Enter");
  await row(page, WAITING).getByRole("button", { name: "Not Now" }).press("Enter");
  const last = part(page, "The Lead suggests").locator("li[data-row]").last();
  await expect(last).toContainText("Put off.");
  await expect(last).toContainText(WAITING);
  await last.getByRole("button", { name: "Bring Back" }).press("Enter");
  await expect(row(page, WAITING)).not.toContainText("Put off.");
  done();
});

test("the key that writes to the Lead asks about the row", async ({ page }) => {
  const done = await open(page, "Factory");
  const lead = page.locator("[data-toolwindow=agents]");
  await heading(page, EDGE).focus();
  await page.keyboard.press("ControlOrMeta+l");
  await expect(lead.getByRole("textbox", { name: "Message", exact: true })).toBeFocused();
  await expect(lead).toContainText(EDGE);
  await page.getByRole("button", { name: `More: ${PERMISSION}` }).click();
  await page.getByRole("menuitem", { name: /^Ask the Lead About It/ }).click();
  await expect(lead.getByRole("textbox", { name: "Message", exact: true })).toBeFocused();
  await expect(lead).toContainText(PERMISSION);
  done();
});

test("Show the Tasks opens them as a filtered board", async ({ page }) => {
  const done = await open(page, "Factory");
  await page.getByRole("button", { name: `More: ${PERMISSION}` }).click();
  await page.getByRole("menuitem", { name: "Show the Tasks" }).click();
  const cards = page.locator("[data-card]");
  await expect(cards).toHaveCount(3);
  done();
});

test("what it does by itself is stopped and started again", async ({ page }) => {
  const done = await open(page, "FactoryLight");
  const stop = part(page, "Fixed by itself").getByRole("button", { name: "Stop Doing That" });
  await expect(stop).toHaveCount(1);
  await stop.press("Enter");
  await expect(stop).toHaveCount(0);
  await runFromNews(page, /^Stopped: .+\. Nobody is told this any more\./, "Undo");
  await expect(stop).toHaveCount(1);
  done();
});

test("what was agreed to is in effect", async ({ page }) => {
  const done = await open(page, "FactoryApplied");
  await expect(row(page, EDGE)).toHaveCount(0);
  await expect(part(page, "In effect")).toBeVisible();
  done();
});

test("what is left out of every commit goes into .gitignore", async ({ page }) => {
  const done = await open(page, "CommitHealth");
  const ignored = row(page, "Left out of every commit");
  await expect(ignored).toContainText("test-results/");
  await ignored.getByRole("button", { name: "Add to .gitignore" }).click();
  await expect(ignored).toHaveCount(0);
  await runFromNews(page, "test-results/ goes into .gitignore with the next task.", "Undo");
  await expect(ignored).toBeVisible();
  done();
});

test("the numbers are read for today", async ({ page }) => {
  const done = await open(page, "Factory");
  await page.getByRole("button", { name: "Last 7 days" }).press("Enter");
  await page.getByRole("menuitemcheckbox", { name: "Today", exact: true }).click();
  await expect(page.getByRole("button", { name: "Today", exact: true })).toBeVisible();
  done();
});

test("the spend stands by role, and says which sessions told no price", async ({ page }) => {
  const done = await open(page, "Factory", 900);
  const spend = part(page, "Spend by role");
  await expect(spend).toContainText("3 sessions reported no cost");
  await expect(spend.getByRole("row", { name: /Tester/ })).toContainText("$9.85+");
  await expect(spend.getByRole("row", { name: /Reviewer/ })).toContainText("Unknown");
  await spend.getByRole("button", { name: "Choose the Models" }).click();
  await expect(page.getByRole("heading", { name: "Team and delegation", level: 1 })).toBeVisible();
  done();
});

test("a declined proposal of a look-back waits again after Undo", async ({ page }) => {
  const done = await open(page, "FactoryLookBackDeclined");
  const proposal = row(page, "Run a 375 px check on every checkout change");
  await expect(proposal).toContainText("Declined.");
  await proposal.getByRole("button", { name: /^Undo: / }).press("Enter");
  await expect(proposal.getByRole("button", { name: "Approve", exact: true }).first()).toBeVisible();
  await expect(proposal).not.toContainText("Declined.");
  done();
});
