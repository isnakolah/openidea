/** The Project window of a factory with several repositories: home and where I am, or every one. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** Scenes hide the Project window; `ReposPlace` also has the menu of places open. */
async function openProject(page: Page, scene: string, width = 1440) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${scene}: ${e.stack ?? e.message}`));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?factory=${scene}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  const places = page.getByRole("menu", { name: "Where Build and Run work" });
  if (scene.startsWith("ReposPlace")) {
    await expect(places).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await expect(places).toHaveCount(0);
  await page.locator('[data-stripe-button="project"]').click();
  await expect(tree(page)).toBeVisible();
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const tree = (page: Page) => page.locator("[data-project-view]");
const roots = (page: Page) => tree(page).locator('[data-project-icon="repository"]');
const paths = (page: Page) => roots(page).evaluateAll((all) => all.map((r) => r.getAttribute("data-project-path")));
const options = (page: Page) =>
  page.locator('[data-toolwindow="project"] header').getByRole("button", { name: "Options", exact: true });
const choice = (page: Page, name: string) => page.getByRole("menuitemcheckbox", { name, exact: true });

/** The worktree of CRT-840, then home: the browser's sample project, which the scene calls "orders". */
const HERE = ["/dev/payments.worktrees/CRT-840", "/dev/acme-api"];
/** Those with a folder on this machine: `loyalty` and `menu` have none. */
const OTHERS = ["/dev/shared-contracts", "/dev/kitchen-screen", "/dev/notify"];

for (const [scene, width] of [
  ["ReposPlace", 1440],
  ["ReposPlaceLight", 900],
] as const)
  test(`${scene} shows home and the task's repository, then every one (${width} px)`, async ({ page }) => {
    const done = await openProject(page, scene, width);
    await expect.poll(() => paths(page)).toEqual(HERE);
    await expect(roots(page).nth(0)).toContainText("payments");
    await expect(roots(page).nth(0)).toContainText("CRT-840");
    await expect(roots(page).nth(1)).toContainText("orders");
    await expect(roots(page).nth(1)).toContainText("main");

    // By keyboard, as with any menu.
    await options(page).press("Enter");
    await expect(choice(page, "Home and Where I Am")).toBeChecked();
    await choice(page, "Every Repository").press("Enter");
    await expect.poll(() => paths(page)).toEqual([...HERE, ...OTHERS]);
    await expect(options(page)).toBeFocused();

    await options(page).click();
    await expect(choice(page, "Every Repository")).toBeChecked();
    await choice(page, "Home and Where I Am").click();
    await expect.poll(() => paths(page)).toEqual(HERE);
    done();
  });

test("has no such choice with home alone", async ({ page }) => {
  const done = await openProject(page, "Main");
  await options(page).click();
  await expect(page.getByRole("menuitem", { name: "Behavior", exact: true })).toBeVisible();
  await expect(choice(page, "Every Repository")).toHaveCount(0);
  await expect(roots(page)).toHaveCount(0);
  done();
});
