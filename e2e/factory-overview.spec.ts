/** Software Factory: what a task or a ticket says first, other words for it, and the acceptance criteria. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const THEMES = ["dark", "light"] as const;
const SCENES = ["Task", "TaskReword", "TaskBuilding", "TaskFailed", "TaskDone", "TicketNew", "TicketFollowed"];

async function open(page: Page, screen: string, width = 1440, theme: (typeof THEMES)[number] = "dark") {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  await page.evaluate((to) => (document.documentElement.dataset.theme = to), theme);
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const overview = (page: Page) => page.getByRole("region", { name: "Overview", exact: true });
const criteria = (page: Page, name = "Acceptance criteria") => page.getByRole("region", { name, exact: true });
const lines = (page: Page) => overview(page).getByRole("list").first().getByRole("listitem");
const chat = (page: Page) => overview(page).getByRole("button", { name: "Ask the Lead about the overview" });
const more = (page: Page) => overview(page).getByRole("button", { name: "Reword the overview, and more" });
const field = (page: Page) => overview(page).getByRole("textbox", { name: /^Ask the Lead about the overview/ });
const log = (page: Page) => overview(page).getByRole("log");
/** The three ways to reword it can be checked, the others only run. */
const item = (page: Page, name: string) =>
  page.getByRole(/^(Shorter|Plainer|More)/.test(name) ? "menuitemcheckbox" : "menuitem", { name });

/** Goes down an open menu to `name` and runs it. */
async function choose(page: Page, name: string) {
  await expect(item(page, name)).toBeVisible();
  for (let i = 0; i < 8; i++) {
    if (await item(page, name).evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press("ArrowDown");
  }
  await expect(item(page, name)).toBeFocused();
  await page.keyboard.press("Enter");
}

/** What stands out of the box it is in, or is wider than the window. */
const sticksOut = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    for (const name of ["Overview", "Acceptance criteria", "What works now"]) {
      const box = document.querySelector(`section[aria-label="${name}"]`);
      if (!box) continue;
      const { left, right } = box.getBoundingClientRect();
      for (const el of box.querySelectorAll("button, input, p, li, form, time")) {
        const at = el.getBoundingClientRect();
        if (at.width && (at.left < left - 1 || at.right > right + 1)) found.push(`${name}: ${el.textContent}`);
      }
    }
    if (document.documentElement.scrollWidth > window.innerWidth) found.push("the window scrolls sideways");
    return found;
  });

for (const theme of THEMES)
  for (const width of [1440, 1100, 900])
    test(`every state has its lines, inside the page, ${theme}, ${width}`, async ({ page }) => {
      test.slow();
      for (const screen of SCENES) {
        const done = await open(page, screen, width, theme);
        await expect(lines(page).first(), screen).toBeVisible();
        await expect(criteria(page, screen === "TaskDone" ? "What works now" : undefined), screen).toBeVisible();
        expect(await sticksOut(page), screen).toEqual([]);
        done();
      }
    });

test("other words, the old ones back, and the first ones back, with the keyboard alone", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const done = await open(page, "Task");
  const before = await lines(page).allTextContents();

  await more(page).focus();
  await page.keyboard.press("Enter");
  await choose(page, "Plainer Words");
  await expect(log(page)).toContainText("is writing");
  await expect(log(page)).toContainText("the old wording is one click away.");
  await expect(more(page)).toBeFocused();

  const undo = log(page).getByRole("button", { name: "Undo" });
  await undo.focus();
  await page.keyboard.press("Enter");
  await expect(log(page)).toContainText("The old wording is back.");
  await expect(undo).toHaveCount(0);
  await expect(chat(page)).toBeFocused();
  await expect.poll(() => lines(page).allTextContents()).toEqual(before);

  await page.keyboard.press("Tab");
  await expect(more(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await choose(page, "Shorter");
  await expect(undo).toBeVisible();
  await expect(more(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(item(page, "Shorter")).toBeChecked();
  await choose(page, "Put the Lead's First Wording Back");
  await expect.poll(() => lines(page).allTextContents()).toEqual(before);
  await expect(undo).toHaveCount(0);
  done();
});

test("the line to write in opens, closes and sends without the mouse", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const done = await open(page, "Task");
  await chat(page).focus();
  await page.keyboard.press("Enter");
  await expect(field(page)).toBeFocused();
  await expect(chat(page)).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.type("Plainer words, this goes to the business");
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveCount(0);
  await expect(chat(page)).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(field(page)).toHaveValue("Plainer words, this goes to the business");
  await page.keyboard.press("Enter");
  await expect(log(page)).toContainText("Plainer words, this goes to the business");
  await expect(field(page)).toHaveCount(0);
  await expect(chat(page)).toBeFocused();
  done();
});

test("what waits for the person leads to its question", async ({ page }) => {
  const done = await open(page, "Task");
  await lines(page).last().getByRole("button", { name: "Answer" }).click();
  // The keyboard is on the first answer of the question, below in the activity.
  await expect(overview(page).locator(":focus")).toHaveCount(0);
  await expect(page.locator("[data-factory-task] button:focus")).toHaveCount(1);
  done();
});

test("a rewording stands with what was asked, and its line fits a narrow window", async ({ page }) => {
  for (const [width, theme] of [
    [1440, "dark"],
    [900, "light"],
  ] as const) {
    const done = await open(page, "TaskReword", width, theme);
    await expect(log(page).getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(field(page)).toBeVisible();
    expect(await sticksOut(page)).toEqual([]);
    expect((await field(page).boundingBox())!.width).toBeGreaterThan(90);
    done();
  }
});

test("a line that waits for nobody has the dashed ring", async ({ page }) => {
  for (const screen of ["TaskBuilding", "TicketNew", "TicketFollowed"]) {
    const done = await open(page, screen);
    await expect(lines(page).first().locator("svg").first(), screen).toBeVisible();
    done();
  }
});

test("a failed criterion is open and leads to the flow", async ({ page }) => {
  const done = await open(page, "TaskFailed");
  await expect(criteria(page)).toContainText("1 of 3 pass, 1 failed");
  const failed = criteria(page).locator("li[data-check=failed]");
  await expect(failed.getByRole("button", { expanded: true })).toBeVisible();
  await expect(failed.getByRole("listitem")).toHaveCount(1);
  await expect(failed.getByRole("listitem")).toContainText("Got 201, expected 409. Sent back to the Builder");
  await overview(page).getByRole("button", { name: "Open the Flow" }).click();
  const views = page.locator("[data-factory-task]");
  await expect(views.getByRole("button", { name: /^Flows/, pressed: true })).toBeVisible();
  done();
});

test("what is done says what works now", async ({ page }) => {
  const done = await open(page, "TaskDone");
  const works = criteria(page, "What works now");
  await expect(works).toContainText("4 of 4 pass");
  const first = works.getByRole("button").first();
  await first.focus();
  await page.keyboard.press("Enter");
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await expect(works.locator("li li").first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(first).toHaveAttribute("aria-expanded", "false");
  done();
});

test("a ticket says whose it is and what the person can do", async ({ page }) => {
  const fresh = await open(page, "TicketNew");
  await expect(lines(page)).toHaveText("Yours in Jira, not started. The team leaves it alone until you hand it over.");
  await expect(overview(page).getByRole("button", { name: "Hand to Team" })).toBeEnabled();
  await expect(more(page)).toHaveCount(0);
  await expect(criteria(page)).toContainText("They become the task's checks");
  fresh();

  const followed = await open(page, "TicketFollowed");
  await expect(lines(page)).toHaveText("Ida Holm works on it. You follow it, and the team does not touch it.");
  await expect(overview(page).getByRole("button", { name: "Stop Following" })).toBeEnabled();
  await expect(criteria(page)).not.toContainText("They become the task's checks");
  followed();
});
