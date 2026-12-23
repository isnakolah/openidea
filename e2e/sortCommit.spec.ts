/** Sort and Commit… in the Commit window: read, look, edit, create and undo. Nothing is pushed. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string, width = 1440, height = 900) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const commitWindow = (page: Page) => page.locator('[data-toolwindow="commit"]');
const sort = (page: Page) => commitWindow(page).getByRole("button", { name: /Sort and Commit…/ });
const plan = (page: Page) => page.getByRole("region", { name: "Sort and Commit" });
const file = (page: Page, name: string) => plan(page).getByRole("option", { name: new RegExp(`^${name}`) });
const create = (page: Page) => plan(page).getByRole("button", { name: /^Create \d Commits?$/ });

test("changes become two commits and come back, by keyboard alone", async ({ page }) => {
  const done = await open(page, "CommitOwn");
  await sort(page).focus();
  await page.keyboard.press("Enter");
  await expect(create(page)).toBeFocused();
  await expect(create(page)).toHaveText("Create 2 Commits");
  await expect(plan(page)).toContainText("Not pushed");

  await file(page, "Booking.cs").focus();
  await page.keyboard.press("F2");
  const field = plan(page).getByRole("textbox", { name: "Commit message" });
  await expect(field).toBeFocused();
  await page.keyboard.type("Keep a note with each booking");
  await page.keyboard.press("Enter");
  await expect(plan(page).getByRole("group", { name: "Keep a note with each booking" })).toBeVisible();
  await expect(file(page, "Booking.cs")).toBeFocused();

  await page.keyboard.press("End");
  await page.keyboard.press("ArrowUp");
  await expect(file(page, "todo.txt")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(
    plan(page)
      .getByRole("group")
      .first()
      .getByRole("option", { name: /^todo\.txt/ }),
  ).toBeFocused();
  await page.keyboard.press("Space");
  await expect(file(page, "todo.txt")).toBeFocused();
  await expect(plan(page).getByRole("group").first()).not.toContainText("todo.txt");

  await page.keyboard.press("ControlOrMeta+Enter");
  const said = page.getByText("2 commits on main. Nothing was pushed.").first();
  await expect(said).toBeVisible();
  await expect(sort(page)).toBeFocused();
  await page.getByRole("button", { name: "Undo", exact: true }).first().press("Enter");
  await expect(create(page)).toHaveText("Create 2 Commits");
  await expect(plan(page).getByRole("group", { name: "Keep a note with each booking" })).toBeVisible();
  done();
});

test("Escape closes the plan, and the message that was typed is still there", async ({ page }) => {
  const done = await open(page, "CommitOwn");
  const message = commitWindow(page).getByRole("textbox", { name: /Commit Message/i });
  await message.click();
  await page.keyboard.type("What I had written");
  await sort(page).click();
  await expect(create(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(plan(page)).toHaveCount(0);
  await expect(sort(page)).toBeFocused();
  await expect(message).toContainText("What I had written");
  done();
});

test("a file goes to the other commit by its menu", async ({ page }) => {
  const done = await open(page, "CommitOwnPlan");
  await file(page, "BookingStore.cs").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to “Show the note in the staff view”" }).click();
  await expect(
    plan(page)
      .getByRole("group")
      .nth(1)
      .getByRole("option", { name: /^BookingStore\.cs/ }),
  ).toBeVisible();
  done();
});

test("a file with a secret stays out, and its value is not on the page", async ({ page }) => {
  const done = await open(page, "CommitOwnPlan");
  await file(page, "\\.env\\.test").click();
  await expect(page.locator(".cm-content").last()).toContainText("••••••••");
  await page.keyboard.press("Space");
  await expect(file(page, "\\.env\\.test, Holds a key")).toBeVisible();
  done();
});

test("the line above the diff says why a file is left out, and takes it in", async ({ page }) => {
  const done = await open(page, "CommitOwnPlan", 1100);
  await file(page, "OrderService.cs").click();
  const line = page.getByRole("group", { name: "Left out" });
  await expect(line).toBeVisible();
  await expect(page.getByRole("toolbar", { name: "Diff" })).toContainText("Left out, 1/3 files");
  expect(await line.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const [above, tools] = [await line.boundingBox(), await page.getByRole("toolbar", { name: "Diff" }).boundingBox()];
  expect(above!.y + above!.height).toBeLessThanOrEqual(tools!.y + 1);
  await line.getByRole("button", { name: "Include", exact: true }).click();
  await expect(line).toHaveCount(0);
  await expect(
    plan(page)
      .getByRole("group")
      .first()
      .getByRole("option", { name: /^OrderService\.cs/ }),
  ).toBeFocused();

  await file(page, "\\.env\\.test").click();
  await expect(page.getByRole("button", { name: "Not a Secret" })).toBeVisible();
  done();
});

for (const [name, width, narrow] of [
  ["1440", 1440, false],
  ["1100", 1100, false],
  ["900", 900, false],
  ["a Commit window of 260 px", 1440, true],
] as const)
  test(`the plan fits at ${name}`, async ({ page }) => {
    const done = await open(page, "CommitOwnPlan", width);
    await expect(page.locator("html")).toHaveAttribute("data-theme", /light/);
    await expect(create(page)).toBeVisible();
    if (narrow) await plan(page).evaluate((el) => (el.style.maxWidth = "260px"));
    const wide = await plan(page).evaluate((root) =>
      [root, ...root.querySelectorAll<HTMLElement>("[role=option], [role=group], footer, h3")]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.textContent),
    );
    expect(wide).toEqual([]);
    const box = (await create(page).boundingBox())!;
    expect(box.height).toBe(24);
    done();
  });
