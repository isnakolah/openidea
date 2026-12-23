/** The page of a Jira ticket: handing it over, answering, commenting, moving it, and Jira out of reach. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}
const ticket = (page: Page, key = "CRT-820") => page.locator(`[data-ticket="${key}"]`);
const box = (page: Page) => page.getByRole("textbox", { name: /^Comment in Jira/ });

for (const screen of "Ticket TicketLong TicketDraft TicketLinked TicketFollow TicketOffline TicketHanded".split(" "))
  test(`${screen} opens`, async ({ page }) => (await open(page, screen))());

test("Hand to Team lands on the new task", async ({ page }) => {
  const done = await open(page, "Ticket");
  await ticket(page).getByRole("button", { name: "Hand to Team" }).press("Enter");
  await expect(ticket(page)).toHaveCount(0);
  await expect(page.locator("[data-factory-task='57']")).toBeVisible();
  // The keyboard is on the task's page, not nowhere.
  await expect
    .poll(() => page.evaluate(() => !!document.activeElement?.closest("[data-factory-task='57']")))
    .toBe(true);
  done();
});

test("a linked ticket's question is answered from its Needs you", async ({ page }) => {
  const done = await open(page, "TicketLinked");
  const linked = ticket(page, "CRT-733");
  await expect(linked.getByText("It waits for you: Add opensAt to the refusal?")).toBeVisible();
  await linked
    .getByRole("complementary")
    .getByRole("button", { name: /Add opensAt to the refusal/ })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Add It" }).click();
  await expect(linked.getByText("It waits for you: Add opensAt to the refusal?")).toHaveCount(0);
  done();
});

test("a long comment opens with its table, steps, quote and code", async ({ page }) => {
  const done = await open(page, "Ticket");
  const comments = ticket(page).getByRole("region", { name: "Comments" });
  await comments.locator("li button[aria-expanded=false]:not([aria-haspopup])").first().click();
  await expect(comments.getByRole("cell", { name: "Partly cooked" })).toBeVisible();
  await expect(comments.getByText("409 Conflict")).toBeVisible();
  await expect(comments.getByRole("button", { name: "cancel-flow.png" })).toBeVisible();
  done();
});

test("the Lead drafts a comment and the person posts it", async ({ page }) => {
  const done = await open(page, "Ticket");
  await ticket(page).getByRole("button", { name: "Lead Drafts It" }).click();
  await expect(box(page)).toHaveValue(/^Summary so far/);
  await ticket(page).getByRole("button", { name: "Comment in Jira", exact: true }).click();
  await expect(box(page)).toHaveValue("");
  await expect(ticket(page).getByRole("region", { name: "Comments" })).toContainText("Summary so far");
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

test("a status move shows in the banner and on the board, and Undo takes it back", async ({ page }) => {
  const done = await open(page, "Ticket");
  await ticket(page)
    .getByRole("button", { name: /^Status:/ })
    .click();
  await page.getByRole("menuitem", { name: "In Progress" }).click();
  await expect(ticket(page).getByText("Yours in Jira, in progress")).toBeVisible();
  await page
    .getByRole("status")
    .filter({ hasText: "Moved CRT-820 to In Progress" })
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(ticket(page).getByText("Yours in Jira, not started")).toBeVisible();
  await expect(ticket(page).getByRole("button", { name: "Status: To Do" })).toBeVisible();
  await ticket(page)
    .getByRole("button", { name: /^Status:/ })
    .click();
  await page.getByRole("menuitem", { name: "In Progress" }).click();
  await expect(ticket(page).getByText("Yours in Jira, in progress")).toBeVisible();
  await ticket(page).getByRole("button", { name: "Back to the Board" }).click();
  await expect(page.locator("[data-card='57']").filter({ visible: true })).toContainText("In Progress");
  done();
});

test("Undo of Stop Following puts the card back where it was", async ({ page }) => {
  const done = await open(page, "TicketFollow");
  await ticket(page, "CRT-806").getByRole("button", { name: "Stop Following" }).press("Enter");
  const card = page.locator("[data-card='58']").filter({ visible: true });
  await expect(card).toHaveCount(0);
  await page
    .getByRole("status")
    .filter({ hasText: "You no longer follow CRT-806." })
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(card).toContainText("In Progress");
  expect(await card.evaluate((el) => el.closest("[data-column], [data-lane]")?.outerHTML.slice(0, 200))).toMatch(
    /building/,
  );
  done();
});

test("Lead Drafts It pressed twice keeps the draft, with the keyboard in it", async ({ page }) => {
  const done = await open(page, "Ticket");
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
  await expect(page.getByRole("tab", { name: "CRT-733 Late orders are accepted after closing" })).toBeVisible();
});

test("the team's question about a comment is answered at the comment", async ({ page }) => {
  const done = await open(page, "TicketLinked");
  const comment = ticket(page, "CRT-733").getByRole("article", { name: "Comment by Ida Holm" });
  await comment.getByRole("button", { name: "Add It" }).press("Enter");
  await expect(ticket(page, "CRT-733").getByText("It waits for you: Add opensAt to the refusal?")).toHaveCount(0);
  done();
});

test("a comment is posted from the keyboard", async ({ page }) => {
  const done = await open(page, "Ticket");
  await box(page).fill("I'll ask support for the numbers.");
  await expect(ticket(page).getByText(/posts to CRT-820 as you$/)).toBeVisible();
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
  await expect(box(page)).toHaveCount(0);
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

test("a narrow page puts the details below the ticket", async ({ page }) => {
  const done = await open(page, "Ticket");
  await page.setViewportSize({ width: 800, height: 700 });
  const wide = await ticket(page).evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(wide).toBeLessThanOrEqual(1);
  // Which ticket it is stays readable.
  await page.setViewportSize({ width: 700, height: 600 });
  const title = ticket(page).getByRole("heading", { level: 1 });
  expect((await title.boundingBox())!.width).toBeGreaterThan(60);
  const banner = (await ticket(page).getByText("The team leaves it alone until you hand it over.").boundingBox())!;
  const whole = (await ticket(page).boundingBox())!;
  expect(banner.x + banner.width).toBeLessThanOrEqual(whole.x + whole.width);
  done();
});

test("work others did stands with the ticket, on its card and beside it", async ({ page }) => {
  const done = await open(page, "TicketFollow");
  const linked = ticket(page, "CRT-806").getByRole("complementary").locator("[data-work]");
  await expect(linked).toHaveCount(3);
  await expect(linked.first()).toContainText("Claude Code · its worktree is named after it");
  await ticket(page, "CRT-806").getByRole("button", { name: "Back to the Board" }).click();
  const card = page.locator("[data-card='58']").filter({ visible: true });
  await expect(card.locator("[data-work]")).toHaveText("Claude Code is on it");
  const inside = await card.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(inside).toBeLessThanOrEqual(1);
  await card.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Open in Jira" })).toBeVisible();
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
