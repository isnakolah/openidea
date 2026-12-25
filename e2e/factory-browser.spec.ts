/** The Browser view of Work: watching the product run, taking it over, and starting it. */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const bar = (page: Page) => page.getByRole("toolbar", { name: "Browser" });
const product = (page: Page) => page.locator("[data-sample-page]");
const width = (page: Page) =>
  product(page)
    .locator("iframe")
    .evaluate((el) => Math.round(el.clientWidth));

test("Take Over makes the Tester wait and Hand Back lets it go on", async ({ page }) => {
  const done = await open(page, "Browser");
  await expect(product(page)).toBeVisible();
  await expect(bar(page).getByRole("status")).toContainText("The Tester is driving");
  await bar(page).getByRole("button", { name: "Take Over" }).focus();
  await page.keyboard.press("Enter");
  await expect(bar(page).getByRole("status")).toContainText("You are driving");
  await expect(page.getByText("You are driving. The Tester waits.")).toBeVisible();
  await expect(bar(page).getByRole("button", { name: "Hand Back" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bar(page).getByRole("status")).toContainText("The Tester is driving");
  done();
});

test("the device menu changes the size of the page", async ({ page }) => {
  const done = await open(page, "Browser");
  expect(await width(page)).toBe(393);
  await bar(page).getByRole("button", { name: "Phone, 393" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Small phone, 320" }).click();
  await expect(bar(page).getByRole("button", { name: "Small phone, 320" })).toBeFocused();
  expect(await width(page)).toBe(320);
  done();
});

test("at a phone's width the page sits in the middle, in the frame of a phone", async ({ page }) => {
  const done = await open(page, "Browser");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const middle = async (what: Locator) => {
    const box = (await what.boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  for (const size of [null, "Small phone, 320"]) {
    if (size) {
      await bar(page).getByRole("button", { name: "Phone, 393" }).click();
      await page.getByRole("menuitemcheckbox", { name: size }).click();
    }
    const frame = product(page).locator("iframe");
    await expect(frame).toHaveCSS("border-radius", "22px");
    const [at, of] = [await middle(frame), await middle(product(page))];
    expect(Math.abs(at[0]! - of[0]!)).toBeLessThanOrEqual(1);
    expect(Math.abs(at[1]! - of[1]!)).toBeLessThanOrEqual(1);
  }
  done();
});

test("every control of the toolbar is reached from the keyboard, past the address", async ({ page }) => {
  const done = await open(page, "Browser");
  const control = (name: string) => bar(page).getByRole("button", { name, exact: true });
  const address = bar(page).getByRole("textbox", { name: "Address" });
  await control("Back").focus();
  for (const name of [
    "Forward",
    "Reload",
    "Phone, 393",
    "Take Over",
    "Open in the Browser Tab",
    "Open Web Inspector",
    "Back",
  ]) {
    await page.keyboard.press("ArrowRight");
    await expect(control(name)).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(address).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowRight");
  await expect(address).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(control("Back")).toBeFocused();
  // The device menu opens by key and gives the keyboard back.
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(control("Phone, 393")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(control("Phone, 393")).toBeFocused();
  done();
});

test("a typed address stays when another view of Work is looked at, and Escape takes it back", async ({ page }) => {
  const done = await open(page, "Browser");
  const address = bar(page).getByRole("textbox", { name: "Address" });
  await address.fill("localhost:5173/orders");
  await page.locator('[data-work-view="board"]').click();
  await expect(product(page)).toHaveCount(0);
  await page.locator('[data-work-view="browser"]').click();
  await expect(product(page)).toBeVisible();
  await expect(address).toHaveValue("localhost:5173/orders");
  await address.focus();
  await page.keyboard.press("Escape");
  await expect(address).toHaveValue("localhost:5173/checkout");
  done();
});

test("nothing is cut off the toolbar in a narrow window", async ({ page }) => {
  const done = await open(page, "Browser");
  for (const size of [
    { width: 900, height: 700 },
    { width: 700, height: 600 },
  ]) {
    await page.setViewportSize(size);
    for (const name of ["Phone, 393", "Take Over", "Open Web Inspector"])
      await expect(bar(page).getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  await expect(page.getByRole("complementary", { name: "What was tried" })).toBeVisible();
  done();
});

test("the address stays readable beside the Lead's window, and the buttons lose their words first", async ({
  page,
}) => {
  const done = await open(page, "BrowserLight");
  const address = bar(page).getByRole("textbox", { name: "Address" });
  for (const size of [1100, 900, 760, 600]) {
    await page.setViewportSize({ width: size, height: 700 });
    await expect
      .poll(() => address.evaluate((el) => el.scrollWidth - el.clientWidth), { message: `${size}px` })
      .toBeLessThanOrEqual(1);
    await expect(bar(page).getByRole("button", { name: "Take Over", exact: true })).toBeInViewport({ ratio: 1 });
  }
  done();
});

test("with nothing running there is one thing to press, and the keyboard stays in the view", async ({ page }) => {
  const done = await open(page, "BrowserEmpty");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByText("Nothing is running")).toBeVisible();
  await page.getByRole("button", { name: "Start the App" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Starting the app")).toBeFocused();
  await expect(product(page)).toBeVisible();
  await expect(bar(page).getByRole("textbox", { name: "Address" })).toBeFocused();
  done();
});

test("a task's result is started, and another chosen beside the page", async ({ page }) => {
  const done = await open(page, "BrowserStart");
  const address = bar(page).getByRole("textbox", { name: "Address" });
  const beside = page.getByRole("complementary", { name: "What was tried" });
  await page.getByRole("button", { name: "Start the Result of CRT-733" }).click();
  await expect(product(page)).toBeVisible();
  await expect(address).toHaveValue("localhost:5173/checkout");
  await expect(address).toBeFocused();

  await beside.getByRole("button", { name: "worktree of CRT-733" }).click();
  await page.getByRole("menuitem", { name: "Start the App" }).click();
  await expect(address).toHaveValue("localhost:5174/");
  await beside.getByRole("button", { name: "main checkout" }).click();
  await page
    .getByRole("menu")
    .getByText(/^CRT-733/)
    .click();
  await expect(address).toHaveValue("localhost:5173/checkout");
  await expect(beside.getByRole("button", { name: "CRT-733", exact: true })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("#CRT");
  done();
});

test("a product that is no web page is pointed to its own tab", async ({ page }) => {
  const done = await open(page, "BrowserGame");
  await expect(page.getByText("This product runs in Game, not in a browser")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  done();
});
