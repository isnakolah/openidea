/** The Agents window, its one tab and the tabs of its tasks, on the software factory's samples: the Lead and its tasks. */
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

test("a picked task has a tab of its own, and the work and the files stay open", async ({ page }) => {
  const done = await open(page, "Board");
  const tabs = editorTabs(page);
  await page.evaluate(async () => {
    const path = "/src/workbench/contributions.ts";
    await (await import(path)).editorService().openFile("/dev/acme-api/README.md");
  });
  await expect(tabs).toHaveCount(2);
  await expect(tabs.first()).toHaveAccessibleName(/^Work/);
  // The list of conversations is behind the Lead's title.
  await page.locator("[data-toolwindow=agents]").getByRole("button", { name: /^Lead/ }).click();
  await agentList(page).getByText("#42 Finish mobile checkout").click();
  await page.keyboard.press("Escape");
  const task = tabs.filter({ hasText: "#42 Finish mobile checkout" });
  await expect(task).toHaveAttribute("aria-selected", "true");
  await expect(tabs).toHaveCount(3);
  await expect(tabs.first()).toHaveAccessibleName(/^Work/);
  await expect(tabs.filter({ hasText: "README.md" })).toHaveCount(1);
  await expect(page.getByRole("complementary", { name: "Properties" })).toBeVisible();
  await tabs.first().click();
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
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

// A task's own page names its team; what is said to the person comes from the Lead alone.
for (const [screen, ...parts] of [
  ["Board", "[data-agents-tab]"],
  ["AllLive", "[data-agents-tab]"],
  ["TaskTesting"],
  ["TaskReturn"],
  ["TaskDone"],
  ["Decision"],
] as const)
  test(`only the Lead speaks: ${screen} names nobody else of the team`, async ({ page }) => {
    const done = await open(page, screen);
    await expect(page.locator("[data-toolwindow=agents]")).toContainText("Lead");
    for (const part of [...parts, "[data-toolwindow=agents]"])
      await expect(page.locator(part)).not.toContainText(/\b(Builder|Tester|Designer)\b/);
    done();
  });
