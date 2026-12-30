/** The activity of a task: everything said and done in one list, narrowed, turned around and answered from it. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const SCREENS =
  "Comments CommentsReply CommentsSent CommentsWrite CommentsResolved CommentsLong ActivityFailed ActivityPermission ActivityHandover";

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

  test("another tab, filter or order leaves the header where it is", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    const done = await open(page, "Task");
    const scroller = page.locator("[data-task-scroll]");
    // The end of the page, where a shorter list would pull everything down.
    for (const down of [1, 0.6]) {
      // oxlint-disable-next-line no-await-in-loop -- one page
      await scroller.evaluate((el, part) => el.scrollTo(0, (el.scrollHeight - el.clientHeight) * part), down);
      // oxlint-disable-next-line no-await-in-loop -- as above
      const was = (await tab(page, /^All/).boundingBox())!.y;
      for (const name of [/^Comments/, /^History/, /^Team/, /^All/]) {
        // oxlint-disable-next-line no-await-in-loop -- as above
        await tab(page, name).click();
        // oxlint-disable-next-line no-await-in-loop -- what moves has done so by then
        await page.waitForTimeout(700);
        // oxlint-disable-next-line no-await-in-loop -- as above
        expect(Math.abs((await tab(page, name).boundingBox())!.y - was)).toBeLessThanOrEqual(1);
      }
    }
    done();
  });

  test("work from before is told, and nothing moves while the list is turned over", async ({ page }) => {
    const done = await open(page, "TicketWork", 1440, 700);
    const list = activity(page);
    await expect(list.getByRole("button", { name: "6 changes" })).toHaveAttribute("aria-expanded", "true");
    for (const text of [
      "Conversation Sum refunds per shop",
      "Pull request 8655 Opened",
      "Pull request 8655 Changes asked for",
      "Pull request 8655 Approved",
      "Pull request 8655 Merged into main",
      "Carried over to Sprint 31",
      "Six things about how the reason is kept:",
      "refunds.ts:58",
    ])
      // oxlint-disable-next-line no-await-in-loop -- one page
      await expect(
        list
          .getByText(text, { exact: false })
          .or(rows(page).filter({ hasText: text }))
          .first(),
      ).toBeVisible();
    await expect(list.getByRole("button", { name: "Show All", exact: true })).not.toHaveCount(0);
    const commits = list.getByRole("button", { name: /^4 commits on/ });
    await commits.press("Enter");
    await expect(list.getByRole("button", { name: /^Leave out what a guest cancelled/ })).toBeVisible();

    const scroller = page.locator("[data-task-scroll]");
    const head = list.locator("header").first();
    const top = async () => (await head.boundingBox())!.y;
    /** The first row under the header, and where it stands. */
    const read = () =>
      list.evaluate((el) => {
        const edge = el.querySelector("header")!.getBoundingClientRect().bottom;
        const row = [...el.querySelectorAll<HTMLElement>("[data-row]")].find(
          (r) => r.getBoundingClientRect().bottom > edge + 1,
        )!;
        return { key: row.dataset.key, top: Math.round(row.getBoundingClientRect().top) };
      });
    const turns = [
      () => tab(page, /^Comments/).click(),
      () => tab(page, /^History/).click(),
      () => tab(page, /^All/).click(),
      () => list.getByRole("button", { name: "Newest First" }).click(),
      () => list.getByRole("button", { name: "Oldest First" }).click(),
    ];
    // Above the list, in its middle, at its end.
    for (const down of [0.2, 0.6, 1]) {
      // oxlint-disable-next-line no-await-in-loop -- one page
      await scroller.evaluate((el, part) => el.scrollTo(0, (el.scrollHeight - el.clientHeight) * part), down);
      // oxlint-disable-next-line no-await-in-loop -- what kept room gives it back
      await page.waitForTimeout(300);
      // oxlint-disable-next-line no-await-in-loop -- as above
      const [was, reading] = [await top(), await read()];
      for (const turn of turns) {
        // oxlint-disable-next-line no-await-in-loop -- as above
        await turn();
        // oxlint-disable-next-line no-await-in-loop -- longer than anything takes to settle
        await page.waitForTimeout(700);
        // oxlint-disable-next-line no-await-in-loop -- as above
        expect(Math.abs((await top()) - was)).toBeLessThan(1);
      }
      // oxlint-disable-next-line no-await-in-loop -- as above
      const now = await read();
      expect(now.key).toBe(reading.key);
      expect(Math.abs(now.top - reading.top)).toBeLessThanOrEqual(1);
    }
    done();
  });

  test("the row that is read stays where it is in another tab that has it", async ({ page }) => {
    const done = await open(page, "TicketWork", 1440, 700);
    await tab(page, /^History/).click();
    // The page holds its place until it has settled.
    await page.waitForTimeout(700);
    const scroller = page.locator("[data-task-scroll]");
    await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    const row = rows(page).filter({ hasText: "Pull request 8655 Merged" }).first();
    await row.evaluate((el) => {
      const head = el.closest("[data-activity]")!.querySelector("header")!.getBoundingClientRect().bottom;
      el.closest("[data-task-scroll]")!.scrollTop += el.getBoundingClientRect().top - head - 2;
    });
    await page.waitForTimeout(300);
    const was = (await row.boundingBox())!.y;
    await activity(page).getByRole("button", { name: "Newest First" }).click();
    await page.waitForTimeout(700);
    expect(Math.abs((await row.boundingBox())!.y - was)).toBeLessThanOrEqual(1);
    done();
  });

  test("the row that is read stays where it is when a filter leaves it", async ({ page }) => {
    const done = await open(page, "TicketWork", 1440, 700);
    const row = rows(page).filter({ hasText: "Pull request 8655 Changes asked for" }).first();
    await row.evaluate((el) => {
      const head = el.closest("[data-activity]")!.querySelector("header")!.getBoundingClientRect().bottom;
      el.closest("[data-task-scroll]")!.scrollTop += el.getBoundingClientRect().top - head - 2;
    });
    await page.waitForTimeout(300);
    const was = (await row.boundingBox())!.y;
    await filter(page).press("Enter");
    await page.getByRole("menuitemcheckbox", { name: /^Noor Bakr/ }).click();
    await page.waitForTimeout(700);
    expect(Math.abs((await row.boundingBox())!.y - was)).toBeLessThanOrEqual(1);
    done();
  });

  test("a long text opens downwards, and its start stays", async ({ page }) => {
    const done = await open(page, "TicketWork", 1440, 700);
    const all = activity(page).getByRole("button", { name: "Show All", exact: true }).first();
    await all.scrollIntoViewIfNeeded();
    // Its button has another name afterwards.
    await all.evaluate((el) => el.parentElement!.setAttribute("data-same", ""));
    const text = activity(page).locator("[data-same]");
    const was = (await text.boundingBox())!;
    await all.click();
    await page.waitForTimeout(700);
    const now = (await text.boundingBox())!;
    expect(Math.abs(now.y - was.y)).toBeLessThanOrEqual(1);
    expect(now.height).toBeGreaterThan(was.height);
    done();
  });

  test("the header is one line in a small window, with the order as its arrow", async ({ page }) => {
    const done = await open(page, "TaskNarrow", 900, 700);
    const head = activity(page).locator("header").first();
    expect((await head.boundingBox())!.height).toBeLessThanOrEqual(34);
    const order = head.getByRole("button", { name: "Newest First" });
    await order.press("Enter");
    await expect(head.getByRole("button", { name: "Oldest First" })).toBeFocused();
    expect(await overflows(page)).toEqual([]);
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
    expect(new Set(heights)).toEqual(new Set([24]));
    const first = await rows(page).first().textContent();
    await activity(page).getByRole("button", { name: "Newest First" }).click();
    await expect(rows(page).last()).toHaveText(first!);
    await expect(rows(page).first()).toContainText("Ticket created");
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
    // A picture of something on its way stands in empty copies of the boxes around it, without the name of the task.
    const scroller = page.locator("[data-factory-task] [data-task-scroll]");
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

test("a decision is undone and redone where it stands, from the keyboard", async ({ page }) => {
  const done = await open(page, "TaskDecisions", 1440, 900);
  await tab(page, /^History/).click();
  const row = (text: string) => rows(page).filter({ hasText: text });
  const undo = (text: string) => row(text).getByRole("button", { name: /^Undo: / });
  const redo = (text: string) => row(text).getByRole("button", { name: /^Redo: / });
  // What it linked can be linked again, and undone again.
  const branch = "opening-hours-on-the-shop-page";
  await expect(row(branch)).toContainText("Undone");
  await redo(branch).press("Enter");
  await expect(undo(branch)).toBeVisible();
  await undo(branch).press("Enter");
  await expect(redo(branch)).toBeVisible();
  // Any other stays where it was, struck, and says so.
  const model = "Builder 1 uses";
  await undo(model).press("Enter");
  await expect(row(model)).toContainText("Undone");
  await expect(undo(model)).toHaveCount(0);
  done();
});
