/** Work › Factory › Repositories: the first time, while it reads, the list and its menus, what changed, the notice. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, scene: string, width = 1440) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${scene}: ${e.stack ?? e.message}`));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?factory=${scene}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const head = (page: Page) => page.getByRole("heading", { level: 1, name: "Repositories", exact: true });
const row = (page: Page, id: string) => page.locator(`[data-repository-row="${id}"]`);
const change = (page: Page, id: string) => page.locator(`[data-change="${id}"]`);
const item = (page: Page, name: string | RegExp) => page.getByRole("menuitem", { name });

for (const scene of ["ReposFirst", "ReposReading", "ReposList", "ReposChanged", "ReposAlone"])
  for (const width of [1440, 900])
    test(`${scene} has nothing wider than its place (${width} px)`, async ({ page }) => {
      const done = await open(page, scene, width);
      await expect(head(page)).toBeVisible();
      const over = await head(page).evaluate((h1) => {
        const content = h1.closest("header")!.parentElement!;
        const edge = content.getBoundingClientRect().right;
        return [...content.querySelectorAll("button, [role=cell], li, input")]
          .filter((el) => el.getBoundingClientRect().right > edge + 1)
          .map((el) => el.textContent);
      });
      expect(over).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      done();
    });

test("reads what is ticked, and ends in the list", async ({ page }) => {
  test.slow();
  const done = await open(page, "ReposFirst");
  await expect(page.getByRole("checkbox", { name: "customer-data" })).toBeDisabled();
  await page.getByRole("checkbox", { name: "notify" }).press("Space");
  await expect(page.getByText("About 8 min and $3, within your limits")).toBeVisible();
  await page.getByRole("button", { name: "Read 4 Repositories" }).click();
  await expect(page.getByRole("progressbar", { name: "Repositories read" })).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText(/^Stopped\. /)).toBeVisible();
  await page.getByRole("button", { name: "Go On" }).click();
  await expect(page.getByRole("table", { name: "Repositories" })).toBeVisible({ timeout: 20_000 });
  await expect(row(page, "payments")).toContainText("Noor Bakr");
  await expect(row(page, "notify")).toContainText("Not read yet");
  done();
});

test("leaves the first question for later", async ({ page }) => {
  const done = await open(page, "ReposFirst");
  await page.getByRole("button", { name: "Not Now" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Health" })).toBeVisible();
  await expect(page.getByText(/You find this again under Repositories\./).first()).toBeVisible();
  done();
});

test("lists what home works with, and comes back to the row that was opened", async ({ page }) => {
  const done = await open(page, "ReposList");
  await expect(page.getByText("7 repositories, 12 connections, 2 with no owner")).toBeVisible();
  await expect(page.locator("[data-repository-row]")).toHaveCount(7);
  await expect(row(page, "customer-data")).toContainText("Not read: you have no access");
  const name = row(page, "payments").getByRole("button", { name: "payments", exact: true });
  await name.press("Enter");
  await expect(page.getByRole("table", { name: "Repositories" })).toHaveCount(0);
  await page.getByRole("button", { name: "Repositories", exact: true }).last().press("Enter");
  await expect(name).toBeFocused();
  done();
});

test("goes through a row and its menu by the keyboard, leaves it out and takes it back", async ({ page }) => {
  const done = await open(page, "ReposList");
  await row(page, "notify").getByRole("button", { name: "notify", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(row(page, "notify").getByRole("button", { name: "Read notify again" })).toBeFocused();
  await page.keyboard.press("Tab");
  const more = row(page, "notify").getByRole("button", { name: "More for notify" });
  await expect(more).toBeFocused();
  await expect(more).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await expect(item(page, "Open")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await more.press("Enter");
  await item(page, "Not Connected With orders").press("Enter");
  await expect(row(page, "notify")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(row(page, "notify")).toBeVisible();
  done();
});

test("says whose something is that nobody was found for", async ({ page }) => {
  const done = await open(page, "ReposList");
  const lost = page.getByRole("region", { name: "No owner found" });
  await expect(lost.getByRole("listitem")).toHaveCount(2);
  await lost.getByRole("button", { name: "Whose is guest-mail?" }).click();
  await item(page, "notify").click();
  await expect(lost.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByText("7 repositories, 13 connections, 1 with no owner")).toBeVisible();
  await lost.getByRole("button", { name: "Whose is POST /geocode?" }).click();
  await item(page, "Not Used Any More").click();
  await expect(lost).toHaveCount(0);
  done();
});

test("finds an address and closes back to its button", async ({ page }) => {
  const done = await open(page, "ReposList");
  const find = page.getByRole("button", { name: "Find", exact: true });
  await find.click();
  const field = page.getByLabel("Find a repository, an address or an event");
  await expect(field).toBeFocused();
  await field.fill("refunds");
  await expect(page.getByRole("list", { name: "Connections found" }).getByRole("button")).toHaveCount(1);
  await field.fill("nothing like it");
  await expect(page.getByText("Nothing is called that. The Architect can look closer.")).toBeVisible();
  await field.press("Escape");
  await expect(find).toBeFocused();
  await expect(page.locator("[data-repository-row]")).toHaveCount(7);
  done();
});

test("keeps the person's word, takes a change back, and marks the rest as seen", async ({ page }) => {
  const done = await open(page, "ReposChanged");
  await expect(page.getByRole("region", { name: "Changed since Friday" })).toBeVisible();
  await change(page, "owner").getByRole("button", { name: "Keep Mine" }).click();
  await expect(change(page, "owner")).toHaveCount(0);
  await expect(row(page, "notify")).toContainText("Sam Okoro");
  await change(page, "contracts").getByRole("button", { name: "Undo this change" }).click();
  await expect(row(page, "shared-contracts")).toHaveCount(0);
  await page.getByRole("button", { name: "Seen", exact: true }).click();
  await expect(page.locator("[data-change]")).toHaveCount(0);
  done();
});

test("gives up columns in a narrow window and keeps what each repository is", async ({ page }) => {
  const done = await open(page, "ReposNarrow", 900);
  await expect(row(page, "payments")).toContainText("Holds, charges and refunds card payments");
  await expect(row(page, "payments").getByText("Noor Bakr")).toBeHidden();
  done();
});

test("home alone is one line", async ({ page }) => {
  const done = await open(page, "ReposAlone");
  await expect(page.getByText("stands alone. Nothing in it leads to another repository.")).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  done();
});

test("says once above the board that there is more, and leads there", async ({ page }) => {
  const done = await open(page, "ReposUpgrade");
  const notice = page.getByRole("status").filter({ hasText: "The factory can work in more than one repository." });
  await expect(notice).toContainText("orders works with 6 others.");
  await notice.getByRole("button", { name: "See Them" }).click();
  await expect(head(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Read 5 Repositories" })).toBeVisible();
  await page
    .getByRole("button", { name: /^Board/ })
    .first()
    .click();
  await expect(notice).toHaveCount(0);
  done();
});
