/** The Lead's side window: one conversation on every page, and what waits for the person over its box. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const side = (page: Page) => page.locator("[data-toolwindow=agents]");
const dock = (page: Page) => side(page).getByRole("region", { name: "Waits for you" });
const box = (page: Page) => side(page).getByRole("textbox", { name: "Message", exact: true });
const context = (page: Page) => side(page).getByRole("group", { name: "The Lead sees what is on your screen" });

/** What the sample was asked last. */
const asked = (page: Page) =>
  page.evaluate(async () => {
    const path = "/src/features/factory/sample/scene.ts";
    const { currentScene } = await import(path);
    const last = currentScene().factory.leadTalk.at(-1);
    return { text: last.text as string, about: last.about };
  });

for (const screen of ["Lead", "LeadDark", "LeadTask", "LeadWorktree", "LeadHandover", "LeadDown"])
  test(`${screen} opens with the same dock`, async ({ page }) => {
    const done = await open(page, screen);
    await expect(dock(page)).toContainText("2 blocking");
    await expect(dock(page)).toContainText("1 not blocking");
    done();
  });

test("the board's window says who it is, where the plan stands and what waits in Health", async ({ page }) => {
  const done = await open(page, "Lead");
  await expect(side(page).getByRole("button", { name: /^Lead/ })).toContainText("the whole board");
  await expect(side(page)).toContainText("3 suggestions wait in Health.");
  await expect(context(page)).toHaveCount(0);
  await side(page)
    .getByRole("button", { name: /^Plan.*stage 5 of 9/ })
    .click();
  await expect(page.getByRole("heading", { name: "Usable checkout and menu" })).toBeVisible();
  done();
});

test("questions are answered from the dock with the keyboard, one after the other", async ({ page }) => {
  const done = await open(page, "Lead");
  await dock(page).getByRole("button", { name: "Add It" }).press("Enter");
  const next = dock(page).getByRole("group", { name: "Change the payment rule for deposits?" });
  await expect(next).toBeVisible();
  await expect(next.getByRole("heading")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(next.getByRole("button", { name: "Allow for #50 Only" })).toBeFocused();
  await expect(dock(page)).toContainText("1 blocking");
  await next.getByRole("button", { name: "Ask for Changes" }).press("Enter");
  await page.keyboard.type("Only above 200");
  await page.keyboard.press("Enter");
  await expect(next).toHaveCount(0);
  await expect(dock(page)).not.toContainText(/\d blocking/);
  done();
});

test("what does not block can wait, and the message box is next when nothing is left", async ({ page }) => {
  const done = await open(page, "Lead");
  await expect(dock(page).getByRole("button", { name: "Later" })).toHaveCount(0);
  await dock(page)
    .getByRole("button", { name: /Keep the old photo sizes/ })
    .press("Enter");
  await dock(page).getByRole("button", { name: "Later" }).press("Enter");
  await expect(dock(page)).not.toContainText("not blocking");
  await dock(page).getByRole("button", { name: "Add It" }).press("Enter");
  await dock(page).getByRole("button", { name: "Allow for #50 Only" }).press("Enter");
  await expect(dock(page)).toHaveCount(0);
  await expect(box(page)).toBeFocused();
  done();
});

test("a message from a task says where it was written, and may be about another one", async ({ page }) => {
  const done = await open(page, "LeadTask");
  await expect(context(page)).toContainText("#52 Refuse orders after closing");
  await expect(side(page)).toContainText("Ask the Lead about #52, or any task");
  await box(page).fill("how is #50 going?");
  await box(page).press("Enter");
  await expect(side(page).getByRole("log")).toContainText("how is #50 going?");
  expect(await asked(page)).toMatchObject({ text: "how is #50 going?", about: { task: 52 } });
  await context(page).getByRole("button", { name: "Leave It Out" }).click();
  await expect(context(page)).toHaveCount(0);
  await box(page).fill("and the rest?");
  await box(page).press("Enter");
  await expect(side(page).getByRole("log")).toContainText("and the rest?");
  expect(await asked(page)).toMatchObject({ text: "and the rest?", about: null });
  done();
});

test("what was handed to another task is said here, and opens there", async ({ page }) => {
  const done = await open(page, "LeadHandover");
  await page.evaluate(async () => {
    const path = "/src/platform/actions.ts";
    const { executeAction } = await import(path);
    await executeAction("factory.task.open", { task: 52 });
  });
  await expect(context(page)).toContainText("#52 Refuse orders after closing");
  await side(page).getByRole("button", { name: "Your note is on #50, for the Builder" }).click();
  await expect(page.getByRole("heading", { name: /Deposits for large bookings/ })).toBeVisible();
  await expect(side(page).getByRole("log")).toContainText("tell its Builder that cash stays as it is");
  done();
});

test("a file in a task's worktree is named with the worktree", async ({ page }) => {
  const done = await open(page, "LeadWorktree");
  await expect(context(page)).toContainText("OrderService.cs, in worktree CRT-733");
  await expect(side(page)).toContainText("Message the Lead");
  done();
});

test("something taken to the Lead stands over the box and goes with the message", async ({ page }) => {
  const done = await open(page, "LeadTask");
  await page.evaluate(async () => {
    const path = "/src/features/factory/board/leadAsk.ts";
    const { askLeadAbout } = await import(path);
    askLeadAbout({ label: "A comment in CRT-733", text: "When do they open again?", task: 52 });
  });
  const quote = side(page).getByRole("group", { name: "You ask about this" });
  await expect(quote).toContainText("A comment in CRT-733");
  await expect(box(page)).toBeFocused();
  await page.keyboard.type("What do we answer?");
  await page.keyboard.press("Enter");
  await expect(quote).toHaveCount(0);
  expect(await asked(page)).toMatchObject({
    about: { quote: { label: "A comment in CRT-733", text: "When do they open again?", task: 52 } },
  });
  done();
});

test("a silent Lead is said on the board and in its window, and started again", async ({ page }) => {
  const done = await open(page, "LeadDown");
  await expect(side(page).getByRole("button", { name: /^Lead/ })).toContainText("not answering");
  await expect(side(page)).toContainText("Not delivered yet. It is sent when the Lead answers again");
  await expect(page.locator("[data-lane=planned]")).toBeVisible();
  const restart = page.getByRole("button", { name: "Restart the Lead on Opus 5.6" });
  await expect(restart).toHaveCount(2);
  await restart.first().click();
  await expect(restart).toHaveCount(0);
  await expect(side(page).getByRole("button", { name: /^Lead/ })).toContainText("the whole board");
  done();
});
