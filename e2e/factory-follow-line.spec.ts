/** Software Factory: following beside one's own work never moves the person's window. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, scene: string, width = 1440, height = 900) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${scene}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height });
  await page.goto(`/?factory=${scene}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const line = (page: Page) => page.getByRole("region", { name: "What you follow" });
const look = (page: Page) => page.getByRole("region", { name: "A look at what happens" });
const followTab = (page: Page) => page.getByRole("tab", { name: /^Follow/ });
/** The keyboard comes into the tab a moment after it opens, and Escape is the tab's. */
const inFollow = (page: Page) => expect(page.locator("[data-factory-follow]:focus-within")).toBeAttached();
const activeTab = (page: Page) => page.getByRole("tab", { selected: true }).first();
const bar = (page: Page) => page.locator("footer > [data-status-item]").first();
const followSwitch = (page: Page) => bar(page).getByRole("button", { name: "Follow", exact: true });
const code = (page: Page) => page.locator(".cm-content").filter({ hasText: "record Shop" });

/** What Search Everywhere or a card runs. */
const run = (page: Page, id: string, arg?: unknown) =>
  page.evaluate(
    async ([action, given]) => {
      const actions = "/src/platform/actions.ts";
      const { executeAction } = await import(/* @vite-ignore */ actions);
      await executeAction(action, given);
    },
    [id, arg] as const,
  );

const tellNext = (page: Page, task = 52) =>
  page.evaluate(async (of) => {
    const sample = "/src/features/factory/sample/follow.ts";
    const { tellNext: tell } = await import(/* @vite-ignore */ sample);
    return tell(of) as boolean;
  }, task);

/** What following must leave alone. */
const mine = (page: Page) =>
  page.evaluate(() => ({
    place: document.querySelector("header [data-work-place]")?.textContent,
    tabs: [...document.querySelectorAll('[role="tab"]')].map((t) => [t.textContent, t.getAttribute("aria-selected")]),
    scroll: [...document.querySelectorAll(".cm-scroller")].map((s) => s.scrollTop),
    editor: document.querySelector(".cm-editor")?.getBoundingClientRect().toJSON() as unknown,
    windows: [...document.querySelectorAll("[data-anchor]")].map((w) => w.getAttribute("data-anchor")),
    focus: document.activeElement?.className,
  }));

test("steps come while the person types, and nothing of theirs moves", async ({ page }) => {
  const done = await open(page, "FollowModel");
  await expect(line(page)).toContainText("ORD-733");
  await expect(line(page).getByRole("button", { name: "2 new" })).toBeVisible();
  await code(page).getByText("The owner closed the shop for today").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" a");
  const before = await mine(page);
  for (const letter of ["b", "c", "d", "e", "f"]) {
    expect(await tellNext(page)).toBe(true);
    await page.keyboard.type(letter);
  }
  await expect(line(page).getByRole("button", { name: "7 new" })).toBeVisible();
  await expect(code(page)).toContainText("</summary> abcdef");
  expect(await mine(page)).toEqual(before);
  done();
});

test("a look opens above the line, and closes, with the keyboard", async ({ page }) => {
  const done = await open(page, "FollowModel");
  await expect(look(page)).toHaveCount(0);
  const button = line(page).getByRole("button", { name: "Take a Look" });
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(look(page)).toBeVisible();
  const close = line(page).getByRole("button", { name: "Close the Look" });
  await expect(close).toBeFocused();
  await expect(line(page).getByRole("button", { name: "2 new" })).toBeVisible();
  await expect(activeTab(page)).toContainText("Shop.cs");
  await page.keyboard.press("Enter");
  await expect(look(page)).toHaveCount(0);
  done();
});

test("Escape goes from Follow back to one's own tab, and the title bar goes with it", async ({ page }) => {
  const done = await open(page, "FollowModel");
  const place = page.locator("header [data-work-place]");
  const own = await place.textContent();
  await run(page, "factory.follow.open", { task: 52 });
  await expect(followTab(page)).toHaveAttribute("aria-selected", "true");
  await expect(line(page)).toHaveCount(0);
  await expect(place).toContainText("ORD-733");
  await inFollow(page);
  await page.keyboard.press("Escape");
  await expect(activeTab(page)).toContainText("Shop.cs");
  await expect(line(page)).toBeVisible();
  await expect(place).toHaveText(own!);
  done();
});

test("Stop Following takes the line and the tab away, and Undo brings back the line alone", async ({ page }) => {
  const done = await open(page, "FollowModel");
  await run(page, "factory.follow.open", { task: 52 });
  await expect(followTab(page)).toBeVisible();
  await inFollow(page);
  await page.keyboard.press("Escape");
  await line(page).getByRole("button", { name: "Stop Following" }).click();
  await expect(line(page)).toHaveCount(0);
  await expect(followTab(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect(line(page)).toContainText("ORD-733");
  await expect(followTab(page)).toHaveCount(0);
  done();
});

test("a window that opens again follows nobody, and the switch still knows who was chosen", async ({ page }) => {
  const first = await open(page, "FollowModel");
  await expect(line(page)).toBeVisible();
  first();
  // The board alone: this scene follows nothing by itself.
  const done = await open(page, "LightBoard");
  await expect(followSwitch(page)).toHaveAttribute("aria-pressed", "false");
  await expect(line(page)).toHaveCount(0);
  await expect(followTab(page)).toHaveCount(0);
  done();
});

test("the switch is first in the status bar, follows the Lead, and says who else can be followed", async ({ page }) => {
  const done = await open(page, "LightBoard");
  await expect(bar(page)).toHaveAttribute("data-status-item", "agents.follow");
  await expect(followSwitch(page)).toHaveAttribute("aria-pressed", "false");
  await followSwitch(page).click();
  await expect(followSwitch(page)).toHaveAttribute("aria-pressed", "true");
  await expect(bar(page).getByRole("img", { name: "Lead" })).toBeVisible();
  await expect(followTab(page)).toHaveAttribute("aria-selected", "true");

  const who = bar(page).getByRole("button", { name: "Who to Follow" });
  await who.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu", { name: "Who to Follow" });
  await expect(menu.getByRole("menuitemcheckbox", { name: "Lead", exact: true })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(who).toBeFocused();
  await who.click();
  await menu.getByRole("menuitemcheckbox", { name: "Everyone", exact: true }).click();
  await expect(bar(page).getByRole("img", { name: "Everyone" })).toBeVisible();

  await followSwitch(page).click();
  await expect(followSwitch(page)).toHaveAttribute("aria-pressed", "false");
  await expect(followTab(page)).toHaveCount(0);
  await expect(line(page)).toHaveCount(0);
  done();
});

test("two windows of one project follow different tasks", async ({ page, context }) => {
  const done = await open(page, "FollowModel");
  const second = await context.newPage();
  const alsoDone = await open(second, "FollowModel");
  await run(second, "factory.follow.open", { task: 49 });
  await expect(followTab(second)).toHaveAttribute("aria-selected", "true");
  await inFollow(second);
  await second.keyboard.press("Escape");
  await expect(line(second)).toContainText("#49");
  await expect(line(page)).toContainText("ORD-733");
  done();
  alsoDone();
});

for (const scene of ["FollowBeside", "FollowBesideLight"])
  test(`${scene} fits a small window`, async ({ page }) => {
    const done = await open(page, scene, 900, 600);
    await expect(look(page)).toBeVisible();
    const within = await line(page).evaluate((el) => {
      const box = el.getBoundingClientRect();
      return [...el.querySelectorAll("button")].every((b) => {
        const at = b.getBoundingClientRect();
        return at.width === 0 || (at.left >= box.left - 1 && at.right <= box.right + 1);
      });
    });
    expect(within).toBe(true);
    await expect(line(page).getByRole("button", { name: "Stop Following" })).toBeInViewport();
    done();
  });
