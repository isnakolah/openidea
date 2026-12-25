/** Work › Factory: the brief on a ticket's page. What is asked, how it is answered, and the line that is left. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const THEMES = ["dark", "light"] as const;
const SCENES = [
  "BriefClear",
  "BriefClearDark",
  "BriefWaits",
  "BriefWaitsLight",
  "BriefUnread",
  "BriefUnreadDark",
  "BriefNarrow",
  "BriefReading",
  "BriefFailed",
  "BriefApproved",
];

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

const brief = (page: Page) => page.locator("[data-brief]");
const row = (page: Page, id: string) => page.locator(`[data-brief-row="${id}"]`);
const item = (page: Page, name: string) =>
  page
    .getByRole("menuitem", { name, exact: true })
    .or(page.getByRole("menuitemcheckbox", { name, exact: true }));

for (const scene of SCENES)
  for (const width of [1440, 900])
    test(`${scene} has nothing wider than its place, ${width}`, async ({ page }) => {
      const done = await open(page, scene, width);
      await expect(brief(page)).toBeVisible();
      const over = await brief(page).evaluate((el) => {
        const edge = el.getBoundingClientRect().right;
        return [...el.querySelectorAll("button, li, label, footer")]
          .filter((e) => e.getBoundingClientRect().right > edge + 1)
          .map((e) => e.textContent);
      });
      expect(over).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      done();
    });

test("holds ten repositories at 900 px, one line each", async ({ page }) => {
  const done = await open(page, "BriefNarrow", 900);
  await expect(page.locator("[data-brief-row]")).toHaveCount(10);
  await expect(brief(page).getByText("One thing it depends on is open")).toBeVisible();
  const button = brief(page).getByRole("button", { name: "Go On Without" });
  await button.click();
  await expect(brief(page).getByText("In Jira, as you. Nothing starts before.")).toBeVisible();
  done();
});

test("a changed word changes the button", async ({ page }) => {
  const done = await open(page, "BriefClear");
  await expect(brief(page).getByRole("button", { name: "Approve, Make 3 Sub-tasks" })).toBeVisible();
  await row(page, "kitchen-screen").hover();
  await page.getByRole("button", { name: "Change kitchen-screen" }).click();
  await item(page, "Not affected").click();
  await expect(row(page, "kitchen-screen")).toHaveAttribute("data-verdict", "notAffected");
  await expect(brief(page).getByRole("button", { name: "Approve, Make 2 Sub-tasks" })).toBeVisible();
  done();
});

test("what is open is settled where it stands", async ({ page }) => {
  const done = await open(page, "BriefWaits");
  const go = brief(page).getByRole("button", { name: "Approve, Start in notify" });
  await expect(go).toHaveAttribute("aria-disabled", "true");
  await row(page, "customer-data").getByRole("button", { name: "Go On Without" }).click();
  await expect(row(page, "customer-data")).toContainText("Goes on without it.");
  await expect(brief(page).getByText("One thing it depends on is open")).toBeVisible();
  await page.getByRole("button", { name: "Whose is guest-mail?" }).click();
  await item(page, "Nobody. It Is Not Used").click();
  await expect(row(page, "guest-mail")).toHaveAttribute("data-verdict", "notAffected");
  await expect(go).not.toHaveAttribute("aria-disabled", "true");
  await go.click();
  await expect(page.locator('[data-brief="line"]')).toContainText("Brief approved by you. The work is in notify.");
  await page.getByRole("button", { name: "Take the approval back" }).click();
  await expect(page.locator('[data-brief="asks"]')).toBeVisible();
  done();
});

test("each way to land says what it means, and the brief is approved with it", async ({ page }) => {
  const done = await open(page, "BriefClear");
  const way = async (name: string) => {
    await page.getByRole("button", { name: "How it lands" }).click();
    await page.getByRole("option", { name }).click();
  };
  await expect(brief(page).locator("ol li")).toHaveCount(2);
  await way("On their own");
  await expect(brief(page).getByText("Each has its own pull request, merged when it is ready.")).toBeVisible();
  await way("Together");
  await expect(brief(page).getByText("All are approved, then merged one after the other by you.")).toBeVisible();
  await way("In order");
  await brief(page).getByRole("radio", { name: "No" }).click();
  await expect(brief(page).getByRole("radio", { name: "No" })).toBeChecked();
  await brief(page).getByRole("button", { name: "Approve, Make 3 Sub-tasks" }).click();
  await expect(page.locator('[data-brief="line"]')).toContainText("Brief approved by you");
  done();
});

test("the quiet line is taken back, and the Architect places it again", async ({ page }) => {
  const done = await open(page, "BriefUnread");
  const line = page.locator('[data-brief="line"]');
  await expect(line).toContainText("The Architect placed this in payments.");
  await line.getByRole("button", { name: "Why" }).click();
  await expect(line).toContainText("src/Payments/Receipts/RefundReceipt.cs:44");
  await line.getByRole("button", { name: "Not in payments. Plan it again" }).click();
  await expect(page.locator('[data-brief="asks"]')).toBeVisible();
  await expect(row(page, "payments")).toHaveAttribute("data-verdict", "notAffected");
  done();
});

test("is read and answered by the keyboard", async ({ page }) => {
  const done = await open(page, "BriefWaits");
  const why = page.getByRole("button", { name: "Why notify: Changes here" });
  await why.press("Enter");
  await expect(row(page, "notify")).toContainText("src/Handlers/OrderAccepted.cs:11");
  await expect(why).toBeFocused();
  await row(page, "customer-data").getByRole("button", { name: "Go On Without" }).press("Enter");
  // The button went with its answer.
  await expect(page.getByRole("button", { name: "Why customer-data: Could not be read" })).toBeFocused();
  await page.getByRole("button", { name: "Change notify" }).press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Change notify" })).toBeFocused();
  done();
});
