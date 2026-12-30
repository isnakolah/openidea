/** Software Factory: the Factory view of the Work tab, its list of sections and its place in the row of the views. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const THEMES = ["dark", "light"] as const;
const WIDTHS = [1440, 1100, 900] as const;
const SECTIONS = [
  "Health",
  "Limits and use",
  "Team and delegation",
  "Repositories",
  "Access given",
  "Your edits",
  "Versions",
  "Skills",
  "Sources",
];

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

const views = (page: Page) => page.getByRole("navigation", { name: "Views" }).filter({ visible: true });
const tab = (page: Page) => views(page).locator("[data-work-view=health]");
const list = (page: Page) => page.getByRole("navigation", { name: "Factory sections" });
const section = (page: Page, name: string) => list(page).getByRole("button", { name });
const head = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

/** What of the view is wider than its place, tables included: they give up columns instead. */
const tooWide = (page: Page) =>
  list(page).evaluate((nav) => {
    const content = nav.parentElement!.nextElementSibling!;
    const edge = content.getBoundingClientRect().right;
    /** A line that ends in an ellipsis: what is past it is not drawn. */
    const cut = (el: Element) => {
      for (let of = el.parentElement; of && of !== content; of = of.parentElement)
        if (getComputedStyle(of).textOverflow === "ellipsis") return true;
      return false;
    };
    return [content, ...content.querySelectorAll<HTMLElement>("*")]
      .filter((el) => {
        if (cut(el)) return false;
        const { width, right } = el.getBoundingClientRect();
        const scrolls = /auto|scroll/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1;
        return width > 1 && (right > edge + 1 || (scrolls && !el.matches("pre, textarea, [role=group]")));
      })
      .map((el) => `${el.tagName} ${el.className}`);
  });

for (const theme of THEMES)
  for (const width of WIDTHS)
    test(`all nine sections open with the arrow keys, ${theme}, ${width}`, async ({ page }) => {
      const done = await open(page, "Factory", width, theme);
      await expect(list(page).getByRole("button")).toHaveCount(9);
      await section(page, "Health").focus();
      for (const [i, name] of SECTIONS.entries()) {
        if (i > 0) await page.keyboard.press("ArrowDown");
        await expect(section(page, name)).toBeFocused();
        await expect(section(page, name)).toHaveAttribute("aria-current", "page");
        await expect(head(page, name)).toBeVisible();
        expect(await tooWide(page), name).toEqual([]);
      }
      await page.keyboard.press("Home");
      await expect(section(page, "Health")).toBeFocused();
      await expect(head(page, "Health")).toBeVisible();
      await page.keyboard.press("End");
      await expect(section(page, "Sources")).toBeFocused();
      // One tab stop: the next one is not in the list.
      await page.keyboard.press("Tab");
      await expect(list(page).locator(":focus")).toHaveCount(0);
      done();
    });

for (const width of WIDTHS)
  test(`the board's Factory tab counts what waits in Health, ${width}`, async ({ page }) => {
    const done = await open(page, "FactoryBoard", width);
    await expect(tab(page)).toHaveAccessibleName("Factory. Health: 3 suggestions");
    await expect(tab(page)).toBeInViewport({ ratio: 1 });
    const chip = tab(page).locator("span").filter({ hasText: /^3$/ }).first();
    const box = (await chip.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(16);
    expect(box.height).toBe(16);
    await tab(page).hover();
    await expect(page.getByRole("tooltip")).toHaveText("Health: 3 suggestions");
    // The keyboard's focus says it too.
    await page.mouse.move(width / 2, 600);
    await expect(page.getByRole("tooltip").filter({ hasText: "Health: 3 suggestions" })).toHaveCount(0);
    await views(page).getByRole("button", { name: "Board" }).focus();
    await page.keyboard.press("Tab");
    while (!(await tab(page).evaluate((el) => el === document.activeElement))) await page.keyboard.press("Tab");
    await expect(page.getByRole("tooltip")).toHaveText("Health: 3 suggestions");
    await page.getByRole("button", { name: "More Pages" }).click();
    await expect(page.getByRole("menuitem", { name: /^Factory/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await tab(page).click();
    await expect(head(page, "Health")).toBeVisible();
    done();
  });

test("Factory opens at the section it was left at, and what names Health opens Health", async ({ page }) => {
  const done = await open(page, "Factory");
  await section(page, "Versions").click();
  await expect(head(page, "Versions")).toBeVisible();
  await views(page).getByRole("button", { name: "Board" }).click();
  await expect(list(page)).toHaveCount(0);
  await tab(page).click();
  await expect(head(page, "Versions")).toBeVisible();
  await page
    .getByRole("button", { name: /suggestions? waits? in Health$/ })
    .first()
    .click();
  await expect(head(page, "Health")).toBeVisible();
  done();
});

test("a narrow view shows its sections as icons that say their names", async ({ page }) => {
  const done = await open(page, "FactoryLimitsNarrow", 900);
  await expect(section(page, "Limits and use")).toHaveAttribute("aria-current", "page");
  expect((await list(page).boundingBox())!.width).toBe(44);
  await section(page, "Skills").hover();
  await expect(page.getByRole("tooltip")).toContainText("Skills");
  // The keyboard gets the name too, and so does each entry it goes to.
  await page.mouse.move(600, 500);
  await section(page, "Limits and use").focus();
  await page.keyboard.press("ArrowDown");
  await expect(section(page, "Team and delegation")).toBeFocused();
  await expect(page.getByRole("tooltip")).toContainText("Team and delegation");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(async () => (await list(page).boundingBox())!.width).toBe(212);
  done();
});

for (const [screen, width] of [
  ["FactoryUnsaved", 1440],
  ["FactoryUnsavedNarrow", 900],
] as const)
  test(`limits that were left unsaved are marked and come back, ${width}`, async ({ page }) => {
    const done = await open(page, screen, width);
    const limits = section(page, "Limits and use");
    await expect(limits.getByRole("img", { name: "Unsaved changes" })).toBeInViewport();
    await limits.click();
    await expect(page.getByLabel(/^Limit of memory/)).toHaveValue("6");
    await page.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(limits.getByRole("img", { name: "Unsaved changes" })).toHaveCount(0);
    done();
  });

test("Health says in its tooltip what waits and how many rules hold", async ({ page }) => {
  const done = await open(page, "Factory");
  await expect(section(page, "Health")).toHaveAttribute(
    "data-tooltip",
    /^(Nothing to suggest|\d+ suggestions? waits?), \d+ rules? in effect$/,
  );
  done();
});

for (const theme of THEMES)
  test(`memory at its limit is told in amber beside every section, ${theme}`, async ({ page }) => {
    const done = await open(page, "FactoryFull", 1440, theme);
    const limits = section(page, "Limits and use");
    await expect(limits).toContainText("1");
    await expect(limits).toHaveAttribute("data-tooltip", /Memory is at its limit/);
    const colours = await limits.evaluate((el) => {
      const probe = document.body.appendChild(document.createElement("i"));
      probe.style.color = "var(--warning)";
      const amber = getComputedStyle(probe).color;
      probe.remove();
      return [getComputedStyle(el.lastElementChild!).color, amber];
    });
    expect(colours[0]).toBe(colours[1]);
    await section(page, "Health").click();
    await expect(limits).toContainText("1");
    done();
  });

test("the search of the history is in the row of the views and gives the focus back", async ({ page }) => {
  const done = await open(page, "Factory", 900);
  const search = page.getByRole("button", { name: "Search the History", exact: true });
  await expect(search).toBeInViewport({ ratio: 1 });
  await search.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(search).toBeFocused();
  done();
});
