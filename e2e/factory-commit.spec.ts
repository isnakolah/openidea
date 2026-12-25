/** Software Factory: the sorted commits in a task's Changes view. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** The start of the value that the scenes plant, with a letter of it that must have been masked. */
const PLANTED = new RegExp(`${"EXAM"}${"PLE-"}\\w`);

async function open(page: Page, screen: string, width = 1440, height = 900) {
  const errors: string[] = [];
  const said: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  page.on("console", (m) => said.push(m.text()));
  await page.setViewportSize({ width, height });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return async () => {
    expect(errors, "uncaught page errors").toEqual([]);
    // Titles, tooltips and labels are attributes, so the markup has them too.
    expect(await page.content(), "no secret on the page").not.toMatch(PLANTED);
    expect(said.join("\n"), "no secret in the log").not.toMatch(PLANTED);
  };
}

const list = (page: Page) => page.getByRole("region", { name: "Changed files" });
const row = (page: Page, name: string) => list(page).getByRole("listitem").filter({ hasText: name });
const file = (page: Page, name: string) => row(page, name).locator("[data-row]");
const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Diff", exact: true });
const undo = (page: Page) => page.getByRole("button", { name: "Undo" }).last();

test("the task's details lead to its commits", async ({ page }) => {
  const done = await open(page, "CommitTask");
  await page.getByRole("button", { name: "2 commits, 5 left out", exact: true }).click();
  await expect(list(page).getByRole("heading")).toHaveText(["Commits", "Left out"]);
  await expect(list(page).getByRole("listitem")).toHaveCount(8);
  await expect(toolbar(page)).toContainText("Kept, 1/3 files");
  await done();
});

test("a file is left out with the keyboard, and Undo brings it back", async ({ page }) => {
  const done = await open(page, "CommitLeft");
  await file(page, "OrderServiceShould.cs").click();
  await page.keyboard.press("ArrowUp");
  await expect(file(page, "OrderService.cs")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(row(page, "OrderService.cs")).toContainText("You left it out");
  await expect(file(page, "OrderServiceShould.cs")).toBeFocused();
  await expect(file(page, "OrderServiceShould.cs")).toHaveAttribute("aria-current", "true");
  await undo(page).click();
  await expect(row(page, "OrderService.cs")).not.toContainText("You left it out");
  await done();
});

test("the bar says why a file is out, and takes it in", async ({ page }) => {
  const done = await open(page, "CommitLeft");
  await file(page, "OrderMapper.cs").click();
  await expect(toolbar(page)).toContainText("Left out, 1/5 files");
  const bar = page.getByRole("group", { name: "Not part of this task" });
  await expect(bar.getByRole("button")).toHaveText(["Include", "Move to Its Own Task", "Discard"]);
  await bar.getByRole("button", { name: "Include" }).click();
  await file(page, "OrderMapper.cs").click();
  await expect(page.getByRole("group", { name: "Being added" })).toContainText("It gets a commit of its own.");
  await done();
});

test("a message is edited where it stands", async ({ page }) => {
  const done = await open(page, "CommitLeft");
  await file(page, "OrderService.cs").click();
  await page.keyboard.press("F2");
  const field = page.getByRole("textbox", { name: "Commit message" });
  await expect(field).toBeFocused();
  await field.fill("CRT-733 Refuse late orders");
  await page.keyboard.press("Enter");
  await expect(list(page).getByText("CRT-733 Refuse late orders")).toBeVisible();
  await expect(file(page, "OrderService.cs")).toBeFocused();
  await done();
});

for (const screen of ["CommitLeft", "CommitLeftLight"])
  test(`a found key is told by its line and never shown: ${screen}`, async ({ page }) => {
    const done = await open(page, screen);
    await file(page, ".env.test").click();
    const bar = page.getByRole("group", { name: "A secret" });
    await expect(bar).toContainText("Line 2 holds a key. It was never in a commit.");
    await expect(bar.getByRole("button", { name: "Not a Secret" })).toBeVisible();
    await expect(page.locator(".cm-line", { hasText: "PAYMENTS_KEY=" }).last()).toContainText("••••••••");
    await done();
  });

test("a key in a file the task needs is answered above the diff", async ({ page }) => {
  const done = await open(page, "CommitSecret");
  await expect(list(page).getByRole("heading").first()).toHaveText("Waits for you");
  const bar = page.getByRole("group", { name: "Move this key out of the code?" });
  await bar.getByRole("button", { name: "Move It to .env.local" }).click();
  await expect(bar).toBeHidden();
  await expect(list(page).getByRole("heading", { name: "Waits for you" })).toHaveCount(0);
  await done();
});

test("nothing can be done while the files are sorted", async ({ page }) => {
  const done = await open(page, "CommitWork");
  await page.getByRole("button", { name: /^Changes/ }).click();
  await expect(list(page).getByRole("heading")).toHaveText(["Sorting"]);
  await row(page, "OrderMapper.cs").hover();
  await expect(list(page).getByRole("button", { name: /^(Include|Leave Out) / })).toHaveCount(0);
  await done();
});

test("a hand-over with nothing left out has only its commits", async ({ page }) => {
  const done = await open(page, "CommitClean");
  await page.getByRole("button", { name: /^Changes/ }).click();
  await expect(list(page).getByRole("heading")).toHaveText(["Commits"]);
  await done();
});

for (const width of [1100, 900])
  test(`the list, the bar and the diff fit at ${width}`, async ({ page }) => {
    const done = await open(page, "CommitLeft", width, 800);
    await file(page, "OrderMapper.cs").click();
    const bar = page.getByRole("group", { name: "Not part of this task" });
    await expect(bar).toBeVisible();
    const right = await list(page)
      .locator("xpath=..")
      .evaluate((el) => el.getBoundingClientRect().right);
    for (const button of await bar.getByRole("button").all()) {
      const box = (await button.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(right);
    }
    const wide = await list(page).evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
    await done();
  });
