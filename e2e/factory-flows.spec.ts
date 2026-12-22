/** The Flows view of a task: the step that failed, what can be done with it, and the keyboard. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const FILE = "http/flows/place-an-order.http";
const PATH = `/dev/acme-api/${FILE}`;

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  await expect(steps(page)).toHaveCount(6);
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const steps = (page: Page) => page.getByRole("list", { name: "Steps" }).getByRole("button");
const current = (page: Page) => page.getByRole("list", { name: "Steps" }).locator("[aria-current=step]");

/** Puts recorders in the place of what API testing does; there is no API and no debugger in a browser. */
async function record(page: Page) {
  await page.evaluate(async () => {
    const actionsPath = "/src/platform/actions.ts";
    const { registerAction } = await import(/* @vite-ignore */ actionsPath);
    const asked: unknown[] = [];
    Object.assign(window, { asked });
    for (const id of ["http.runFlow", "http.debugFlowStep", "http.openConsole"])
      registerAction({
        id,
        title: id,
        hidden: true,
        run: ({ arg }: { arg: unknown }) => void asked.push([id, JSON.parse(JSON.stringify(arg))]),
      });
  });
  return () => page.evaluate(() => (window as unknown as { asked: unknown[] }).asked);
}

test("a flow that failed opens at the step that failed", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const done = await open(page, "Flow");
  await expect(current(page)).toContainText("At closing time");
  await expect(page.getByText("Failed at step 4")).toBeVisible();
  await expect(page.getByRole("heading", { name: "4. At closing time" })).toBeVisible();
  await expect(page.getByText("201 Created").first()).toBeVisible();
  await expect(page.getByRole("group", { name: "Request" })).toContainText("X-Test-Clock: 22:00");
  await expect(page.getByText("1 row added to orders")).toBeAttached();
  done();
});

test("a step is run again, debugged and followed into the database", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const done = await open(page, "Flow");
  const asked = await record(page);
  await page.getByRole("button", { name: "Rerun from Step 4" }).click();
  await page.getByRole("button", { name: "Debug This Step" }).click();
  await page.getByRole("button", { name: "Show Rows" }).click();
  await expect.poll(async () => (await asked()).length).toBe(3);
  expect(await asked()).toEqual([
    ["http.runFlow", { path: PATH, from: 3, env: "test", address: "http://localhost:5080" }],
    [
      "http.debugFlowStep",
      { path: PATH, step: 3, stop: { path: "/dev/acme-api/src/Orders/OrderService.cs", line: 57 } },
    ],
    ["http.openConsole", { sql: "select *\nfrom orders\nwhere shop_id = '7';" }],
  ]);
  done();
});

test("the steps are walked with the keyboard", async ({ page }) => {
  const done = await open(page, "FlowLight");
  const asked = await record(page);
  await expect(page.getByText("6 passed, 181 ms")).toBeVisible();
  await expect(current(page)).toContainText("After closing");
  await current(page).focus();
  await page.keyboard.press("ArrowDown");
  await expect(steps(page).nth(3)).toBeFocused();
  await expect(page.getByRole("heading", { name: "4. At closing time" })).toBeVisible();
  await page.keyboard.press("End");
  await expect(current(page)).toContainText("Clean up");
  await page.keyboard.press("Home");
  await expect(steps(page).first()).toBeFocused();
  await page.keyboard.press("Meta+Enter");
  await expect.poll(async () => (await asked()).length).toBe(1);
  done();
});

test("the steps stand above the open one in a narrow window", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  const done = await open(page, "Flow");
  const view = page.getByRole("list", { name: "Steps" });
  const wide = await view.evaluate((el) => el.scrollWidth <= el.clientWidth);
  expect(wide).toBe(true);
  done();
});
