/** The one page of a task and its ticket, at each step of its life and where it stands still, on the samples. */
import type { Page } from "@playwright/test";
import { expect, runFromNews, test } from "./fixtures";

async function open(page: Page, screen: string, width = 1440, height = 900) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const task = (page: Page) => page.locator("[data-factory-task]");
const header = (page: Page) => task(page).locator("header").first();
const chip = (page: Page) => header(page).locator("[data-chip]");
const details = (page: Page) => task(page).getByRole("complementary", { name: "Details", exact: true });
const detailsButton = (page: Page) => header(page).getByRole("button", { name: "Details", exact: true });
const more = (page: Page) => header(page).getByRole("button", { name: "More About This Task" });
const checks = (page: Page) => task(page).getByRole("region", { name: /^(Acceptance criteria|What works now)$/ });
const ticketCard = (page: Page) => task(page).getByRole("region", { name: "Jira ticket" });
/** The part of the page that scrolls, which has the keyboard after the page was opened. */
const scroller = (page: Page) => task(page).locator("[data-task-scroll]");

const STAGES = [
  { screen: "TaskPlanned", stage: "Planned", count: "0 of 3 pass", worktree: false },
  { screen: "TaskBuilding", stage: "Building", count: "0 of 3 pass", worktree: true },
  { screen: "TaskFailed", stage: "Testing", count: "1 of 3 pass, 1 failed", worktree: true },
  { screen: "Task", stage: "In review", count: "3 of 3 pass", worktree: true },
  { screen: "TaskDone", stage: "Done", count: "4 of 4 pass", worktree: false },
];

for (const { screen, stage, count, worktree } of STAGES)
  test(`${screen} says where the task is and what works`, async ({ page }) => {
    const done = await open(page, screen);
    await expect(task(page).getByRole("heading", { level: 1 })).toHaveText("Refuse orders after closing");
    // One that waits for the person says that, and keeps its stage in the tooltip.
    const said = await chip(page).evaluate((el) => `${el.textContent}, ${el.dataset.tooltip}`);
    expect(said).toContain(stage);
    await expect(checks(page)).toContainText(count);
    // The key of the ticket is never cut.
    const key = header(page).locator("button[data-tooltip$='Opens CRT-733 in Jira']");
    await expect(key).toBeVisible();
    expect(await key.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    // Its files have a place of their own while it is worked on.
    await expect(header(page).locator("[data-tooltip^='This tab works in the task']")).toHaveCount(worktree ? 1 : 0);
    done();
  });

for (const screen of ["TaskTicket", "TaskLight"])
  test(`${screen} has the whole ticket open`, async ({ page }) => {
    const done = await open(page, screen);
    await expect(ticketCard(page).getByRole("button", { name: "Fold the Ticket" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    const beyond = await task(page).evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(beyond).toBeLessThanOrEqual(0);
    done();
  });

test("the ticket opens in its place, and folds to two lines", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const done = await open(page, "Task");
  const card = ticketCard(page);
  const read = card.getByRole("button", { name: "Read the Whole Ticket" });
  await expect(read).toHaveAttribute("aria-expanded", "false");
  const folded = (await card.boundingBox())!.height;
  // A header and two lines of text.
  expect(folded).toBeLessThan(96);
  await read.press("Enter");
  const fold = card.getByRole("button", { name: "Fold the Ticket" });
  await expect(fold).toBeFocused();
  await expect.poll(async () => (await card.boundingBox())!.height).toBeGreaterThan(folded + 20);
  await fold.press("Enter");
  await expect(read).toBeFocused();
  await expect.poll(async () => (await card.boundingBox())!.height).toBeCloseTo(folded, 0);
  // The whole row opens it, not only its button.
  await card.locator("header").click({ position: { x: 12, y: 16 } });
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  done();
});

test("a ticket that was handed over is a planned task with its checks", async ({ page }) => {
  const done = await open(page, "TicketHanded");
  await expect(chip(page)).toHaveText("Planned");
  await expect(checks(page)).toContainText("0 of 4 pass");
  await expect(header(page).getByRole("button", { name: "CRT-820", exact: true })).toBeVisible();
  done();
});

test("a check opens to what each agent did for it, and its proof is shown with the check", async ({ page }) => {
  const done = await open(page, "Task");
  const row = checks(page).getByRole("button", { name: /An order after closing is refused/ });
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await row.press("Enter");
  await expect(row).toHaveAttribute("aria-expanded", "true");
  await expect(checks(page)).toContainText("Built in try B");
  await expect(checks(page)).toContainText("OrderServiceShould.RefuseAfterClosing");
  await checks(page)
    .getByRole("button", { name: /The refused order/ })
    .click();
  // The evidence of a check stands with that check, in the task's Checks view.
  await expect(task(page)).toHaveAttribute("data-view", "checks");
  await expect(page.locator("[data-factory-checks]").getByRole("heading", { level: 2 })).toHaveText(
    "An order after closing is refused",
  );
  await page.keyboard.press("Escape");
  await expect(task(page)).toHaveAttribute("data-view", "place");
  done();
});

test("a failed check says why without being opened", async ({ page }) => {
  const done = await open(page, "TaskFailed");
  await expect(checks(page).getByText("Got 201, expected 409. Sent back to the Builder")).toBeVisible();
  done();
});

test("what is built so far is read before it is handed over", async ({ page }) => {
  const done = await open(page, "TaskBuilding");
  const views = task(page).getByRole("navigation", { name: "Views of the task" });
  await expect(views.getByRole("button", { name: /^Changes/ })).toContainText("1");
  await details(page).getByRole("button", { name: "1 file, +3 −0" }).press("Enter");
  await expect(task(page)).toHaveAttribute("data-view", "changes");
  await expect(task(page).getByText(/^Not finished\./)).toBeVisible();
  // The file as it is in the worktree, beside the one the work started from.
  const [before, now] = [page.locator(".cm-merge-a"), page.locator(".cm-merge-b")];
  await expect(now.locator(".cm-line", { hasText: "if (now > shop.ClosesAt)" })).toBeVisible();
  await expect(before.locator(".cm-line", { hasText: "if (shop.IsAway)" })).toBeVisible();
  await expect(before.locator(".cm-line", { hasText: "ClosesAt)" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(task(page)).toHaveAttribute("data-view", "place");
  done();
});

test("finished work is tried in the Browser view, from the menu", async ({ page }) => {
  const done = await open(page, "TaskDone");
  await more(page).click();
  await page.getByRole("menuitem", { name: "Try It Yourself" }).click();
  await expect(page.getByRole("toolbar", { name: "Browser" })).toBeVisible();
  done();
});

test("from the board to the answer and back, with the keyboard alone", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const done = await open(page, "Task");
  await expect(scroller(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(task(page)).toHaveCount(0);
  const card = page.locator("[data-card='52'] > button").filter({ visible: true });
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(scroller(page)).toBeFocused();
  // On from the page by Tab, to what the overview says waits.
  const answer = task(page).getByRole("button", { name: "Answer", exact: true });
  for (let i = 0; i < 12; i++) {
    // oxlint-disable-next-line no-await-in-loop -- one key after the other
    if (await answer.evaluate((el) => el === document.activeElement)) break;
    // oxlint-disable-next-line no-await-in-loop -- as above
    await page.keyboard.press("Tab");
  }
  await expect(answer).toBeFocused();
  await page.keyboard.press("Enter");
  const question = task(page)
    .locator("[data-question]")
    .filter({ has: page.locator("button:focus") });
  await expect(question).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(answer).toHaveCount(0);
  await expect(chip(page)).not.toHaveText("Needs you");
  await page.keyboard.press("Escape");
  await expect(task(page)).toHaveCount(0);
  await expect(card).toBeVisible();
  done();
});

test("the views are reached and left with the keyboard", async ({ page }) => {
  const done = await open(page, "Task");
  const views = task(page).getByRole("navigation", { name: "Views of the task" }).getByRole("button");
  await expect(views).toHaveCount(4);
  await views.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(views.nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(views.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(details(page)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /CRT-733 Refuse orders/ })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(details(page)).toBeVisible();
  await expect(views.nth(1)).toHaveAttribute("aria-pressed", "false");
  done();
});

test("a ticket moves on from the page, and back", async ({ page }) => {
  const done = await open(page, "Task");
  await expect(details(page)).toContainText("In Progress");
  await details(page).getByRole("button", { name: "Move to Review" }).click();
  await expect(details(page).getByRole("button", { name: "Move to Review" })).toHaveCount(0);
  await runFromNews(page, "Moved CRT-733 to Review.", "Undo");
  await expect(details(page)).toContainText("In Progress");
  done();
});

test("the menu of the branch copies it", async ({ page }) => {
  const done = await open(page, "Task");
  await details(page)
    .getByRole("button", { name: /^fix\/CRT-733/ })
    .press("Enter");
  await expect(page.getByRole("menuitem", { name: "Copy Branch Name" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Copy Worktree Path" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  done();
});

test("a Builder that does not answer is restarted", async ({ page }) => {
  const done = await open(page, "Stuck");
  await expect(task(page).getByText("Stuck", { exact: true })).toBeVisible();
  const what = task(page).getByText(/The Builder has not answered since 12:38/);
  await expect(what).toBeVisible();
  await expect(task(page).getByRole("button", { name: "Give It to Another Builder" })).toBeInViewport();
  await task(page).getByRole("button", { name: "Restart It Now" }).press("Enter");
  await expect(what).toHaveCount(0);
  // The button is gone, and the keyboard is still on the page.
  await expect(scroller(page)).toBeFocused();
  await expect(task(page).getByText("Stuck", { exact: true })).toHaveCount(0);
  done();
});

test("lines that main changed too are one question with one set of answers", async ({ page }) => {
  const done = await open(page, "Merge");
  const question = task(page).locator("[data-question]");
  await expect(question).toContainText("Which one stays?");
  await expect(question.getByRole("button", { name: "Open the Merge" })).toBeInViewport();
  await expect(task(page).getByRole("button", { name: "Open the Merge" })).toHaveCount(1);
  await question.getByRole("button", { name: "Take Main" }).click();
  await expect(question.getByRole("button")).toHaveCount(0);
  await expect(task(page).getByText("The Builder is bringing both together.")).toBeVisible();
  await expect(chip(page)).toHaveText("Building");
  done();
});

test("a merge the person makes waits for them to say that it is done", async ({ page }) => {
  const done = await open(page, "Merge");
  const question = task(page).locator("[data-question]");
  await question.getByRole("button", { name: "Open the Merge" }).click();
  await question.getByRole("button", { name: "I Merged It" }).click();
  await expect(
    task(page).getByText("You brought main and this task together. It is checked again before it lands."),
  ).toBeVisible();
  done();
});

test("Escape and the arrow go back one step, from every page of a task to the board", async ({ page }) => {
  const done = await open(page, "Task");
  // The page that was opened has the keyboard.
  await expect(scroller(page)).toBeFocused();
  await more(page).click();
  await page.getByRole("menuitem", { name: "Links to Other Tasks…" }).click();
  await expect(task(page)).toHaveAttribute("data-view", "links");
  await expect(scroller(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(task(page)).toHaveAttribute("data-view", "place");
  await task(page)
    .getByRole("navigation", { name: "Views of the task" })
    .getByRole("button", { name: /^Usage/ })
    .click();
  await expect(task(page)).toHaveAttribute("data-view", "usage");
  await task(page).getByRole("button", { name: "Back to CRT-733" }).click();
  await expect(task(page)).toHaveAttribute("data-view", "place");
  await expect(scroller(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(task(page)).toHaveCount(0);
  done();
});

test("a task that is set aside leaves the board, with a way back", async ({ page }) => {
  const done = await open(page, "Task");
  await more(page).click();
  await page.getByRole("menuitem", { name: "Set Aside" }).click();
  await expect(task(page)).toHaveCount(0);
  await runFromNews(page, "CRT-733 is set aside.", "Undo");
  await expect(task(page).getByRole("heading", { level: 1 })).toHaveText("Refuse orders after closing");
  done();
});

test("at 900 beside the Lead the name is readable, and Details and More are on the screen", async ({ page }) => {
  const done = await open(page, "TaskNarrow", 900, 600);
  await expect(page.locator("[data-toolwindow=agents]")).toBeVisible();
  const name = task(page).getByRole("heading", { level: 1 });
  expect((await name.boundingBox())!.width).toBeGreaterThanOrEqual(120);
  await expect(more(page)).toBeInViewport({ ratio: 1 });
  await expect(detailsButton(page)).toBeInViewport({ ratio: 1 });
  await expect(details(page)).toHaveCount(0);
  for (const el of [task(page), header(page)])
    // oxlint-disable-next-line no-await-in-loop -- one page
    expect(await el.evaluate((at) => at.scrollWidth - at.clientWidth)).toBeLessThanOrEqual(0);
  // The views that found no room are in the menu, with their numbers.
  await more(page).click();
  for (const view of [/^Changes/, /^Checks/, /^Flows/, /^Usage/])
    // oxlint-disable-next-line no-await-in-loop -- as above
    await expect(page.getByRole("menuitemcheckbox", { name: view })).toBeVisible();
  await page.getByRole("menuitemcheckbox", { name: /^Usage/ }).click();
  await expect(task(page)).toHaveAttribute("data-view", "usage");
  done();
});

for (const [screen, width] of [
  ["TaskFailedNarrow", 1100],
  ["TaskLight", 1000],
  ["CommentsLong", 900],
  ["TicketNarrow", 900],
  ["TaskFailed", 720],
] as const)
  test(`the header of ${screen} at ${width} keeps everything it shows on the page`, async ({ page }) => {
    const done = await open(page, screen, width, 700);
    const whole = page.locator("[data-factory-task], [data-ticket]").first();
    const head = whole.locator("header").first();
    const edge = await head.evaluate((el) => el.getBoundingClientRect().right);
    const over = await head.evaluate(
      (el, right) =>
        [...el.querySelectorAll<HTMLElement>("button, h1, [data-chip]")]
          .filter((at) => at.checkVisibility() && at.getBoundingClientRect().right > right + 0.5)
          .map((at) => at.textContent),
      edge,
    );
    expect(over).toEqual([]);
    await expect(head.getByRole("button", { name: /^More About This/ })).toBeInViewport({ ratio: 1 });
    done();
  });

test("Escape closes the menu, then the details, then the page", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const done = await open(page, "TaskNarrow", 900, 600);
  await detailsButton(page).press("Enter");
  await expect(details(page)).toBeFocused();
  await expect(detailsButton(page)).toHaveAttribute("aria-pressed", "true");
  await details(page)
    .getByRole("button", { name: /^fix\/CRT-733/ })
    .press("Enter");
  await expect(page.getByRole("menuitem", { name: "Copy Branch Name" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await expect(details(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(details(page)).toHaveCount(0);
  await expect(detailsButton(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(task(page)).toHaveCount(0);
  done();
});

test("the details lie over the page from its right edge, and a click beside them closes them", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const done = await open(page, "TaskNarrowDetails", 900, 600);
  const [side, whole] = [(await details(page).boundingBox())!, (await task(page).boundingBox())!];
  expect(side.width).toBeLessThanOrEqual(300);
  expect(Math.abs(side.x + side.width - whole.x - whole.width)).toBeLessThanOrEqual(1);
  // All of it can be reached there.
  await details(page).getByText("Spent", { exact: true }).scrollIntoViewIfNeeded();
  await expect(details(page).getByText("Spent", { exact: true })).toBeInViewport();
  await page.mouse.click(whole.x + 8, whole.y + whole.height / 2);
  await expect(details(page)).toHaveCount(0);
  await expect(detailsButton(page)).toBeFocused();
  done();
});
