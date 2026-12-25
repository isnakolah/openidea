/** Software Factory: Team and delegation of a factory that works in several repositories. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const THEMES = ["dark", "light"] as const;
const SCENES = ["ReposTeam", "ReposTeamLight", "ReposTeamEdit", "ReposTeamNarrow", "ReposTeamEditNarrow"] as const;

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

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const where = (page: Page) => page.getByRole("table", { name: "Builders and Testers of each repository" });
const row = (page: Page, name: string) => where(page).getByRole("row").filter({ hasText: name });

/** What reaches past the right edge of the page. */
const tooWide = (page: Page) =>
  page.locator("[data-page=team]").evaluate((el) => {
    const edge = el.parentElement!.getBoundingClientRect().right;
    return [...el.querySelectorAll<HTMLElement>("*")]
      .filter((at) => at.getBoundingClientRect().width > 1 && at.getBoundingClientRect().right > edge + 1)
      .map((at) => `${at.tagName} ${at.className}`);
  });

for (const scene of SCENES) test(`${scene} opens`, async ({ page }) => (await open(page, scene))());

for (const scene of ["ReposTeam", "ReposTeamEdit"])
  for (const theme of THEMES)
    for (const width of [1440, 900])
      test(`${scene} fits its page, ${theme}, ${width}`, async ({ page }) => {
        const done = await open(page, scene, width, theme);
        await expect(row(page, "payments")).toBeVisible();
        expect(await tooWide(page)).toEqual([]);
        done();
      });

test("at 900 px the commands and the last column of both tables are read whole", async ({ page }) => {
  const done = await open(page, "ReposTeamNarrow", 900);
  const cut = await page
    .locator("[data-page=team] [role=table]")
    .locator("[role=cell]:last-child, code")
    .evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0).length);
  expect(cut).toBe(0);
  await expect(row(page, "orders").getByText("dotnet test tests/Orders.Tests")).toBeInViewport({ ratio: 1 });
  done();
});

test("a task in another repository opens from its row", async ({ page }) => {
  const done = await open(page, "ReposTeam");
  await expect(row(page, "shared-contracts")).toContainText("Nothing");
  await row(page, "payments").getByRole("button", { name: "CRT-840" }).click();
  await expect(where(page)).toBeHidden();
  done();
});

test("a count is changed with the keyboard, saved, and taken back", async ({ page }) => {
  const done = await open(page, "ReposTeam");
  await button(page, "Edit").press("Enter");
  const builders = button(page, "Builders at most in payments");
  await builders.press("Enter");
  await expect(page.getByRole("option")).toHaveText(["1", "2", "3"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(builders).toHaveText("2");
  await expect(builders).toBeFocused();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(button(page, "Edit")).toBeVisible();
  await expect(row(page, "payments").getByRole("cell").nth(1)).toHaveText("2");
  await button(page, "Undo").last().click();
  await expect(row(page, "payments").getByRole("cell").nth(1)).toHaveText("1");
  done();
});

test("two repositories are saved together, and one Undo takes both back", async ({ page }) => {
  const done = await open(page, "ReposTeamEdit");
  const names = ["payments", "kitchen-screen"];
  for (const name of names) {
    await button(page, `Builders at most in ${name}`).click();
    await page.getByRole("option", { name: "2", exact: true }).click();
  }
  await button(page, "Save").click();
  await expect(button(page, "Edit")).toBeVisible();
  for (const name of names) await expect(row(page, name).getByRole("cell").nth(1)).toHaveText("2");
  await button(page, "Undo").last().click();
  for (const name of names) await expect(row(page, name).getByRole("cell").nth(1)).toHaveText("1");
  done();
});

test("Cancel leaves the counts as they were", async ({ page }) => {
  const done = await open(page, "ReposTeamEdit");
  await button(page, "Testers at most in payments").click();
  await page.getByRole("option", { name: "2", exact: true }).click();
  await button(page, "Cancel").click();
  await expect(row(page, "payments").getByRole("cell").nth(2)).toHaveText("1");
  done();
});

test("a count over the limit of the machine is named and not saved", async ({ page }) => {
  const done = await open(page, "ReposTeamEdit");
  await button(page, "Builders at most in payments").click();
  await page.getByRole("option", { name: "3", exact: true }).click();
  await button(page, "How many: Builder").click();
  await page.getByRole("option", { name: "2", exact: true }).click();
  await button(page, "Save").click();
  await expect(page.getByRole("alert").filter({ hasText: "payments: Builders can be at most 2" })).toBeVisible();
  await expect(button(page, "Builders at most in payments")).toBeFocused();
  done();
});

test("a factory with only home has no such part", async ({ page }) => {
  const done = await open(page, "FactoryTeam");
  await expect(page.getByRole("heading", { name: "What you delegated to the Lead" })).toBeVisible();
  await expect(page.getByText("Where they work")).toHaveCount(0);
  done();
});
