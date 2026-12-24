/** The plan before a team starts: found work as cards, where each fact came from, and the Lead who only reads. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  // What leaves is still drawn for a moment.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

async function turnTo(page: Page, theme: "dark" | "light") {
  await page.evaluate(async (name) => {
    const path = "/src/workbench/theme.ts";
    await (await import(path)).setTheme(name);
  }, theme);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

const board = (page: Page) => page.locator("[data-plan-board]");
const lane = (page: Page, state: string) => board(page).locator(`[data-lane=${state}]`);
const cards = (page: Page, state: string) => lane(page, state).locator("[data-card] > button");
const card = (page: Page, title: string) => board(page).getByRole("button", { name: title, exact: true });
const popover = (page: Page) => page.getByRole("dialog");
const lead = (page: Page) => page.locator("[data-toolwindow=agents]");
const fact = (page: Page, id: string) => page.locator(`[data-fact=${id}]`);

/** The popover is whole inside the window, and nothing in it reaches over its edge. */
async function fits(page: Page) {
  await expect(popover(page)).toBeInViewport({ ratio: 1 });
  const over = await popover(page).evaluate((el) => {
    const edge = el.getBoundingClientRect().right + 1;
    return [...el.querySelectorAll("li, li > *, button, input, p")]
      .filter((at) => at.getBoundingClientRect().right > edge)
      .map((at) => at.textContent);
  });
  expect(over).toEqual([]);
}

for (const theme of ["dark", "light"] as const)
  test(`the team's cards come first and the others keep their owners in ${theme}`, async ({ page }) => {
    const done = await open(page, "SetupReady");
    await turnTo(page, theme);
    await expect(cards(page, "planned")).toHaveText([
      "Refuse orders after closing",
      "Email confirmation",
      "Staff view of the day",
      "Guests can cancel an order",
    ]);
    await expect(lane(page, "planned")).toContainText("in the Lead's order");
    const line = (title: string) =>
      board(page)
        .locator("[data-card]")
        .filter({ hasText: title })
        .evaluate((el) => getComputedStyle(el).borderTopStyle);
    expect(await line("Email confirmation")).toBe("solid");
    expect(await line("Card deposits")).toBe("dashed");
    await expect(board(page).getByRole("button", { name: "Hand to Team" }).first()).toBeVisible();
    done();
  });

test("work goes to the team and back with one key each", async ({ page }) => {
  const done = await open(page, "SetupReady");
  await card(page, "Card deposits").press("Enter");
  await expect(popover(page)).toHaveAccessibleName("Card deposits");
  const hand = popover(page).getByRole("button", { name: "Hand to Team" });
  await expect(hand).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(popover(page)).toHaveCount(0);
  await expect(cards(page, "planned").filter({ hasText: "Card deposits" })).toHaveCount(1);
  await expect(card(page, "Card deposits")).toBeFocused();
  await expect(page.getByText(/^Card deposits is in the plan\./).first()).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(cards(page, "building").filter({ hasText: "Card deposits" })).toHaveCount(1);
  done();
});

test("the menu of a card opens from the keyboard and has what fits it", async ({ page }) => {
  const done = await open(page, "SetupReady");
  await card(page, "Email confirmation").press("Shift+F10");
  const menu = page.getByRole("menu", { name: "Actions for Email confirmation" });
  await expect(menu.getByRole("menuitem", { name: /^Do First/ })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /^Leave It Alone/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card(page, "Email confirmation")).toBeFocused();
  await card(page, "Refund report for shops").press("Shift+F10");
  const theirs = page.getByRole("menu", { name: "Actions for Refund report for shops" });
  await expect(theirs.getByRole("menuitem", { name: /^Take Off the Board/ })).toBeVisible();
  await expect(theirs.getByRole("menuitem", { name: /^Hand to Team/ })).toHaveCount(0);
  done();
});

for (const theme of ["dark", "light"] as const)
  test(`a card says where it came from in ${theme}`, async ({ page }) => {
    const done = await open(page, "SetupCard");
    await turnTo(page, theme);
    await expect(popover(page)).toHaveAccessibleName("Card deposits");
    await fits(page);
    const rows = popover(page).getByRole("listitem");
    const before = await rows.count();
    // What the card is about stays; a commit that only seems to belong can go.
    await expect(rows.first().getByRole("button", { name: "Not part of this" })).toHaveCount(0);
    await rows.last().getByRole("button", { name: "Not part of this" }).press("Enter");
    await expect(rows).toHaveCount(before - 1);
    expect(await popover(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(popover(page)).toHaveCount(0);
    done();
  });

test("a card is corrected while the project is still read", async ({ page }) => {
  const done = await open(page, "SetupReading");
  await expect(board(page).getByRole("button", { name: "Hand to Team" })).toHaveCount(0);
  await card(page, "Card deposits").press("Shift+F10");
  // The last row: a menu goes round.
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("menuitem", { name: /^Take Off the Board/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(card(page, "Card deposits")).toHaveCount(0);
  await expect(page.getByText("Card deposits is off the board. Nothing else changed.").first()).toBeVisible();
  done();
});

for (const [screen, id, title, action] of [
  ["SetupTool", "build", ".NET 9 is missing", "Install"],
  ["SetupFailing", "tests", "2 of 311 tests fail on main", "Try Again"],
] as const)
  test(`${screen} says what is wrong and what to do about it`, async ({ page }) => {
    const done = await open(page, screen);
    await expect(popover(page)).toHaveAccessibleName(title);
    await expect(popover(page).getByRole("button", { name: action })).toBeVisible();
    await fits(page);
    await page.keyboard.press("Escape");
    await expect(popover(page)).toHaveCount(0);
    // It opens again from its fact, and the focus comes back there.
    await fact(page, id).press("Enter");
    await expect(popover(page)).toHaveAccessibleName(title);
    await expect(popover(page).getByRole("textbox")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(fact(page, id)).toBeFocused();
    done();
  });

test("leaving the failing tests takes their repair out of the plan", async ({ page }) => {
  const done = await open(page, "SetupFailing");
  await expect(cards(page, "planned").first()).toHaveText("Repair 2 failing tests");
  await popover(page).getByRole("button", { name: "Leave Them" }).click();
  await expect(card(page, "Repair 2 failing tests")).toHaveCount(0);
  done();
});

test("without open work the Lead asks, and the person's own words make the first card", async ({ page }) => {
  const done = await open(page, "SetupNothing");
  await expect(board(page)).toContainText("Nothing is planned.");
  await expect(lead(page)).toContainText("What should come first?");
  const box = lead(page).getByRole("textbox", { name: "Message", exact: true });
  await box.click();
  await page.keyboard.type("Print the receipt");
  await page.keyboard.press("Enter");
  await expect(cards(page, "planned")).toHaveText(["Print the receipt"]);
  done();
});

test("a card that the Lead names opens beside the talk", async ({ page }) => {
  const done = await open(page, "SetupReady");
  const link = lead(page).getByRole("button", { name: "CRT-733", exact: true }).first();
  await link.press("Enter");
  await expect(popover(page)).toHaveAccessibleName("Refuse orders after closing");
  await fits(page);
  await page.keyboard.press("Escape");
  await expect(link).toBeFocused();
  done();
});

for (const theme of ["dark", "light"] as const)
  test(`every popover fits a window of 1000 px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 800 });
    const done = await open(page, "SetupReady");
    await turnTo(page, theme);
    for (const id of ["build", "tests", "run", "only", "follow", "tickets", "left"]) {
      await fact(page, id).press("Enter");
      await fits(page);
      await page.keyboard.press("Escape");
      await expect(popover(page)).toHaveCount(0);
      await expect(fact(page, id)).toBeFocused();
    }
    for (const title of ["Email confirmation", "Narrow-screen fixes"]) {
      await card(page, title).press("Enter");
      await fits(page);
      await page.keyboard.press("Escape");
      await expect(card(page, title)).toBeFocused();
    }
    done();
  });
