/** Software Factory: the Changes view of a task, in the IDE's own diff viewer. */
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

const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Diff", exact: true });
const codeLine = (page: Page, text: string) => page.locator(".cm-line", { hasText: text }).last();
/** The team's note, and the comment of the pull request. */
const note = (page: Page) => page.locator('[data-thread="note:now"]');
const comment = (page: Page) => page.locator('[data-thread^="pr:8768"]');

test("the change reads side by side and unified, with the same threads on their lines", async ({ page }) => {
  const done = await open(page, "Changes");
  await expect(page.locator(".cm-merge-a")).toBeVisible();
  await expect(note(page)).toContainText("nothing here the task does not need");
  const under = async () => {
    const line = await codeLine(page, "var now = clock.Now;").boundingBox();
    const card = await note(page).boundingBox();
    return card!.y - (line!.y + line!.height);
  };
  expect(await under()).toBeGreaterThanOrEqual(0);
  expect(await under()).toBeLessThan(16);

  await toolbar(page).getByRole("button", { name: "Unified Viewer" }).click();
  await expect(page.locator(".cm-merge-a")).toHaveCount(0);
  await expect(note(page)).toBeVisible();
  expect(await under()).toBeLessThan(16);
  done();
});

test("the files, the comments and the pull request are in the toolbar", async ({ page }) => {
  const done = await open(page, "Changes");
  const bar = toolbar(page);
  await expect(bar.getByRole("button", { name: "Pull request 8768" })).toBeVisible();
  const comments = bar.getByRole("button", { name: "Show Comments" });
  await expect(comments).toContainText("2");
  await comments.click();
  await expect(note(page)).toHaveCount(0);
  await comments.click();
  await expect(note(page)).toBeVisible();

  await bar.getByRole("button", { name: "1/3 files" }).click();
  const files = page.getByRole("dialog", { name: "Changed files" });
  await expect(files.getByRole("treeitem", { name: /OrderServiceShould\.cs/ })).toContainText("+15");
  await files.getByRole("treeitem", { name: /OrderServiceShould\.cs/ }).dblclick();
  await expect(bar.getByRole("button", { name: /\d\/3 files/ })).toBeVisible();
  await expect(comment(page)).toContainText("Please add the minute before closing too");
  done();
});

test("F7 and Shift+F7 go through the differences", async ({ page }) => {
  const done = await open(page, "Changes");
  await expect(toolbar(page)).toContainText("1 of 2 differences");
  await codeLine(page, "var now = clock.Now;").click();
  await page.keyboard.press("F7");
  await expect(toolbar(page)).toContainText("2 of 2 differences");
  await page.keyboard.press("Shift+F7");
  await expect(toolbar(page)).toContainText("1 of 2 differences");
  done();
});

test("a thread is resolved from the change", async ({ page }) => {
  const done = await open(page, "Changes");
  await note(page).getByRole("button", { name: "Resolve", exact: true }).click();
  await expect(note(page)).toHaveCount(0);
  await expect(toolbar(page).getByRole("button", { name: "Show Comments" })).toContainText("1");
  done();
});

test("Ask the Team About This Line puts the line in the task's message box", async ({ page }) => {
  const done = await open(page, "Changes");
  await codeLine(page, "return Accept(order, now);").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ask the Team About This Line" }).click();
  // The box is under the task's activity, on its overview.
  const box = page.getByRole("textbox", { name: "Leave a comment, or @ someone on the team", exact: true });
  await expect(box).toBeFocused();
  await expect(box).toHaveValue(/src\/Orders\/OrderService\.cs:63/);
  done();
});

test("unified, with coverage of the changed lines on request", async ({ page }) => {
  const done = await open(page, "ChangesUnified");
  const bar = toolbar(page);
  await expect(bar.getByRole("button", { name: "Unified Viewer" })).toHaveAttribute("aria-pressed", "true");
  await expect(codeLine(page, "X-Test-Clock: 22:00")).toBeVisible();
  await expect(bar.getByRole("button", { name: "Show Coverage" })).toHaveAttribute("aria-pressed", "true");
  // The flow has no coverage; the service has.
  await expect(page.locator(".cm-factoryCoverageBar")).toHaveCount(0);
  await bar.getByRole("button", { name: /\d\/3 files/ }).click();
  const files = page.getByRole("dialog", { name: "Changed files" });
  await files.getByRole("treeitem", { name: /OrderService\.cs/ }).dblclick();
  await expect(page.locator(".cm-factoryCoverageBar")).toHaveCount(4);
  done();
});
