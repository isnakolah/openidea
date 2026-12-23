/** Software Factory: tickets and comments as documents, and their tables. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const THEMES = ["dark", "light"] as const;
const WIDTHS = [1440, 900] as const;

async function open(page: Page, screen: string, width = 1440, theme: (typeof THEMES)[number] = "dark") {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  await page.evaluate((to) => (document.documentElement.dataset.theme = to), theme);
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const task = (page: Page) => page.locator("[data-factory-task]");
const tableIn = (page: Page) =>
  task(page)
    .getByRole("region")
    .filter({ has: page.getByRole("table") })
    .first();
const wide = (page: Page) => page.getByRole("dialog").filter({ has: page.getByRole("table") });

/** What scrolls sideways, but for tables and code, which do so in their own frame. */
const tooWide = (page: Page) =>
  page.evaluate(() => {
    const found = [...document.querySelectorAll<HTMLElement>("[data-factory-task], [data-factory-task] *")].filter(
      (el) =>
        el.scrollWidth > el.clientWidth + 1 &&
        /auto|scroll/.test(getComputedStyle(el).overflowX) &&
        !el.matches("pre, [role=region]:has(> table)"),
    );
    if (document.documentElement.scrollWidth > window.innerWidth) found.push(document.documentElement);
    return found.map((el) => `${el.tagName} ${el.className}: ${el.scrollWidth} > ${el.clientWidth}`);
  });

for (const theme of THEMES)
  for (const width of WIDTHS) {
    test(`a ticket and a long comment stay inside the page, ${theme}, ${width}`, async ({ page }) => {
      for (const screen of ["TaskTicket", "TaskComment"]) {
        const done = await open(page, screen, width, theme);
        const table = tableIn(page);
        await table.scrollIntoViewIfNeeded();
        await expect(table).toBeVisible();
        expect(await tooWide(page), screen).toEqual([]);
        // The frame ends inside the page, however wide the table in it is.
        const [frame, whole] = [(await table.boundingBox())!, (await task(page).boundingBox())!];
        expect(frame.x).toBeGreaterThanOrEqual(whole.x);
        expect(frame.x + frame.width).toBeLessThanOrEqual(whole.x + whole.width);
        done();
      }
    });

    test(`the wide table fits the window, ${theme}, ${width}`, async ({ page }) => {
      const done = await open(page, "TaskTable", width, theme);
      await expect(wide(page)).toBeVisible();
      const box = (await wide(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(900);
      expect(box.width).toBeGreaterThan(Math.min(1180, width - 96) - 2);
      expect(await tooWide(page)).toEqual([]);
      done();
    });
  }

test("the first column stays in sight while the others scroll", async ({ page }) => {
  const done = await open(page, "TaskTicket", 900);
  const table = tableIn(page);
  await table.scrollIntoViewIfNeeded();
  const first = table.getByRole("columnheader").first();
  const before = (await first.boundingBox())!.x;
  expect(
    await table.evaluate((el) => {
      el.scrollLeft = 60;
      return el.scrollLeft;
    }),
  ).toBeGreaterThan(0);
  expect(Math.abs((await first.boundingBox())!.x - before)).toBeLessThan(1);
  done();
});

test("a column edge moves its own column, by mouse and by keyboard", async ({ page }) => {
  const done = await open(page, "TaskTicket");
  const table = tableIn(page);
  await table.scrollIntoViewIfNeeded();
  const heads = table.getByRole("columnheader");
  const widths = () => heads.evaluateAll((all) => all.map((c) => (c as HTMLElement).offsetWidth));
  const before = await widths();
  const edge = table.getByRole("separator").first();
  const at = (await edge.boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width / 2 + 40, at.y + at.height / 2, { steps: 4 });
  await expect(page.locator("[data-drag-cursor-surface=col-resize]")).toBeAttached();
  await page.mouse.up();
  await expect(page.locator("[data-drag-cursor-surface]")).toHaveCount(0);
  const [first, ...others] = before;
  await expect.poll(widths).toEqual([first! + 40, ...others]);
  await edge.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(widths).toEqual([first! + 24, ...others]);
  done();
});

test("a table opens as wide as the window and gives the focus back", async ({ page }) => {
  const done = await open(page, "TaskTicket");
  const expand = tableIn(page).getByRole("button", { name: "Expand the Table" });
  await expand.scrollIntoViewIfNeeded();
  await expand.focus();
  await page.keyboard.press("Enter");
  await expect(wide(page).getByRole("button", { name: "Copy" })).toBeVisible();
  await expect(wide(page).getByRole("button", { name: "Reset Widths" })).toHaveCount(0);
  await wide(page).getByRole("separator").first().focus();
  await page.keyboard.press("ArrowRight");
  await wide(page).getByRole("button", { name: "Reset Widths" }).click();
  await expect(wide(page).getByRole("button", { name: "Reset Widths" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(wide(page)).toHaveCount(0);
  await expect(expand).toBeFocused();
  done();
});
