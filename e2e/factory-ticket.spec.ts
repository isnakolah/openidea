/** The one page of a ticket: alone, handed over, on the team's task, moved in Jira, and with Jira out of reach. */
import type { Page } from "@playwright/test";
import { expect, runFromNews, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}
const ticket = (page: Page, key = "CRT-820") => page.locator(`[data-ticket="${key}"]`);
const task = (page: Page, id: number) => page.locator(`[data-factory-task="${id}"]`);
const chip = (page: Page) => page.locator("[data-factory-task] [data-chip]");
const box = (page: Page) => page.getByRole("form", { name: "Write a Comment" }).getByRole("textbox");
/** The box writes to the team first. */
const toJira = (page: Page) =>
  page.getByRole("form", { name: "Write a Comment" }).getByRole("button", { name: "Jira", exact: true }).press("Enter");
const overview = (page: Page) => page.getByRole("region", { name: "Overview", exact: true });

for (const screen of "Ticket TicketLong TicketDraft TicketLinked TicketFollow TicketOffline TicketHanded TicketNew TicketFollowed".split(
  " ",
))
  test(`${screen} opens`, async ({ page }) => (await open(page, screen))());

test("Hand to Team changes what the page says, and not the page", async ({ page }) => {
  const done = await open(page, "TicketNew");
  const tabs = page.getByRole("tablist", { name: "Editor tabs" }).getByRole("tab");
  const before = await tabs.count();
  await expect(chip(page)).toHaveText("To Do");
  // The same elements are there afterwards.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll("[data-factory-task], [data-chip]"))
      el.toggleAttribute("data-same", true);
  });
  await page.getByRole("button", { name: "Hand to Team" }).press("Enter");
  await expect(page.locator("[data-ticket]")).toHaveCount(0);
  await expect(chip(page)).toHaveText("Planned");
  await expect(page.locator("[data-factory-task][data-same]")).toHaveCount(1);
  await expect(page.locator("[data-chip][data-same]")).toHaveCount(1);
  await expect(tabs).toHaveCount(before);
  // The keyboard is on the page, not nowhere.
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest("[data-factory-task]"))).toBe(true);
  await expect(page.locator("[data-status-news]").filter({ hasText: /is handed to the team\./ })).toBeVisible();
  done();
});

test("Undo of Hand to Team is on the board, where the ticket is the person's again", async ({ page }) => {
  const done = await open(page, "Ticket");
  await ticket(page).getByRole("button", { name: "Hand to Team" }).press("Enter");
  await expect(chip(page)).toHaveText("Planned");
  await runFromNews(page, "CRT-820 is handed to the team.", "Undo");
  const card = page.locator("[data-factory-board] [data-card='57']").filter({ visible: true });
  await expect(card).toHaveAttribute("data-mirror", "assigned");
  await expect(card.getByRole("button", { name: "Hand to Team", exact: true })).toBeEnabled();
  await expect(page.locator("[data-factory-task]").filter({ visible: true })).toHaveCount(0);
  await expect(card.locator("> button")).toBeFocused();
  done();
});

test("a ticket the team works on opens the task, with its question", async ({ page }) => {
  const done = await open(page, "TicketLinked");
  await expect(page.locator("[data-ticket]")).toHaveCount(0);
  await expect(chip(page)).toHaveText("Needs you");
  await overview(page).getByRole("button", { name: "Answer", exact: true }).press("Enter");
  await task(page, 52).locator("[data-question]").getByRole("button", { name: "Add It" }).press("Enter");
  await expect(chip(page)).not.toHaveText("Needs you");
  done();
});

test("a ticket and its task have one tab, whichever of them a link names", async ({ page }) => {
  const done = await open(page, "TicketLinked");
  const tabs = page.getByRole("tablist", { name: "Editor tabs" }).getByRole("tab");
  const before = await tabs.count();
  await page.evaluate(async () => {
    const path = "/src/platform/actions.ts";
    const { executeAction } = await import(path);
    await executeAction("factory.task.open", { task: 52 });
    await executeAction("factory.ticket.open", { key: "CRT-733" });
  });
  await expect(task(page, 52)).toBeVisible();
  await expect(tabs).toHaveCount(before);
  done();
});

test("a long comment opens with its table, steps, quote and code", async ({ page }) => {
  const done = await open(page, "TicketLong");
  const activity = ticket(page).getByRole("region", { name: "Activity", exact: true });
  await expect(activity.getByRole("cell", { name: "Partly cooked" })).toBeVisible();
  await expect(activity.getByText("409 Conflict")).toBeVisible();
  await expect(activity.getByRole("button", { name: "cancel-flow.png" }).first()).toBeVisible();
  done();
});

test("the Lead drafts a comment and the person posts it", async ({ page }) => {
  const done = await open(page, "Ticket");
  await toJira(page);
  await ticket(page).getByRole("button", { name: "Lead Drafts It" }).click();
  await expect(box(page)).toHaveValue(/^Summary so far/);
  // What the Lead wrote is not sent by the key that sends one's own words.
  await box(page).press("ControlOrMeta+Enter");
  await expect(box(page)).toHaveValue("");
  await expect(ticket(page).getByRole("region", { name: "Activity", exact: true })).toContainText("Summary so far");
  done();
});

test("the status moves from the keyboard, and focus comes back to it", async ({ page }) => {
  const done = await open(page, "Ticket");
  const status = ticket(page).getByRole("button", { name: /^Status:/ });
  await status.press("Enter");
  await expect(page.getByRole("menuitem", { name: "In Progress" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(status).toBeFocused();
  await status.press("Enter");
  await page.getByRole("menuitem", { name: "In Progress" }).press("Enter");
  const moved = ticket(page).getByRole("button", { name: "Status: In Progress" });
  await expect(moved).toBeVisible();
  await expect(moved).toBeFocused();
  done();
});

test("a status move shows in the header, in the overview and on the board, and Undo takes it back", async ({
  page,
}) => {
  const done = await open(page, "Ticket");
  await ticket(page)
    .getByRole("button", { name: /^Status:/ })
    .click();
  await page.getByRole("menuitem", { name: "In Progress" }).click();
  await expect(ticket(page).getByText(/^Yours in Jira, in progress\./)).toBeVisible();
  await expect(chip(page)).toHaveText("In Progress");
  await runFromNews(page, "Moved CRT-820 to In Progress.", "Undo");
  await expect(ticket(page).getByText(/^Yours in Jira, not started\./)).toBeVisible();
  await expect(ticket(page).getByRole("button", { name: "Status: To Do" })).toBeVisible();
  await ticket(page)
    .getByRole("button", { name: /^Status:/ })
    .click();
  await page.getByRole("menuitem", { name: "In Progress" }).click();
  await expect(ticket(page).getByText(/^Yours in Jira, in progress\./)).toBeVisible();
  await ticket(page).getByRole("button", { name: "Back to the Board" }).click();
  await expect(page.locator("[data-card='57']").filter({ visible: true })).toContainText("In Progress");
  done();
});

test("Undo of Stop Following puts the card back where it was", async ({ page }) => {
  const done = await open(page, "TicketFollow");
  await ticket(page, "CRT-806").getByRole("button", { name: "Stop Following" }).press("Enter");
  const card = page.locator("[data-card='58']").filter({ visible: true });
  await expect(ticket(page, "CRT-806").getByRole("button", { name: "Stop Following" })).toHaveCount(0);
  // The page stays, and can still be read.
  await expect(ticket(page, "CRT-806").getByRole("heading", { level: 1 })).toBeVisible();
  // So does the keyboard, on the way back.
  await expect(ticket(page, "CRT-806").getByRole("button", { name: "Follow Again" })).toBeFocused();
  await runFromNews(page, "You no longer follow CRT-806.", "Undo");
  await expect(ticket(page, "CRT-806").getByRole("button", { name: "Stop Following" })).toBeVisible();
  await ticket(page, "CRT-806").getByRole("button", { name: "Back to the Board" }).click();
  await expect(card).toContainText("In Progress");
  expect(await card.evaluate((el) => el.closest("[data-column], [data-lane]")?.outerHTML.slice(0, 200))).toMatch(
    /building/,
  );
  done();
});

test("Lead Drafts It pressed twice keeps the draft, with the keyboard in it", async ({ page }) => {
  const done = await open(page, "Ticket");
  await toJira(page);
  await ticket(page).getByRole("button", { name: "Lead Drafts It" }).focus();
  await page.keyboard.press("Enter");
  await expect(box(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveValue(/^Summary so far/);
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveValue(/^Summary so far/);
  await expect(ticket(page).getByRole("listitem").filter({ hasText: "Summary so far" })).toHaveCount(0);
  done();
});

test("the tab is named after the ticket", async ({ page }) => {
  await open(page, "Ticket");
  await expect(page.getByRole("tab", { name: "CRT-820 Guests can cancel an order" })).toBeVisible();
  await open(page, "TicketLinked");
  await expect(page.getByRole("tab", { name: "CRT-733 Refuse orders after closing" })).toBeVisible();
});

test("a comment is posted from the keyboard", async ({ page }) => {
  const done = await open(page, "Ticket");
  await toJira(page);
  await box(page).fill("I'll ask support for the numbers.");
  await box(page).press("Enter");
  await expect(box(page)).toHaveValue("");
  await expect(ticket(page).getByText("I'll ask support for the numbers.")).toBeVisible();
  done();
});

test("while Jira is out of reach the ticket stays readable, and Try Again reads it", async ({ page }) => {
  // The copy the page runs: a server that saw an edit gives it another address.
  let scene = "";
  page.on("request", (r) => {
    if (r.url().includes("/factory/sample/scene.ts")) scene = r.url();
  });
  const done = await open(page, "TicketOffline");
  const alert = ticket(page).getByRole("alert");
  await expect(alert).toContainText("Jira can't be read right now.");
  await expect(ticket(page).getByRole("button", { name: "as read at 14:40" })).toBeVisible();
  await expect(ticket(page).getByRole("button", { name: "Hand to Team" })).toBeVisible();
  await page.evaluate(async (path) => {
    const { currentScene } = await import(path);
    currentScene().jiraDown = null;
  }, scene);
  await alert.getByRole("button", { name: "Try Again" }).click();
  await expect(alert).toHaveCount(0);
  await expect(ticket(page).getByRole("button", { name: /^read/ })).toBeFocused();
  await expect(box(page)).toBeVisible();
  done();
});

test("a narrow page keeps which ticket it is, what to do with it, Details and More", async ({ page }) => {
  const done = await open(page, "TicketNew");
  await page.setViewportSize({ width: 900, height: 700 });
  const whole = page.locator("[data-ticket]");
  expect(await whole.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  expect((await whole.getByRole("heading", { level: 1 }).boundingBox())!.width).toBeGreaterThanOrEqual(120);
  await expect(whole.getByRole("button", { name: "Hand to Team" })).toBeInViewport({ ratio: 1 });
  await expect(whole.getByRole("button", { name: "More About This Ticket" })).toBeInViewport({ ratio: 1 });
  const details = whole.getByRole("complementary", { name: "Details", exact: true });
  await expect(details).toHaveCount(0);
  await whole.getByRole("button", { name: "Details", exact: true }).press("Enter");
  await expect(details).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await expect(whole.getByRole("button", { name: "Details", exact: true })).toBeFocused();
  done();
});

test("the menu of a ticket copies its key and its name", async ({ page }) => {
  const done = await open(page, "TicketFollowed");
  await page.getByRole("button", { name: "More About This Ticket" }).press("Enter");
  for (const name of ["Hand to Team", "Open in Jira", "Copy Key", "Copy Name", "Read Again from Jira"])
    // oxlint-disable-next-line no-await-in-loop -- one menu
    await expect(page.getByRole("menuitem", { name, exact: true })).toBeVisible();
  done();
});

test("work others did stands with the ticket, on its card and beside it", async ({ page }) => {
  const done = await open(page, "TicketFollow");
  const linked = ticket(page, "CRT-806")
    .getByRole("complementary", { name: "Details", exact: true })
    .locator("[data-work]");
  const conversation = ticket(page, "CRT-806").locator("[data-work='conversation']").getByRole("button").first();
  await expect(linked.first()).toBeVisible();
  // Why it is there is in the tooltip.
  await expect(conversation).toHaveAttribute("data-tooltip", /Linked because its worktree is named after it/);
  await ticket(page, "CRT-806").getByRole("button", { name: "Back to the Board" }).click();
  const card = page.locator("[data-card='58']").filter({ visible: true });
  await expect(card.locator("[data-work]")).toHaveText("Claude Code is on it");
  const inside = await card.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(inside).toBeLessThanOrEqual(1);
  await card.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Open CRT-806 in Jira" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /link/i })).toHaveCount(0);
  done();
});

test("a criterion with code and another ticket's key stays one sentence", async ({ page }) => {
  const done = await open(page, "TicketFollow");
  const row = ticket(page, "CRT-806").getByRole("listitem").filter({ hasText: "leaves out what a guest cancelled" });
  /** How far each line of the sentence begins from where the sentence does. */
  const indents = () =>
    row.evaluate((el) => {
      const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      const rects: DOMRect[] = [];
      while (texts.nextNode()) {
        range.selectNodeContents(texts.currentNode);
        rects.push(...range.getClientRects());
      }
      const lines: DOMRect[][] = [];
      for (const r of rects.filter((r) => r.width > 0).sort((x, y) => x.top - y.top)) {
        const line = lines.find((l) => Math.abs(l[0]!.top - r.top) < 8);
        if (line) line.push(r);
        else lines.push([r]);
      }
      const left = Math.min(...rects.map((r) => r.left));
      return lines.map((l) => Math.min(...l.map((r) => r.left)) - left);
    });
  // Its words go on after the code and wrap under it, not in a column beside it.
  for (const by of await indents()) expect(by).toBeLessThan(6);
  await page.setViewportSize({ width: 700, height: 700 });
  await expect.poll(async () => (await indents()).length).toBeGreaterThan(1);
  for (const by of await indents()) expect(by).toBeLessThan(6);
  expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  done();
});

test("the ticket's panel leads to a comment in Jira", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const done = await open(page, "Task");
  await page.getByRole("button", { name: "Comment on CRT-733 in Jira, as you" }).click();
  await expect(page.locator("textarea:focus")).toBeVisible();
  await expect(page.getByRole("button", { name: "Jira", exact: true, pressed: true })).toHaveCount(1);
  done();
});
