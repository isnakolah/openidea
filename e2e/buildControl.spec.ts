/** Build in the title bar: its sign, its menu, and the window that says where and by whom a build failed. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, scene: string, width = 1440, height = 900) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${scene}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height });
  await page.goto(`/?factory=${scene}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const group = (page: Page, where: string) => page.getByRole("group", { name: `Build in ${where}`, exact: true });
const hammer = (page: Page, where: string) =>
  group(page, where).getByRole("button", { name: `Build in ${where}`, exact: true });
const arrow = (page: Page, where: string) => group(page, where).locator("button[aria-haspopup=menu]");
const buildWindow = (page: Page) => page.getByRole("region", { name: "Build", exact: true });

/** What the host would say of the first known build. */
const setMark = (page: Page, change: Record<string, unknown>) =>
  page.evaluate(async (over) => {
    const path = "/src/features/build/places.ts";
    const { useBuildMarks, workPlaceNow } = await import(/* @vite-ignore */ path);
    const { root } = workPlaceNow();
    const you = { kind: "you", name: "", role: null, task: null, startedBy: null, taken: false };
    const mark = { root, share: null, result: null, by: you, problems: [], more: 0, changedSince: null, known: true };
    const others = useBuildMarks.getState().marks.filter((m: { root: string }) => m.root !== root);
    useBuildMarks.setState({ marks: [...others, { ...mark, running: false, endedMs: Date.now(), ...over }] });
  }, change);

test("a running build dims the hammer and shows how far it is", async ({ page }) => {
  const done = await open(page, "BuildRunning");
  await expect(hammer(page, "orders")).toHaveAttribute("aria-disabled", "true");
  await expect(arrow(page, "orders")).toHaveAccessibleName(/^Being built by you, \d+%$/);
  await arrow(page, "orders").click();
  const menu = page.getByRole("menu", { name: "Build in orders" });
  await expect(menu.getByRole("menuitem").first()).toContainText("Stop Build");
  await expect(menu.getByRole("menuitem", { name: "Build Project" })).toHaveCount(0);
  done();
});

for (const scene of ["BuildFailed", "BuildFailedLight"])
  for (const width of [1440, 1100, 900])
    test(`${scene} at ${width}: the errors are in the menu and the window says where it failed`, async ({ page }) => {
      const done = await open(page, scene, width);
      await expect(group(page, "#49").locator("[data-sign=failed] svg")).toBeVisible();
      const view = buildWindow(page);
      await expect(view.getByText(/^Failed .*15:04, in #49, built by the Builder$/)).toBeAttached();
      for (const name of ["Build Again", "Fix with Claude"])
        await expect(view.getByRole("button", { name })).toBeInViewport({ ratio: 1 });

      await arrow(page, "#49").click();
      const menu = page.getByRole("menu", { name: "Build in #49" });
      await expect(menu).toContainText(/2 errors, built .*15:04 by the Builder/);
      await expect(menu.getByRole("menuitem", { name: /WaitingList\.cs:31/ })).toBeInViewport({ ratio: 1 });
      await expect(menu.getByRole("menuitem", { name: /Rebuild Project/ })).toBeVisible();
      done();
    });

test("in a narrow window the messages stand over the output, and are not cut", async ({ page }) => {
  const done = await open(page, "BuildFailed", 900);
  const view = buildWindow(page);
  const name = view.getByText("WaitingListController.cs", { exact: true }).first();
  await expect(name).toBeVisible();
  await expect.poll(() => name.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const [tree, output] = [
    (await view.getByRole("tree").boundingBox())!,
    (await view.getByRole("log", { name: "Build output" }).boundingBox())!,
  ];
  expect(output.y).toBeGreaterThanOrEqual(tree.y + tree.height - 1);
  done();
});

test("the menu works with the keyboard and gives the focus back to its arrow", async ({ page }) => {
  const done = await open(page, "BuildFailed");
  await hammer(page, "#49").focus();
  await page.keyboard.press("Tab");
  await expect(arrow(page, "#49")).toBeFocused();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu", { name: "Build in #49" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem").and(page.locator(":focus"))).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(arrow(page, "#49")).toBeFocused();
  done();
});

test("the sign follows the build, also with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const done = await open(page, "MotionRun");
  const control = group(page, "orders");
  await expect(control.locator("[data-sign=none]")).toBeAttached();
  await setMark(page, { running: true, endedMs: null });
  await expect(hammer(page, "orders")).toHaveAttribute("aria-disabled", "true");
  const line = control.locator(":scope > span[aria-hidden=true] > span");
  await expect(line).toHaveCSS("animation-name", "none");
  await setMark(page, { running: true, endedMs: null, share: 0.5 });
  await expect(line).toHaveCSS("transform", "matrix(0.5, 0, 0, 1, 0, 0)");
  await setMark(page, { result: "passed" });
  await expect(control.locator("[data-sign=passed] svg")).toBeVisible();
  await expect(line).toHaveCount(0);
  await expect(arrow(page, "orders")).toHaveAccessibleName(/^Up to date, built at \d\d:\d\d by you$/);
  done();
});

test("a project with nothing to build has no Build in the title bar", async ({ workbench: page }) => {
  await expect(page.getByRole("group", { name: /^Build/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Build Project", exact: true })).toHaveCount(0);
});
