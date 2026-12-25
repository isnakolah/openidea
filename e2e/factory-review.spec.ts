/** The review of a colleague's pull request: picked, changed and sent, then followed until it can be merged. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  await expect(page.locator("[data-review='8790']")).toBeVisible();
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const merge = (page: Page) => page.getByRole("region", { name: "To merge" }).getByRole("status");

test("drafts are kept, dropped and changed, then sent with a vote", async ({ page }) => {
  const done = await open(page, "Review");
  await expect(page.getByRole("button", { name: "Send 3 Comments" })).toBeVisible();
  await expect(merge(page)).toHaveText("1 approval missing");

  // Drop a suggestion, and ask the question after all.
  const box = (id: string) => page.locator(`[data-finding=${id}]`).getByRole("checkbox");
  await box("f2").press("Space");
  await expect(page.getByRole("button", { name: "Send 2 Comments" })).toBeVisible();
  await box("f4").press("Space");
  await expect(page.getByRole("button", { name: "Send 3 Comments" })).toBeVisible();

  const first = page.locator("[data-finding=f1]");
  await first.getByRole("button", { name: "Change", exact: true }).click();
  await first.getByRole("textbox", { name: "Comment" }).fill("Return an empty list here.");
  await first.getByRole("button", { name: "Save" }).click();
  await expect(first).toContainText("Return an empty list here.");
  await expect(first.getByRole("button", { name: "Change", exact: true })).toBeFocused();

  await page.getByRole("button", { name: /^Your vote/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "Approve", exact: true }).click();
  await expect(page.getByText("A must fix is among them. Approve anyway?")).toBeVisible();
  await page.getByRole("button", { name: /^Your vote/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "Approve with Suggestions" }).click();

  await page.getByRole("button", { name: "Send 3 Comments" }).click();
  await expect(page.getByText("You voted Approve with Suggestions.")).toBeVisible();
  await expect(page.locator("[data-finding]")).toHaveCount(1);
  await expect(page.locator("[data-thread]")).toHaveCount(4);
  await expect(page.locator("[data-thread]", { hasText: "Return an empty list here." })).toBeVisible();
  await expect(merge(page)).toHaveText("3 comments open");
  // The keyboard is with the line that says it was sent.
  await expect(page.getByText(/^Sent to Azure DevOps at/)).toBeFocused();
  done();
});

test("the page takes the keyboard from its card, and Escape goes back to the board", async ({ page }) => {
  const done = await open(page, "Review");
  await page.getByRole("button", { name: "Back to the Board" }).click();
  const card = page.getByRole("button", { name: "Show allergens on the menu", exact: true });
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-review='8790'] [data-task-scroll]")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-review='8790']")).toBeHidden();
  await expect(card).toBeVisible();
  done();
});

test("a comment that is being written goes along with Send", async ({ page }) => {
  const done = await open(page, "Review");
  await page.getByRole("button", { name: "Write a Comment" }).click();
  await page.getByRole("textbox", { name: "Your comment" }).fill("Can the kitchen see this too?");
  await page.getByRole("button", { name: "Send 4 Comments" }).click();
  await expect(page.locator("[data-thread]", { hasText: "Can the kitchen see this too?" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Your comment" })).toHaveCount(0);
  done();
});

test("a deleted comment hands the keyboard to its neighbour", async ({ page }) => {
  const done = await open(page, "ReviewSent");
  await page
    .locator("[data-thread='pr:8790:312:1']")
    .getByRole("button", { name: "More About This Comment" })
    .press("Enter");
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.locator("[data-thread]")).toHaveCount(3);
  await expect(page.locator("[data-thread='pr:8790:313:1']")).toBeFocused();
  done();
});

test("the facts beside it are shown in full", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const done = await open(page, "Review");
  const aside = page.getByRole("complementary", { name: "Properties" });
  for (const text of ["Comments drafted", "Validation passed, 14:52", "None of yours open"]) {
    const value = aside.getByText(text, { exact: true });
    await expect(value).toBeVisible();
    expect(await value.evaluate((el) => el.scrollWidth <= el.clientWidth), text).toBe(true);
  }
  done();
});

test("the threads are resolved until it can be merged", async ({ page }) => {
  const done = await open(page, "ReviewSent");
  await expect(page.getByText("Replied to you", { exact: true })).toBeVisible();
  const active = page.locator("[data-thread][data-state=active]");
  // Three of the person's own and one of another reviewer.
  for (const left of [3, 2, 1, 0]) {
    await active.first().getByRole("button", { name: "Resolve", exact: true }).click();
    await expect(active).toHaveCount(left);
  }
  await expect(merge(page)).toHaveText("Ready");
  done();
});

test("a reply waits under its thread until it is posted", async ({ page }) => {
  const done = await open(page, "ReviewSent");
  const answered = page.locator("[data-thread='pr:8790:311:1']");
  await answered.getByRole("button", { name: "Reply on the Pull Request" }).click();
  const box = answered.getByRole("textbox", { name: "Reply to Noor" });
  await expect(box).toBeFocused();
  await box.fill("Thanks, that will do.");
  await page.keyboard.press("Enter");
  const waits = answered.getByRole("region", { name: "Not posted yet" });
  await expect(waits).toContainText("Thanks, that will do.");
  // It is the person's own review: nobody of the team reads it first.
  await expect(waits).not.toContainText("Lead");
  await expect(merge(page)).toHaveText("3 comments open");
  await waits.getByRole("button", { name: "More for This Reply" }).click();
  await page.getByRole("menuitem", { name: "Post and Resolve" }).click();
  await expect(waits).toHaveCount(0);
  await expect(answered).toHaveAttribute("data-state", "resolved");
  await expect(answered).toContainText("Thanks, that will do.");
  await expect(merge(page)).toHaveText("2 comments open");
  done();
});

test("the box says where a comment goes, and Enter sends it", async ({ page }) => {
  const done = await open(page, "ReviewSent");
  await page.getByRole("textbox", { name: "Ask the Reviewer about this pull request" }).fill("Is it worth an enum?");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Activity" })).toContainText("Is it worth an enum?");
  await expect(page.getByText("Is it worth an enum?")).toBeInViewport({ ratio: 1 });
  await expect(page.locator("[data-thread]")).toHaveCount(4);
  await page.getByRole("button", { name: "Where this comment goes" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemcheckbox", { name: "The Reviewer, Here" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitemcheckbox", { name: /Pull Request 8790/ })).toBeFocused();
  await page.keyboard.press("Enter");
  const box = page.getByRole("textbox", { name: "Comment on pull request 8790" });
  await expect(box).toBeFocused();
  await box.fill("Looks good to me.");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-thread]")).toHaveCount(5);
  await expect(page.locator("[data-thread]", { hasText: "Looks good to me." })).toBeInViewport({ ratio: 0.99 });
  done();
});

test("a small window keeps the vote and Send in reach", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  const done = await open(page, "ReviewDark");
  const send = page.getByRole("button", { name: "Send 3 Comments" });
  await send.scrollIntoViewIfNeeded();
  await expect(send).toBeInViewport({ ratio: 1 });
  done();
});

test("a reply that is half written survives Escape, and its button says so", async ({ page }) => {
  const done = await open(page, "ReviewSent");
  const answered = page.locator("[data-thread='pr:8790:311:1']");
  await answered.getByRole("button", { name: "Reply on the Pull Request" }).press("Enter");
  const box = answered.getByRole("textbox", { name: "Reply to Noor" });
  await box.fill("Thanks, that will");
  await box.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(answered).toBeVisible();
  await expect(answered.locator("button:focus")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("Thanks, that will");
  done();
});
