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
  await page.getByRole("button", { name: "Add It" }).click();
  await expect(linked.getByText("It waits for you: Add opensAt to the refusal?")).toHaveCount(0);
  done();
});

test("a long comment opens with its table, steps, quote and code", async ({ page }) => {
  const done = await open(page, "Ticket");
  const comments = ticket(page).getByRole("region", { name: "Comments" });
  await comments.locator("li button[aria-expanded=false]:not([aria-haspopup])").first().click();
  await expect(comments.getByRole("cell", { name: "Partly cooked" })).toBeVisible();
  await expect(comments.getByText("409 Conflict")).toBeVisible();
  await expect(comments.getByRole("link", { name: "cancel-flow.png" })).toBeVisible();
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
  await expect(ticket(page).getByRole("button", { name: "Status: In Progress" })).toBeVisible();
  done();
});

test("a comment is posted from the keyboard", async ({ page }) => {
  const done = await open(page, "Ticket");
  await box(page).fill("I'll ask support for the numbers.");
  await box(page).press("ControlOrMeta+Enter");
  await expect(box(page)).toHaveValue("");
  await expect(ticket(page).getByText("I'll ask support for the numbers.")).toBeVisible();
  done();
});

test("while Jira is out of reach the ticket stays readable, and Try Again reads it", async ({ page }) => {
  const done = await open(page, "TicketOffline");
  const alert = ticket(page).getByRole("alert");
  await expect(alert).toContainText("Jira can't be read right now.");
  await expect(box(page)).toHaveCount(0);
  await expect(ticket(page).getByRole("button", { name: "Hand to Team" })).toBeVisible();
  await page.evaluate(async () => {
    const path = "/src/features/factory/sample/scene.ts";
    const { currentScene } = await import(path);
    currentScene().jiraDown = null;
  });
  await alert.getByRole("button", { name: "Try Again" }).click();
  await expect(alert).toHaveCount(0);
  await expect(box(page)).toBeVisible();
  done();
});

test("a narrow page puts the details below the ticket", async ({ page }) => {
  const done = await open(page, "Ticket");
  await page.setViewportSize({ width: 800, height: 700 });
  const wide = await ticket(page).evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(wide).toBeLessThanOrEqual(1);
  done();
});
