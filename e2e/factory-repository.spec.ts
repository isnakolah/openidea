/** Work › Factory › Repositories: one of them, the evidence of a connection, what the team learned, and the sheet. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const THEMES = ["dark", "light"] as const;

async function open(page: Page, scene: string, width = 1440, theme?: (typeof THEMES)[number]) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${scene}: ${e.stack ?? e.message}`));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?factory=${scene}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  if (theme) await page.evaluate((to) => (document.documentElement.dataset.theme = to), theme);
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const crumbs = (page: Page) => page.getByRole("navigation", { name: "Where you are" });
const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const node = (page: Page, id: string) => page.locator(`[data-node="${id}"]`);
const known = (page: Page) => page.getByRole("region", { name: "Good to know" });
const pane = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

for (const scene of ["ReposOne", "ReposEvidence", "ReposEvidenceMoved", "ReposEvidenceNoAccess"])
  for (const theme of THEMES)
    for (const width of [1440, 900])
      test(`${scene} has nothing wider than its place, ${theme}, ${width}`, async ({ page }) => {
        const done = await open(page, scene, width, theme);
        await expect(crumbs(page)).toBeVisible();
        const over = await crumbs(page).evaluate((nav) => {
          const content = nav.closest("header")!.parentElement!;
          const edge = content.getBoundingClientRect().right;
          return [...content.querySelectorAll("button, section, li, dd")]
            .filter((el) => el.getBoundingClientRect().right > edge + 1)
            .map((el) => el.textContent);
        });
        expect(over).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        done();
      });

for (const width of [1440, 900])
  test(`the sheet of how it works fits, ${width}`, async ({ page }) => {
    const done = await open(page, "ReposModel", width);
    await expect(title(page, "One factory, several repositories")).toBeVisible();
    expect(await page.locator("[data-repos-sheet]").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    done();
  });

test("goes from the list to a repository, along its connections and back, by the keyboard", async ({ page }) => {
  const done = await open(page, "ReposList");
  const name = page.locator('[data-repository-row="payments"]').getByRole("button", { name: "payments", exact: true });
  await name.press("Enter");
  await expect(title(page, "payments")).toBeVisible();
  const back = crumbs(page).getByRole("button", { name: "Repositories" });
  await expect(back).toBeFocused();
  await node(page, "home").press("Enter");
  await expect(title(page, "orders")).toBeVisible();
  await node(page, "payments").press("Enter");
  await page
    .getByRole("region", { name: "Provides" })
    .getByRole("button", { name: /POST \/refunds/ })
    .press("Enter");
  await expect(title(page, "POST /refunds")).toBeVisible();
  await crumbs(page).getByRole("button", { name: "payments" }).press("Enter");
  await expect(title(page, "payments")).toBeVisible();
  await back.press("Enter");
  await expect(page.getByRole("table", { name: "Repositories" })).toBeVisible();
  done();
});

test("the list is where it was left", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const done = await open(page, "ReposList");
  await page.setViewportSize({ width: 1440, height: 420 });
  const last = page.locator('[data-repository-row="customer-data"]').getByRole("button").first();
  await last.scrollIntoViewIfNeeded();
  const top = (await last.boundingBox())!.y;
  await last.click();
  await crumbs(page).getByRole("button", { name: "Repositories" }).click();
  await expect(last).toBeInViewport();
  expect(Math.abs((await last.boundingBox())!.y - top)).toBeLessThan(4);
  done();
});

test("takes the person's word for the owner", async ({ page }) => {
  const done = await open(page, "ReposOne");
  await expect(page.getByRole("definition").filter({ hasText: "Noor Bakr" })).toBeVisible();
  await page.getByRole("button", { name: "More", exact: true }).last().click();
  await page.getByRole("menuitem", { name: "Change Its Owner…" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Sam Okoro");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("definition").filter({ hasText: "Sam Okoro" })).toBeVisible();
  done();
});

test("adds a line that is good to know, takes it out and puts it back", async ({ page }) => {
  const done = await open(page, "ReposOne");
  const add = known(page).getByRole("button", { name: "Add What You Know" });
  await add.press("Enter");
  const field = page.getByRole("dialog").getByRole("textbox");
  await field.fill("Refunds run at night");
  await field.press("Enter");
  const line = known(page).getByRole("listitem").filter({ hasText: "Refunds run at night" });
  await expect(line).toBeVisible();
  const out = line.getByRole("button", { name: "Take it out: Refunds run at night" });
  await out.focus();
  await expect(out).toHaveCSS("opacity", "1");
  await out.press("Enter");
  await expect(line).toHaveCount(0);
  await expect(add).toBeFocused();
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect(line).toBeVisible();
  done();
});

test("shows the line at both ends, with its number", async ({ page }) => {
  const done = await open(page, "ReposEvidence");
  await expect(pane(page, "Calls it: orders").locator('[data-line="31"]')).toContainText("http.PostAsJsonAsync");
  await expect(pane(page, "Answers it: payments").locator('[data-line="18"]')).toContainText("[HttpPost]");
  await expect(page.getByRole("region", { name: "How they were matched" }).getByRole("listitem")).toHaveCount(2);
  done();
});

test("stacks both ends in a narrow window", async ({ page }) => {
  const done = await open(page, "ReposEvidenceNarrow", 900);
  const calls = (await pane(page, "Calls it: orders").boundingBox())!;
  const answers = (await pane(page, "Answers it: payments").boundingBox())!;
  expect(answers.y).toBeGreaterThanOrEqual(calls.y + calls.height);
  done();
});

test("a connection that is not right gets another repository", async ({ page }) => {
  const done = await open(page, "ReposEvidence");
  await page.getByRole("button", { name: "Not Right?" }).press("Enter");
  await page.getByRole("menuitem", { name: "notify" }).press("Enter");
  await expect(pane(page, "Answers it: notify")).toBeVisible();
  await expect(page.getByRole("img", { name: "You said so" })).toBeVisible();
  done();
});

test("says what moved, what is gone, and what could not be read", async ({ page }) => {
  const done = await open(page, "ReposEvidenceMoved");
  await expect(page.getByText("The line has moved since it was read.")).toBeVisible();
  await expect(page.getByText("The line is gone since it was read. Read it again.")).toBeVisible();
  done();
  await open(page, "ReposEvidenceNoAccess");
  await pane(page, "Answers it: customer-data").getByRole("button", { name: "Access…" }).click();
  await expect(page.getByRole("menuitem", { name: "Ask Its Owner…" })).toBeVisible();
  await page.keyboard.press("Escape");
});

test("a task says what it taught the team, with a way back", async ({ page }) => {
  const done = await open(page, "ReposLearned");
  const kept = page.getByRole("list", { name: "What was learned" });
  await expect(kept).toContainText("A deposit given back has no receipt");
  await kept.getByRole("button", { name: /^Undo: / }).press("Enter");
  await expect(kept).toHaveCount(0);
  done();
});
