/** The page of one task, at each step of its life and where it stands still, on the software factory's samples. */
import type { Page } from "@playwright/test";
import { expect, runFromNews, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const task = (page: Page) => page.locator("[data-factory-task]");
const properties = (page: Page) => page.getByRole("complementary", { name: "Properties" });
const checks = (page: Page) => task(page).getByRole("region", { name: "Checks", exact: true });

const STAGES = [
  { screen: "TaskPlanned", stage: "Planned", count: "0 of 3", worktree: false },
  { screen: "TaskBuilding", stage: "Building", count: "0 of 3", worktree: true },
  { screen: "TaskFailed", stage: "Testing", count: "1 of 3, 1 failed", worktree: true },
  { screen: "Task", stage: "In review", count: "3 of 3", worktree: true },
  { screen: "TaskDone", stage: "Done", count: "4 of 4", worktree: false },
];

for (const { screen, stage, count, worktree } of STAGES)
  test(`${screen} says where the task is and what works`, async ({ page }) => {
    const done = await open(page, screen);
    await expect(task(page).getByRole("heading", { level: 1 })).toHaveText("Refuse orders after closing");
    await expect(properties(page)).toContainText(stage);
    await expect(checks(page)).toContainText(count);
    // The key of the ticket is never cut.
    const key = properties(page).getByRole("button", { name: "CRT-733", exact: true }).first();
    await expect(key).toBeVisible();
    expect(await key.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    // Its files have a place of their own while it is worked on, and the status bar says where.
    await expect(properties(page).getByText("Worktree")).toHaveCount(worktree ? 1 : 0);
    await expect(page.getByText("orders.worktrees")).toHaveCount(worktree ? 1 : 0);
    done();
  });

test("the ticket is read in full on the page", async ({ page }) => {
  const done = await open(page, "TaskPlanned");
  const ticket = task(page).getByRole("region", { name: "Jira ticket" });
  await expect(ticket).toContainText("The guest is told the shop is closed");
  await ticket.getByRole("button", { name: "Less" }).press("Enter");
  await expect(ticket).not.toContainText("The guest is told the shop is closed");
  await expect(ticket.getByRole("button", { name: "Read" })).toBeFocused();
  done();
});

test("a ticket that was handed over is a planned task with its checks", async ({ page }) => {
  const done = await open(page, "TicketHanded");
  await expect(properties(page)).toContainText("Planned");
  await expect(checks(page)).toContainText("0 of 4");
  await expect(properties(page)).toContainText("CRT-820");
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
  await properties(page).getByRole("button", { name: "1 file, +3 −0" }).press("Enter");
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

test("finished work is tried in the Browser view, from the Lead's last words", async ({ page }) => {
  const done = await open(page, "TaskDone");
  await task(page).getByRole("button", { name: "Try It Yourself" }).press("Enter");
  await expect(page.getByRole("toolbar", { name: "Browser" })).toBeVisible();
  done();
});

for (const width of [760, 640])
  test(`who wrote a comment and where never overlap at ${width} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const done = await open(page, "Task");
    const headers = task(page).locator("[data-source] > header");
    await expect(headers.filter({ hasText: "Reviewer" })).toBeVisible();
    await expect(headers.filter({ hasText: "Noor Bakr" })).toBeVisible();
    const wrong = await headers.evaluateAll((all) =>
      all.flatMap((header) => {
        const name = header.querySelector("strong")!;
        // The group on the right is measured by what is in it.
        const parts = [...header.children].flatMap((c) => (c === header.lastElementChild ? [...c.children] : [c]));
        const boxes = parts.map((part) => ({ text: part.textContent, box: part.getBoundingClientRect() }));
        const outer = header.getBoundingClientRect();
        const over = (a: DOMRect, b: DOMRect) =>
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
        return [
          ...(name.scrollWidth > name.clientWidth ? [`${name.textContent} is cut`] : []),
          ...boxes.filter(({ box }) => box.right > outer.right + 0.5).map(({ text }) => `${text} sticks out`),
          ...boxes.flatMap((a, i) =>
            boxes
              .slice(i + 1)
              .filter((b) => over(a.box, b.box))
              .map((b) => `${a.text} over ${b.text}`),
          ),
        ];
      }),
    );
    expect(wrong).toEqual([]);
    done();
  });

test("what waits for the person is answered from the top of the properties", async ({ page }) => {
  const done = await open(page, "Permission");
  const need = properties(page).getByRole("button", { name: /Allow a change to a payment rule\?/ });
  await need.press("Enter");
  const question = page.getByRole("dialog");
  await question.getByRole("button", { name: "Allow for #50 Only" }).click();
  await expect(question).toHaveCount(0);
  await expect(need).toHaveCount(0);
  // The header says so at once.
  await expect(task(page).locator("header").first()).not.toContainText("Needs you");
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
  await expect(properties(page)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /#52 Refuse orders/ })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(properties(page)).toBeVisible();
  await expect(views.nth(1)).toHaveAttribute("aria-pressed", "false");
  done();
});

test("a ticket moves on from the page, and back", async ({ page }) => {
  const done = await open(page, "Task");
  await expect(properties(page)).toContainText("In Progress");
  await properties(page).getByRole("button", { name: "Move to Review" }).click();
  await expect(properties(page).getByRole("button", { name: "Move to Review" })).toHaveCount(0);
  await runFromNews(page, "Moved CRT-733 to Review", "Undo");
  await expect(properties(page)).toContainText("In Progress");
  done();
});

test("the menu of the branch copies it", async ({ page }) => {
  const done = await open(page, "Task");
  await properties(page)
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
  await expect(task(page).locator("[data-task-scroll]")).toBeFocused();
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
  await expect(properties(page)).toContainText("Building");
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
  const more = task(page).getByRole("button", { name: "More About This Task" });
  // The page that was opened has the keyboard.
  await expect(task(page).locator("[data-task-scroll]")).toBeFocused();
  await more.click();
  await page.getByRole("menuitem", { name: "Links to Other Tasks…" }).click();
  await expect(task(page)).toHaveAttribute("data-view", "links");
  await expect(task(page).locator("[data-task-scroll]")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(task(page)).toHaveAttribute("data-view", "place");
  await task(page)
    .getByRole("navigation", { name: "Views of the task" })
    .getByRole("button", { name: /^Usage/ })
    .click();
  await expect(task(page)).toHaveAttribute("data-view", "usage");
  await task(page).getByRole("button", { name: "Back to #52" }).click();
  await expect(task(page)).toHaveAttribute("data-view", "place");
  await expect(task(page).locator("[data-task-scroll]")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(task(page)).toHaveCount(0);
  done();
});

test("a task that is set aside leaves the board, with a way back", async ({ page }) => {
  const done = await open(page, "Task");
  await task(page).getByRole("button", { name: "More About This Task" }).click();
  await page.getByRole("menuitem", { name: "Set It Aside" }).click();
  await expect(task(page)).toHaveCount(0);
  await runFromNews(page, "#52 is set aside", "Undo");
  await expect(task(page).getByRole("heading", { level: 1 })).toHaveText("Refuse orders after closing");
  done();
});

test("a narrow tab keeps the whole page within reach", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  const done = await open(page, "Task");
  // The number and the name have the first line; the views stand under them.
  const name = task(page).getByRole("heading", { level: 1 });
  expect(await name.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await expect(task(page).getByText("#52", { exact: true }).first()).toBeInViewport();
  const wide = await task(page).evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(wide).toBeLessThanOrEqual(0);
  // What waits is not squeezed to make room; the rows under it scroll.
  await properties(page)
    .getByRole("button", { name: /Noor Bakr asks/ })
    .click({ trial: true });
  const box = properties(page).locator("> *").first();
  expect(await box.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
  await properties(page).getByText("Spent").scrollIntoViewIfNeeded();
  await expect(properties(page).getByText("Spent")).toBeInViewport();
  done();
});
