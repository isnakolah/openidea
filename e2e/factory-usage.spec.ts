/** The Usage view of a task: scope, tables, the trace and the servers nobody called. */
import type { Page } from "@playwright/test";
import { expect, runFromNews, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  await expect(page.locator("[data-factory-usage='52']")).toBeVisible();
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const usage = (page: Page) => page.locator("[data-factory-usage='52']");
const box = (page: Page, name: string) => usage(page).getByRole("region", { name });
const tile = (page: Page, name: string) => usage(page).locator("dl > div").filter({ hasText: name }).first();

for (const screen of ["TaskUsage", "TaskUsageLight", "TaskUsageRunning"])
  test(`${screen} opens and fits its page`, async ({ page }) => {
    const done = await open(page, screen);
    const wide = await usage(page).evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
    done();
  });

test("the totals fill their rows at every width", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const done = await open(page, "TaskUsage");
  const rows = () =>
    usage(page)
      .locator("dl")
      .first()
      .evaluate((dl) => {
        const right = dl.getBoundingClientRect().right;
        const byTop = new Map<number, { tiles: number; right: number }>();
        for (const tile of dl.children) {
          const box = tile.getBoundingClientRect();
          const row = byTop.get(Math.round(box.top)) ?? { tiles: 0, right: 0 };
          byTop.set(Math.round(box.top), { tiles: row.tiles + 1, right: Math.max(row.right, box.right) });
        }
        return [...byTop.values()].map((r) => [r.tiles, Math.round(right - r.right)]);
      });
  await expect.poll(rows).toEqual([[5, 0]]);
  await page.setViewportSize({ width: 1100, height: 700 });
  await expect.poll(rows).toEqual([
    [3, 0],
    [2, 0],
  ]);
  done();
});

test("a tool's name takes the room it needs, and every bar starts at the same place", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const done = await open(page, "TaskUsage");
  await page.getByRole("button", { name: /^Show usage of/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "Lead" }).click();
  const rows = box(page, "By tool").getByRole("listitem");
  await expect(rows.filter({ hasText: "Azure DevOps: work_item" })).toBeVisible();
  const cut = await rows.evaluateAll(
    (all) =>
      all.filter((r) => {
        const name = r.querySelector("span > span")!;
        return name.scrollWidth > name.clientWidth;
      }).length,
  );
  expect(cut).toBe(0);
  const starts = await rows
    .locator("i")
    .evaluateAll((bars) => bars.map((b) => Math.round(b.getBoundingClientRect().left)));
  expect(new Set(starts).size).toBe(1);
  done();
});

test("the scope menu shows one agent alone, from the keyboard", async ({ page }) => {
  const done = await open(page, "TaskUsage");
  await expect(tile(page, "Tokens")).toContainText("412k");
  const scope = page.getByRole("button", { name: /^Show usage of/ });
  await scope.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(scope).toHaveText("Builder");
  await expect(tile(page, "Tokens")).toContainText("231k");
  await expect(scope).toBeFocused();
  done();
});

test("the tables hold the numbers of the bars", async ({ page }) => {
  const done = await open(page, "TaskUsage");
  const bars = box(page, "By agent").getByRole("listitem");
  const short = await bars.evaluateAll((rows) => rows.map((r) => (r.children[2]?.textContent ?? "").replace("k", "")));
  const widths = await bars.evaluateAll((rows) =>
    rows.map((r) => [...r.querySelectorAll("i")].reduce((n, i) => n + i.getBoundingClientRect().width, 0)),
  );
  await page.getByRole("button", { name: "Show as Tables" }).click();
  const rows = page.getByRole("table", { name: "By agent" }).locator("tbody tr");
  await expect(rows).toHaveCount(short.length);
  const totals = await rows.evaluateAll((all) =>
    all.map((r) => Number((r.querySelectorAll("td")[2]?.textContent ?? "").replace(/\D/g, ""))),
  );
  expect(totals.map((n) => String(Math.round(n / 1000)))).toEqual(short);
  // The bars are drawn to the same scale.
  for (const [i, width] of widths.entries()) expect(width / widths[0]!).toBeCloseTo(totals[i]! / totals[0]!, 1);
  done();
});

test("the trace is copied, and opens on a timeline", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const done = await open(page, "TaskUsage");
  await page.getByRole("button", { name: "Copy Trace as OpenTelemetry" }).click();
  await expect(page.getByText("The trace is copied in OpenTelemetry format.").first()).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("resourceSpans");

  await page.getByRole("button", { name: "Open Trace" }).focus();
  await page.keyboard.press("Enter");
  const back = page.getByRole("button", { name: "Back to Usage" });
  await expect(back).toBeFocused();
  const turn = usage(page).getByRole("button", { expanded: false }).nth(5);
  await turn.focus();
  await page.keyboard.press("Enter");
  await expect(usage(page).getByRole("button", { expanded: true })).toHaveCount(1);
  await expect(usage(page).getByText("Read", { exact: true }).first()).toBeVisible();
  await back.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Open Trace" })).toBeFocused();

  // Escape is the same step: to Usage, and only the next one to the task.
  await page.keyboard.press("Enter");
  await expect(back).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Open Trace" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(usage(page)).toHaveCount(0);
  done();
});

test("servers nobody called are turned off for this task and can come back", async ({ page }) => {
  const done = await open(page, "TaskUsage");
  const loaded = box(page, "Loaded for the agents");
  await expect(loaded).toContainText("Jira and Browser were never called here: about 6k tokens in every turn.");
  await loaded.getByRole("button", { name: "Turn Them Off for This Task" }).focus();
  await page.keyboard.press("Enter");
  await expect(loaded).toContainText("2 of 2");
  await expect(loaded.getByRole("button", { name: "Turn On Again" })).toBeFocused();
  await runFromNews(page, /^Off for CRT-733/, "Undo");
  await expect(loaded.getByRole("button", { name: "Turn Them Off for This Task" })).toBeVisible();
  await expect(loaded).toContainText("2 of 4");
  done();
});
