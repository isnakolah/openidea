/** What the specs of the design canvas share: its parts by the names they have on the page. */
import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

/** Opens a sample screen; the function it returns fails on an uncaught page error. */
export async function openScene(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

/** The large canvas of the Design tool. */
export const sheet = (page: Page) => page.locator("[data-design-canvas=design]");
export const frame = (on: Page | Locator, key: string) => on.locator(`[data-frame=${JSON.stringify(key)}]`);
/** The names of a design: over its lines, or held at the edge. */
export const nameOf = (on: Page | Locator, design: string) => on.locator(`[data-name=${JSON.stringify(design)}]`);
export const band = (on: Page | Locator, key: string) => on.locator(`[data-band=${JSON.stringify(key)}]`);

export const list = (page: Page) => page.getByRole("tree", { name: "Designs" });
export const row = (page: Page, name: RegExp) => list(page).getByRole("treeitem", { name });
export const field = (page: Page) => page.getByRole("textbox", { name: "Find in Designs" });
/** The actions over the chosen frame. */
export const steps = (page: Page) => page.getByRole("toolbar", { name: "This design" });
export const approval = (page: Page) => page.getByRole("dialog", { name: "Approve", exact: true });
/** The canvas in the box has bands with an Approve of their own. */
export const approveInBox = (page: Page) => approval(page).locator("button[type=submit]");
