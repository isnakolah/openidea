/** Software Factory: Team and delegation, what the Committer keeps to, and Access given. */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const THEMES = ["dark", "light"] as const;
const WIDTHS = [1440, 1100, 900] as const;

async function open(page: Page, screen: string, width = 1440, theme?: (typeof THEMES)[number]) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  // Without motion no copy of a thing on its way is in the page.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  if (theme) await page.evaluate((to) => (document.documentElement.dataset.theme = to), theme);
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const head = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const team = (page: Page) => page.getByRole("table", { name: "Team", exact: true });
const grants = (page: Page) => page.getByRole("table", { name: "Access given" });
const row = (table: Locator, text: string | RegExp) => table.getByRole("row").filter({ hasText: text });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Text that is cut in its own box. */
const cut = (at: Locator) => at.evaluate((el) => el.scrollWidth > el.clientWidth);

/** What reaches past the right edge of the page the section stands in. */
const tooWide = (page: Page, title: string) =>
  head(page, title).evaluate((h1) => {
    const frame = h1.closest("header")!.parentElement!.parentElement!;
    const edge = frame.getBoundingClientRect().right;
    return [...frame.querySelectorAll<HTMLElement>("*")]
      .filter((el) => el.getBoundingClientRect().width > 1 && el.getBoundingClientRect().right > edge + 1)
      .map((el) => `${el.tagName} ${el.className}`);
  });

const SCENES = [
  ["FactoryTeam", "Team and delegation"],
  ["FactoryTeamEdit", "Team and delegation"],
  ["FactoryAccess", "Access given"],
  ["CommitTeam", "Team and delegation"],
  ["CommitRules", "Team and delegation"],
] as const;

for (const [scene, title] of SCENES)
  for (const theme of THEMES)
    for (const width of WIDTHS)
      test(`${scene} fits its page, ${theme}, ${width}`, async ({ page }) => {
        const done = await open(page, scene, width, theme);
        await expect(head(page, title)).toBeVisible();
        expect(await tooWide(page, title)).toEqual([]);
        done();
      });

for (const scene of ["FactoryTeam", "FactoryTeamEdit"])
  test(`${scene}: the head "Effort" is whole at 900 px`, async ({ page }) => {
    const done = await open(page, scene, 900);
    const effort = team(page).getByRole("columnheader", { name: "Effort" });
    await expect(effort).toBeInViewport({ ratio: 1 });
    expect(await cut(effort)).toBe(false);
    done();
  });

test("the team, what it works on, and what the Committer keeps to", async ({ page }) => {
  const done = await open(page, "CommitTeam");
  await expect(row(team(page), "Lead")).toContainText("The whole board");
  await expect(row(team(page), "Committer")).toContainText("Every hand-over");
  await expect(page.getByRole("heading", { name: "What the Committer keeps to" })).toBeVisible();
  await expect(page.getByText("and any secret")).toBeVisible();
  await expect(page.getByText("Passing its checks is not permission to merge.")).toBeAttached();
  await button(page, "Access Given").click();
  await expect(head(page, "Access given")).toBeVisible();
  await button(page, "What the Lead May Decide").click();
  await expect(head(page, "Team and delegation")).toBeVisible();
  done();
});

test("fields take the place of the values, and nothing moves", async ({ page }) => {
  const done = await open(page, "CommitTeam");
  const places = () =>
    page.locator("[data-page=team] dt, [data-page=team] [role=columnheader]").evaluateAll((all) =>
      all.map((el) => {
        const { x, y } = el.getBoundingClientRect();
        return [Math.round(x), Math.round(y)];
      }),
    );
  const before = await places();
  await button(page, "Edit").click();
  await expect(button(page, "Model of Lead")).toBeFocused();
  expect(await places()).toEqual(before);
  await page.keyboard.press("Escape");
  await expect(button(page, "Edit")).toBeFocused();
  done();
});

test("a menu takes Escape for itself, then the keyboard saves and Undo takes it back", async ({ page }) => {
  const done = await open(page, "CommitTeam");
  await button(page, "Edit").click();
  await button(page, "Effort of Builder").click();
  await page.keyboard.press("Escape");
  await expect(button(page, "Effort of Builder")).toBeFocused();
  const goal = page.getByRole("textbox", { name: "Goal" });
  const was = await goal.inputValue();
  await goal.fill("Orders by phone");
  await goal.press("ControlOrMeta+Enter");
  await expect(page.getByText("Saved. Work that runs finishes on the model it started with.")).toBeVisible();
  await expect(page.locator("[data-page=team]").getByText("Orders by phone")).toBeVisible();
  await button(page, "Undo").last().click();
  await expect(page.locator("[data-page=team]").getByText(was, { exact: true })).toBeVisible();
  done();
});

test("a wrong pattern is named under its field", async ({ page }) => {
  const done = await open(page, "CommitRules");
  const never = page.getByRole("textbox", { name: "Never goes in" });
  await never.fill(".env*, ../keys/**");
  await button(page, "Save").click();
  await expect(page.getByRole("alert").filter({ hasText: "../keys/**" })).toBeVisible();
  await expect(never).toBeFocused();
  done();
});

test("access that is open comes first and is taken back and given again", async ({ page }) => {
  const done = await open(page, "FactoryAccess");
  const first = grants(page).getByRole("row").nth(1);
  await expect(first).toContainText("Active");
  expect(await cut(first.getByRole("cell").first())).toBe(false);
  const revokes = grants(page).getByRole("button", { name: "Revoke" });
  const count = await revokes.count();
  await first.getByRole("button", { name: "Revoke" }).click();
  await expect(revokes).toHaveCount(count - 1);
  await expect(page.getByText(/^Taken back\. /)).toBeVisible();
  await button(page, "Undo").click();
  await expect(revokes).toHaveCount(count);
  done();
});
