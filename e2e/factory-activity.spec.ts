/** The activity of a task: everything said and done in one list, narrowed, turned around and answered from it. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const SCREENS =
  "Comments CommentsReply CommentsSent CommentsWrite CommentsResolved ActivityFailed ActivityPermission ActivityHandover";

/** Designed in Islands Light; the others open dark. */
const LIGHT = new Set(["Comments", "CommentsSent"]);

async function open(page: Page, screen: string, width = 1440, height = 900) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  await expect(activity(page)).toBeVisible();
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const activity = (page: Page) => page.getByRole("region", { name: "Activity", exact: true });
const tab = (page: Page, name: RegExp) => activity(page).getByRole("tab", { name });
const filter = (page: Page) => activity(page).getByRole("button", { name: "Filter the activity" });
const rows = (page: Page) => activity(page).locator("[data-row]");
const question = (page: Page) => activity(page).locator("[data-question]");
/** The number a tab says. */
const said = async (page: Page, name: RegExp) => Number(/\d+$/.exec((await tab(page, name).textContent()) ?? "")![0]);

async function turnTo(page: Page, theme: "dark" | "light") {
  await page.evaluate(async (name) => {
    const path = "/src/workbench/theme.ts";
    await (await import(path)).setTheme(name);
  }, theme);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

/** Nothing of the activity reaches over its own right edge. */
const overflows = (page: Page) =>
  activity(page).evaluate((el) => {
    const edge = el.getBoundingClientRect().right + 1;
    return [...el.querySelectorAll<HTMLElement>("[data-row], [data-row] > *, header button, [data-row] button")]
      .filter((at) => at.getBoundingClientRect().right > edge)
      .map((at) => at.textContent);
  });

test.describe("at rest", () => {
  // A thing on its way is in the page twice.
  test.use({ reducedMotion: "reduce" });

  for (const screen of SCREENS.split(" ").flatMap((s) => [s, `${s}${LIGHT.has(s) ? "Dark" : "Light"}`]))
    test(`${screen} opens`, async ({ page }) => (await open(page, screen))());

  test("everything stands in one list, the newest first, and the page opens at its top", async ({ page }) => {
    const done = await open(page, "Task");
    await expect(tab(page, /^All/)).toHaveAttribute("aria-selected", "true");
    await expect(activity(page).getByRole("button", { name: "Newest First" })).toBeVisible();
    const kinds = await rows(page).evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.type));
    expect(kinds).toContain("history");
    expect(kinds).toContain("message");
    expect(kinds).toContain("comment");
    expect(kinds).toContain("question");
    // What waits is the newest here.
    await expect(rows(page).first().locator("[data-question]")).toHaveCount(1);
    expect(await page.locator("[data-task-scroll]").evaluate((el) => el.scrollTop)).toBe(0);
    done();
  });

  test("a tab shows as many rows as it says", async ({ page }) => {
    const done = await open(page, "Task");
    for (const name of [/^Comments/, /^Team/, /^History/]) {
      // oxlint-disable-next-line no-await-in-loop -- one page
      await tab(page, name).click();
      // oxlint-disable-next-line no-await-in-loop -- as above
      await expect(rows(page)).toHaveCount(await said(page, name));
    }
    await tab(page, /^History/).press("ArrowRight");
    await expect(tab(page, /^All/)).toBeFocused();
    await expect(tab(page, /^All/)).toHaveAttribute("aria-selected", "true");
    done();
  });

  test("a question is answered with the keyboard, and says so afterwards", async ({ page }) => {
    const done = await open(page, "Task");
    const answer = question(page).getByRole("button", { name: "Add It" });
    await answer.focus();
    await page.keyboard.press("Enter");
    await expect(question(page)).toContainText("You answered Add It");
    await expect(question(page).getByRole("button")).toHaveCount(0);
    await expect(question(page)).toBeFocused();
    done();
  });

  test("the whole question is behind More, and the keyboard comes back", async ({ page }) => {
    const done = await open(page, "Task");
    const more = question(page).getByRole("button", { name: "More" });
    await more.press("Enter");
    const whole = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Add It" }) });
    await expect(whole).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(whole).toHaveCount(0);
    await expect(more).toBeFocused();
    done();
  });

  test("a comment has the person's name and its words", async ({ page }) => {
    const done = await open(page, "TaskComment");
    const ida = rows(page).filter({ hasText: "Can the message tell guests when the shop opens again?" });
    await expect(ida).toHaveCount(1);
    await expect(ida).toContainText("Ida Holm");
    await expect(ida).toHaveAttribute("data-type", "comment");
    done();
  });

  test("the history is one line for each thing, with the days between", async ({ page }) => {
    const done = await open(page, "TaskHistory");
    await expect(tab(page, /^History/)).toHaveAttribute("aria-selected", "true");
    await expect(rows(page)).toHaveCount(await said(page, /^History/));
    await expect(activity(page).getByRole("separator")).not.toHaveCount(0);
    const heights = await rows(page).evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height));
    expect(new Set(heights)).toEqual(new Set([26]));
    const first = await rows(page).first().textContent();
    await activity(page).getByRole("button", { name: "Newest First" }).click();
    await expect(rows(page).last()).toHaveText(first!);
    await expect(rows(page).first()).toContainText("Ida Holm created the ticket");
    done();
  });

  test("the history shows only what came from Jira", async ({ page }) => {
    const done = await open(page, "TaskHistoryJira");
    await expect(filter(page)).toHaveAttribute("data-tooltip", "Showing 4 of 11: Jira");
    await expect(filter(page)).toHaveText("1");
    await expect(rows(page)).toHaveCount(4);
    // The scene may show the menu open already.
    if ((await filter(page).getAttribute("aria-expanded")) !== "true") await filter(page).press("Enter");
    const menu = page.getByRole("menu", { name: "Filter the activity" });
    await expect(menu.getByRole("menuitemcheckbox", { name: /^Jira/ })).toHaveAttribute("aria-checked", "true");
    await menu.getByRole("menuitem", { name: "Show Everything" }).click();
    await expect(rows(page)).toHaveCount(11);
    await expect(filter(page)).toHaveAttribute("data-tooltip", "Filter by who did it or by kind of event");
    done();
  });

  for (const screen of ["Task", "TaskComment", "TaskHistory", "TaskHistoryJira"])
    for (const theme of ["dark", "light"] as const)
      test(`${screen} fits 900 px in ${theme}`, async ({ page }) => {
        const done = await open(page, screen, 900);
        await turnTo(page, theme);
        expect(await overflows(page)).toEqual([]);
        await filter(page).scrollIntoViewIfNeeded();
        await expect(filter(page)).toBeInViewport({ ratio: 1 });
        await expect(activity(page).getByRole("button", { name: /^(Newest|Oldest) First$/ })).toBeInViewport({
          ratio: 1,
        });
        done();
      });

  test("a permission is given in the activity and stays there", async ({ page }) => {
    const done = await open(page, "ActivityPermission");
    await question(page).getByRole("button", { name: "Allow for #50 Only" }).press("Enter");
    await expect(question(page)).toContainText("You answered Allow for #50 Only");
    await expect(question(page).getByRole("button", { name: "Decline" })).toHaveCount(0);
    done();
  });
});

test.describe("after an answer", () => {
  test.use({ reducedMotion: "no-preference" });

  for (const theme of ["dark", "light"] as const)
    test(`the work goes on row by row in ${theme}`, async ({ page }) => {
      const done = await open(page, "MotionStory");
      await turnTo(page, theme);
      const before = await said(page, /^History/);
      await question(page).getByRole("button", { name: "Add It" }).click();
      await expect(question(page)).toContainText("You answered Add It");
      await expect.poll(() => said(page, /^History/)).toBeGreaterThan(before);
      // The new row is above the question it came from.
      const types = () => rows(page).evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.type));
      await expect.poll(async () => (await types()).indexOf("question")).toBeGreaterThan(0);
      done();
    });

  test("what is read stays where it is while more arrives", async ({ page }) => {
    const done = await open(page, "MotionStory", 1440, 500);
    const scroller = page.locator("[data-task-scroll]");
    const before = await said(page, /^History/);
    await question(page).getByRole("button", { name: "Add It" }).click();
    // Something that was there before is at the top of the page.
    const read = activity(page).locator("[data-row][data-type=message]").last();
    await read.evaluate((el) => el.scrollIntoView({ block: "start" }));
    const place = () => read.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    const at = await place();
    expect(await scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect.poll(() => said(page, /^History/)).toBeGreaterThan(before + 1);
    expect(Math.abs((await place()) - at)).toBeLessThanOrEqual(1);
    done();
  });
});
