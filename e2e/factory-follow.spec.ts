/** Software Factory: the Follow tab, from the whole team into one task, stepping in, and back to one's own work. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, scene: string, width = 1440, height = 900) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${scene}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height });
  await page.goto(`/?factory=${scene}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  await expect(tab(page)).toBeVisible();
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const tab = (page: Page) => page.locator("[data-factory-follow]");
const stage = (page: Page) => page.locator("[data-factory-follow] [data-follow-stage]");
const rail = (page: Page) => page.locator("[data-follow-rail]");
const button = (page: Page, name: string | RegExp) => tab(page).getByRole("button", { name });
const standsAt = (page: Page, step: number) =>
  expect(stage(page)).toHaveAttribute("data-follow-stage", String(step));

const tellNext = (page: Page, task = 52) =>
  page.evaluate(async (of) => {
    const sample = "/src/features/factory/sample/follow.ts";
    const { tellNext: tell } = await import(/* @vite-ignore */ sample);
    return tell(of) as boolean;
  }, task);

test("from everyone into one task: reading holds the picture, End goes back to now", async ({ page }) => {
  const done = await open(page, "FollowTeam", 1440, 400);
  await page.locator('[data-follow-row="52"] [data-follow-open]').click();
  await expect(tab(page)).toHaveAttribute("data-factory-follow", "task:52");
  await standsAt(page, 5);
  // The first turn of the wheel over a long output or change is reading.
  await stage(page).hover();
  await page.mouse.wheel(0, 60);
  await expect(tab(page).locator('[data-follow-standing="still"]')).toBeVisible();
  const scroll = await stage(page).evaluate((el) => el.scrollTop);
  expect(await tellNext(page)).toBe(true);
  expect(await tellNext(page)).toBe(true);
  await expect(tab(page).getByText("2 new")).toBeVisible();
  await standsAt(page, 5);
  expect(await stage(page).evaluate((el) => el.scrollTop)).toBe(scroll);
  await page.keyboard.press("End");
  await standsAt(page, 7);
  await expect(tab(page).locator('[data-follow-standing="live"]')).toBeVisible();
  done();
});

test("the steps by keys, by the list and by their marks", async ({ page }) => {
  const done = await open(page, "FollowTests");
  await stage(page).focus();
  await page.keyboard.press("ArrowLeft");
  await standsAt(page, 6);
  await page.keyboard.press("ArrowLeft");
  await standsAt(page, 5);
  await page.keyboard.press("ArrowRight");
  await standsAt(page, 6);
  await rail(page).locator('[data-follow-step="1"]').click();
  await standsAt(page, 1);
  await expect(rail(page).locator('[data-follow-step="1"]')).toHaveAttribute("aria-current", "step");
  await button(page, "Catch Up").click();
  await standsAt(page, 7);
  done();
});

test("words to the Builder go with the next step, and typing is not disturbed", async ({ page }) => {
  const done = await open(page, "FollowEdit");
  await stage(page).focus();
  await page.keyboard.press("m");
  const field = tab(page).getByRole("textbox", { name: /^Write to the Builder/ });
  await expect(field).toBeFocused();
  await page.keyboard.type("One plce");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
  expect(await tellNext(page)).toBe(true);
  expect(await tellNext(page)).toBe(true);
  await page.keyboard.type("a");
  await expect(field).toHaveValue("One place");
  await page.keyboard.press("Enter");
  await expect(field).toHaveCount(0);
  await expect(rail(page).locator("[data-follow-said]")).toContainText("One place");
  await expect(rail(page).locator("[data-follow-said]")).toContainText("Read");
  done();
});

test("stops the Builder and hands the work back", async ({ page }) => {
  const done = await open(page, "FollowEdit");
  await button(page, "Stop at Its Next Step").click();
  const note = page.locator("[data-follow-note-bar]");
  await expect(note).toContainText("stopped after this step");
  await note.getByRole("button", { name: "Hand It Back" }).click();
  await expect(note).toHaveCount(0);
  await expect(button(page, "Stop at Its Next Step")).toBeVisible();
  done();
});

test("a question is answered in place", async ({ page }) => {
  const done = await open(page, "FollowAsks");
  const question = page.locator("[data-follow-question]");
  await expect(question).toContainText("Allow a change to a payment rule?");
  await question.getByRole("button", { name: "Allow for #50 Only" }).click();
  await expect(question).toHaveCount(0);
  await expect(tab(page)).toHaveAttribute("data-factory-follow", "task:50");
  done();
});

test("goes on with a model that is allowed", async ({ page }) => {
  const done = await open(page, "FollowFailed");
  const note = page.locator("[data-follow-note-bar]");
  await expect(note).toContainText("is not allowed here");
  await note.getByRole("button", { name: /^Go On With / }).click();
  await expect(note).toHaveCount(0);
  done();
});

test("a decision is taken back where it stands", async ({ page }) => {
  const done = await open(page, "FollowEdit");
  await rail(page).getByRole("button", { name: "Undo This Decision" }).click();
  await expect(rail(page).getByText(/^Undone: /)).toBeVisible();
  await expect(rail(page).getByRole("button", { name: "Undo This Decision" })).toHaveCount(0);
  done();
});

test("in a small window the steps are behind their button, and Escape goes back one thing at a time", async ({
  page,
}) => {
  const done = await open(page, "FollowNarrow", 900, 600);
  await expect(rail(page)).toBeHidden();
  await button(page, "Steps").click();
  await expect(rail(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(rail(page)).toBeHidden();
  await expect(tab(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tab(page)).toBeHidden();
  done();
});

test("a waiting start says what it waits for, and nobody at work what is next", async ({ page }) => {
  const first = await open(page, "FollowWaits");
  await expect(page.locator("[data-follow-note-bar]")).toContainText("2 starts are ahead of it.");
  first();
  const done = await open(page, "FollowNobody");
  await expect(page.getByRole("heading", { name: "Nobody is working right now" })).toBeVisible();
  done();
});

const SCENES = [
  "FollowTeam",
  "FollowTeamLight",
  "FollowEdit",
  "FollowEditLight",
  "FollowRun",
  "FollowTests",
  "FollowBehind",
  "FollowCommitter",
  "FollowTester",
  "FollowTesterDark",
  "FollowReviewer",
  "FollowAsks",
  "FollowHeld",
  "FollowAway",
  "FollowWaits",
  "FollowFailed",
  "FollowNobody",
  "FollowNarrow",
];

for (const scene of SCENES)
  for (const width of [1440, 900])
    test(`${scene} fits ${width} px`, async ({ page }) => {
      const done = await open(page, scene, width, 700);
      // A name that is cut has its whole in the tooltip; a control may not lie outside.
      const outside = await tab(page).evaluate((el) => {
        const box = el.getBoundingClientRect();
        const buttons = [...el.querySelectorAll<HTMLElement>("button, input")].filter(
          (b) => !b.closest('[class*="faces"], [class*="ticks"], [data-follow-output]'),
        );
        return [
          ...(el.scrollWidth > el.clientWidth ? ["the tab itself"] : []),
          ...buttons
            .filter((b) => {
              const at = b.getBoundingClientRect();
              return at.width > 0 && (at.left < box.left - 1 || at.right > box.right + 1);
            })
            .map((b) => b.getAttribute("aria-label") ?? b.textContent),
        ];
      });
      expect(outside).toEqual([]);
      done();
    });

test("nothing moves by itself with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const done = await open(page, "FollowEdit");
  const moving = await tab(page).evaluate(
    (el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
  );
  expect(moving).toBe(0);
  done();
});
