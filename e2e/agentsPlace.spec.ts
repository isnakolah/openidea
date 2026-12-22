/** The Agents window and its one tab, on the software factory's samples: the Lead and its tasks. */
import type { Page } from "@playwright/test";
import { agentList, expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

/** The conversation in the window. */
const conversation = (page: Page, title: string) => page.getByRole("region", { name: title, exact: true });
const editorTabs = (page: Page) => page.getByRole("tablist", { name: "Editor tabs" }).getByRole("tab");

test("a picked row changes the one tab at the far left, and the files stay open", async ({ page }) => {
  const done = await open(page, "Board");
  const tabs = editorTabs(page);
  await page.evaluate(async () => {
    const path = "/src/workbench/contributions.ts";
    await (await import(path)).editorService().openFile("/dev/acme-api/README.md");
  });
  await expect(tabs).toHaveCount(2);
  await expect(tabs.first()).toHaveAccessibleName(/^Work/);
  const files = (await tabs.allTextContents()).slice(1);
  await page.locator("[data-toolwindow=agents]").getByRole("button", { name: /^Lead/ }).click();
  await agentList(page).getByText("#42 Finish mobile checkout").click();
  await page.keyboard.press("Escape");
  await expect(tabs.first()).toHaveAccessibleName(/^#42 Finish mobile checkout/);
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  expect((await tabs.allTextContents()).slice(1)).toEqual(files);
  const views = page.getByRole("radiogroup", { name: "What to look at" });
  await expect(views.getByRole("radio", { name: "Overview" })).toBeChecked();
  await expect(views.getByRole("radio", { name: "Changes" })).toBeVisible();
  await page.getByRole("toolbar", { name: "Views" }).getByRole("button", { name: "Board" }).click();
  await expect(tabs.first()).toHaveAccessibleName(/^Work/);
  await expect(page.locator("[data-lane=testing]")).toBeVisible();
  done();
});

test("a new message goes to the Lead, or to an agent of your own", async ({ page }) => {
  const done = await open(page, "Board");
  await page.keyboard.press("Meta+Shift+i");
  const fresh = conversation(page, "New");
  await expect(fresh).toBeVisible();
  const box = fresh.getByRole("textbox", { name: "Message", exact: true });
  const to = fresh.getByRole("button", { name: /^Who gets this:/ });
  await expect(to).toHaveText("Lead");
  await to.click();
  await page.getByRole("option", { name: /in your own files/ }).click();
  await expect(to).toContainText("in your own files");
  await box.press("Escape");
  await expect(fresh).toHaveCount(0);
  await expect(conversation(page, "Lead").getByRole("textbox", { name: "Message", exact: true })).toBeFocused();
  done();
});

for (const screen of ["Board", "AllLive", "TaskTesting", "TaskReturn", "TaskDone", "Decision"])
  test(`only the Lead speaks: ${screen} names nobody else of the team`, async ({ page }) => {
    const done = await open(page, screen);
    await expect(page.locator("[data-toolwindow=agents]")).toContainText("Lead");
    for (const part of ["[data-agents-tab]", "[data-toolwindow=agents]"])
      await expect(page.locator(part)).not.toContainText(/\b(Builder|Tester|Designer)\b/);
    done();
  });
