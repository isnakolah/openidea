/** The Design view of the Work tab: choosing with a note, notes on the chosen one, and what was built beside it. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const step = (page: Page, name: string) =>
  page.getByRole("list", { name: "Steps of the design" }).getByRole("button", { name, exact: true });
const width = async (page: Page, name: string) =>
  (await page.getByRole("region", { name }).locator("iframe").boundingBox())!.width;

test("two options stand side by side and one is chosen with a note, from the keyboard", async ({ page }) => {
  const done = await open(page, "Design");
  await expect(step(page, "Options")).toHaveAttribute("aria-current", "step");
  await expect(page.getByText("Which one do we build?")).toBeVisible();
  expect(await width(page, "Option A, A banner over the menu")).toBeCloseTo(
    await width(page, "Option B, A page of its own"),
    0,
  );
  await page.getByRole("textbox", { name: "What to change" }).fill("Keep the button.");
  await page.getByRole("button", { name: "Choose A", exact: true }).press("Enter");
  await expect(step(page, "Chosen")).toHaveAttribute("aria-current", "step");
  await expect(step(page, "Chosen")).toBeFocused();
  await expect(page.getByRole("list", { name: "Notes on the design" })).toContainText("Keep the button.");
  await expect(page.getByRole("navigation", { name: "Designs" })).toContainText("Option A chosen");
  done();
});

test("a later step waits for the choice", async ({ page }) => {
  const done = await open(page, "DesignLight");
  await step(page, "Built").click({ force: true });
  await expect(page.getByText("Choose A or B first.").first()).toBeVisible();
  await expect(step(page, "Options")).toHaveAttribute("aria-current", "step");
  done();
});

test("a note lands where the chosen design was clicked", async ({ page }) => {
  const done = await open(page, "DesignChosen");
  await expect(page.getByRole("button", { name: /Not chosen/ })).toBeVisible();
  await page.getByRole("button", { name: "Add a Note" }).click();
  const spot = page.getByRole("button", { name: "Place the note here" });
  const box = (await spot.boundingBox())!;
  await spot.click({ position: { x: box.width / 4, y: box.height / 2 } });
  const words = page.getByRole("textbox", { name: "Your note" });
  await words.fill("Say when it opens again");
  await words.press("Enter");
  await expect(page.getByRole("button", { name: "Add a Note" })).toBeFocused();
  const pin = (await page.getByRole("button", { name: "Note 3", exact: true }).boundingBox())!;
  expect(Math.abs(pin.x + pin.width / 2 - (box.x + box.width / 4))).toBeLessThan(3);
  done();
});

test("what was built stands beside its design and is sent back with a note", async ({ page }) => {
  const done = await open(page, "DesignDiffers");
  const shot = page.getByRole("img", { name: "Shop closed message, as it was built" });
  await expect(shot).toBeVisible();
  const design = (await page.getByTitle("Closed, over the menu").boundingBox())!;
  expect(Math.abs((await shot.boundingBox())!.width - design.width)).toBeLessThan(2);
  await expect(page.getByText("2 things differ")).toBeVisible();

  const back = page.getByRole("button", { name: "Send Back With a Note" });
  await back.press("Enter");
  const words = page.getByRole("textbox", { name: "What is not right" });
  await expect(words).toBeFocused();
  await words.press("Escape");
  await expect(back).toBeFocused();
  await back.press("Enter");
  await words.fill("Make the button as wide as the banner");
  await words.press("Enter");
  await expect(step(page, "Chosen")).toBeFocused();
  await expect(page.getByRole("navigation", { name: "Designs" })).toContainText("Sent back, being built again");
  done();
});

test("what matches is said to be right", async ({ page }) => {
  const done = await open(page, "DesignBuilt");
  await expect(page.getByText("Matches the design")).toBeVisible();
  await page.getByRole("button", { name: "Looks Right", exact: true }).press("Enter");
  await expect(page.getByText("You said it looks right")).toBeVisible();
  done();
});

test("nothing is cut off beside a wide tool window", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 640 });
  const done = await open(page, "DesignLight");
  await expect(step(page, "Built")).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByRole("textbox", { name: "What to change" })).toBeInViewport({ ratio: 0.99 });
  await page.getByRole("button", { name: "Choose B", exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "Choose B", exact: true })).toBeInViewport();
  done();
});
