/** Software Factory: the first work in a repository, asked once on the page of its task. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const THEMES = ["dark", "light"] as const;

async function open(page: Page, screen: string, width = 1440, theme?: (typeof THEMES)[number]) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  if (theme) await page.evaluate((to) => (document.documentElement.dataset.theme = to), theme);
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const ask = (page: Page) => page.getByRole("region", { name: "First work in payments" });
const button = (page: Page, name: string) => ask(page).getByRole("button", { name, exact: true });

const line = (page: Page, mark: string, text: string) =>
  page.getByRole("region", { name: "Overview" }).locator(`li[data-mark=${mark}]`).filter({ hasText: text });

for (const scene of ["ReposNew", "ReposNewNowhere", "ReposNewFailed"])
  for (const theme of THEMES)
    for (const width of [1440, 900])
      test(`${scene} fits its page, ${theme}, ${width}`, async ({ page }) => {
        const done = await open(page, scene, width, theme);
        await expect(ask(page)).toBeVisible();
        const wide = await ask(page).evaluate((el) => {
          const edge = el.getBoundingClientRect().right;
          return [...el.querySelectorAll<HTMLElement>("*")]
            .filter((at) => at.getBoundingClientRect().right > edge + 1)
            .map((at) => `${at.tagName} ${at.className}`);
        });
        expect(wide).toEqual([]);
        done();
      });

test("a changed command is tried after the approval, and the task goes on", async ({ page }) => {
  const done = await open(page, "ReposNew");
  await expect(ask(page).getByText("Tried in a copy: 212 pass")).toBeVisible();
  await ask(page).getByRole("textbox", { name: "Test command" }).fill("dotnet test --no-build");
  await expect(ask(page).getByText("Tried when you approve")).toBeVisible();
  await expect(ask(page).getByText("Tried in a copy: 41 s")).toBeVisible();
  await button(page, "Approve").click();
  await expect(ask(page)).toBeHidden();
  // Each step stands for 0.6 s, and `expect` may look only once a second: `waitFor` looks more often.
  await line(page, "waits", "Trying dotnet test --no-build.").waitFor();
  await expect(line(page, "waits", "Trying")).toHaveCount(0, { timeout: 5_000 });
  done();
});

test("not in payments: the page asks where it belongs, and takes the answer", async ({ page }) => {
  const done = await open(page, "ReposNew");
  await button(page, "Not in payments").click();
  await expect(ask(page)).toBeHidden();
  await expect(page.getByText("Choose the repository of CRT-840.").first()).toBeVisible();
  await page.getByRole("button", { name: "Choose the Repository", exact: true }).first().click();
  await page.getByRole("menuitemcheckbox", { name: "orders" }).click();
  await expect(page.getByText("Choose the repository of CRT-840.")).toHaveCount(0);
  done();
});

test("nothing ran before the answer where the folder is not trusted", async ({ page }) => {
  const done = await open(page, "ReposNewUntried");
  await expect(ask(page).getByText("Tried when you approve")).toHaveCount(2);
  await expect(ask(page).getByText("Your folder. The work gets its own beside it")).toBeVisible();
  done();
});

for (const theme of THEMES)
  for (const width of [1440, 900])
    test(`the command being tried, under the one that passed, ${theme}, ${width}`, async ({ page }) => {
      const done = await open(page, "ReposNewTrying", width, theme);
      await expect(line(page, "passed", "dotnet build payments.sln: 41 s")).toBeVisible();
      await expect(line(page, "waits", "Trying dotnet test.")).toBeVisible();
      await expect(ask(page)).toBeHidden();
      done();
    });

test("no way to land: Approve is off, and says why", async ({ page }) => {
  const done = await open(page, "ReposNewNowhere");
  await expect(button(page, "Approve")).toBeDisabled();
  await expect(ask(page).getByText("Finished work can't land there:")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Try Again", exact: true })).toHaveCount(0);
  await expect(button(page, "Not in payments")).toBeEnabled();
  done();
});

test("what went wrong is said, and tried again", async ({ page }) => {
  const done = await open(page, "ReposNewFailed");
  await expect(page.getByRole("alert").filter({ hasText: "payments does not build with" })).toBeVisible();
  await page.getByRole("button", { name: "Try Again", exact: true }).click();
  await expect(ask(page)).toBeHidden();
  done();
});

test("the question on the board leads to the page, by keyboard alone", async ({ page }) => {
  const done = await open(page, "ReposNew");
  await page.keyboard.press("Escape");
  const card = page.locator('[data-card="58"]');
  await card.scrollIntoViewIfNeeded();
  await card.getByRole("button", { name: /go-ahead/ }).press("Enter");
  await page.getByRole("button", { name: "Open", exact: true }).press("Enter");
  await expect(ask(page)).toBeFocused();
  // The key that opened it approves nothing.
  await page.keyboard.press("Enter");
  await expect(ask(page)).toBeVisible();
  // Off until it is known that finished work can land there.
  await expect(button(page, "Approve")).toBeEnabled();
  await page.keyboard.press("Tab");
  await expect(button(page, "Use a Folder of payments You Have…")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(ask(page).getByRole("textbox", { name: "Build command" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(button(page, "Approve")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(ask(page)).toBeHidden();
  done();
});

test("home alone says nothing of repositories", async ({ page }) => {
  const done = await open(page, "TaskPlanned");
  await expect(page.locator('[data-work="branch"]')).toBeVisible();
  await expect(page.locator('[data-work="repository"]')).toHaveCount(0);
  done();
});
