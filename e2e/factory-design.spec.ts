/** Designs: the list beside the canvas, a feature's story and approval, and what fills Built. */
import type { Page } from "@playwright/test";
import {
  approval,
  approveInBox,
  frame,
  list as pages,
  nameOf,
  openScene as open,
  row,
  field,
  sheet,
  steps,
} from "./designCanvas";
import { expect, test } from "./fixtures";

/** The row of a feature; what is built for the same people has one too, further down. */
const feature = (page: Page) => row(page, /^For guests/).first();
/** The band of a feature that is coming, at the top of the canvas. */
const guests = (page: Page) => sheet(page).getByRole("region", { name: "For guests", exact: true }).first();
/** The step beside the name of a design. */
const stepOf = (page: Page, design: string, name: string) =>
  nameOf(sheet(page), design).getByRole("button", { name, exact: true });

test("Built is only looked at, and a page of it is copied to Coming Next", async ({ page }) => {
  const done = await open(page, "DesignBuiltShelf");
  await row(page, /^For guests, 2 designs, Built/).click();
  const booking = pages(page).getByRole("treeitem", { name: "Booking", exact: true });
  await booking.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Copy to Coming Next" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Rename…" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Copy to Coming Next" }).click();
  await expect(row(page, /^Booking, Drawn$/)).toBeVisible();
  // The copy stands under the screen it was copied from, and is chosen.
  await expect(sheet(page).locator("[data-frame^='booking-'][aria-pressed=true]")).toBeVisible();
  done();
});

test("the list is walked, searched and left with the keyboard", async ({ page }) => {
  const done = await open(page, "DesignNext");
  const before = (await frame(sheet(page), "checkout-tip/checkout/usual").boundingBox())!;
  await pages(page).focus();
  await page.keyboard.type("menu");
  await expect(field(page)).toHaveValue("menu");
  await page.keyboard.press("Enter");
  await expect(frame(sheet(page), "site/home/usual")).toHaveAttribute("aria-pressed", "true");
  await expect(field(page)).toBeFocused();
  await row(page, /^Menu page/).click();
  await expect(frame(sheet(page), "site/menu/usual")).toHaveAttribute("aria-pressed", "true");
  await field(page).focus();
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveCount(0);
  // Back where the search began, with the keyboard on the canvas.
  await expect(page.locator("[data-design-canvas=design]:focus, [data-design-canvas=design] :focus")).toHaveCount(1);
  const after = (await frame(sheet(page), "checkout-tip/checkout/usual").boundingBox())!;
  expect(Math.abs(after.y - before.y)).toBeLessThan(2);
  done();
});

test("a page is renamed and moved from the keyboard", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await row(page, /^Tip at checkout/).click();
  await expect(pages(page)).toBeFocused();
  await page.keyboard.press("Alt+Shift+ArrowUp");
  await expect(pages(page).getByRole("treeitem").nth(2)).toHaveAccessibleName(/^Tip at checkout/);
  await page.keyboard.press("F2");
  await page.getByRole("textbox", { name: "Name of Tip at checkout" }).fill("Tips");
  await page.keyboard.press("Enter");
  await expect(row(page, /^Tips/)).toBeVisible();
  await expect(pages(page)).toBeFocused();
  done();
});

test("a page is dragged into another group", async ({ page }) => {
  const done = await open(page, "DesignNext");
  const from = (await row(page, /^Tip at checkout/).boundingBox())!;
  const to = (await row(page, /^Table plan/).boundingBox())!;
  await page.mouse.move(from.x + 60, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 6 });
  await page.mouse.move(to.x + 60, to.y + to.height - 2, { steps: 3 });
  await page.mouse.up();
  // Two features with their designs come before what is built.
  await expect(pages(page).getByRole("treeitem").nth(6)).toHaveAccessibleName(/^Tip at checkout/);
  done();
});

test("panning over a design moves the canvas and chooses nothing else", async ({ page }) => {
  const done = await open(page, "DesignNext");
  const chosen = frame(sheet(page), "checkout-tip/checkout/usual");
  await expect(chosen).toHaveAttribute("aria-pressed", "true");
  const other = frame(sheet(page), "checkout-tip/checkout/declined");
  const before = (await other.boundingBox())!;
  const at = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(at.x, at.y - 60, { steps: 4 });
  await page.mouse.up({ button: "middle" });
  await expect.poll(async () => (await other.boundingBox())!.y).toBeCloseTo(before.y - 60, 0);
  await expect(chosen).toHaveAttribute("aria-pressed", "true");
  await expect(other).toHaveAttribute("aria-pressed", "false");
  done();
});

test("the list shows one kind of designs until it is pressed again", async ({ page }) => {
  const done = await open(page, "DesignNext");
  const waits = page.getByRole("toolbar", { name: "Show only" }).getByRole("button", { name: /^Waits for you/ });
  const all = await pages(page).getByRole("treeitem").count();
  await waits.press("Enter");
  await expect(waits).toHaveAttribute("aria-pressed", "true");
  await expect(pages(page).getByRole("treeitem")).toHaveCount(2);
  await waits.press("Enter");
  await expect(pages(page).getByRole("treeitem")).toHaveCount(all);
  done();
});

test("the story of a feature is said in its place", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await feature(page).click();
  await guests(page).getByRole("button", { name: "Say who wants this and why" }).press("Enter");
  const story = page.getByRole("textbox", { name: "Story of For guests" });
  await expect(story).toBeFocused();
  await page.keyboard.type("As a guest, I want to tip while I pay, so that nobody has to ask.");
  await page.keyboard.press("Enter");
  await expect(story).toHaveCount(0);
  await expect(guests(page)).toContainText("As a guest, I want to tip while I pay, so that nobody has to ask.");
  const change = guests(page).getByRole("button", { name: "Change the Story" });
  await expect(change).toBeFocused();
  await page.keyboard.press("Enter");
  await story.fill("Something else");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Something else")).toHaveCount(0);
  await expect(change).toBeFocused();
  done();
});

test("the box of an approval gives the keyboard back", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await row(page, /^Where Pay goes/).click();
  const make = stepOf(page, "pay-place", "Approve This Design");
  await make.press("Enter");
  await expect(approval(page).getByRole("heading", { name: "Where Pay goes" })).toBeVisible();
  await expect(approval(page)).toContainText("One story on the board, to be picked up.");
  await expect(approveInBox(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(approval(page)).toHaveCount(0);
  await expect(make).toBeFocused();
  done();
});

test("Escape in the story of the box leaves the box open", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await feature(page).click();
  await guests(page).getByRole("button", { name: "Approve", exact: true }).press("Enter");
  await approval(page).getByRole("textbox", { name: "Story of For guests" }).fill("Something else");
  await page.keyboard.press("Escape");
  await expect(approval(page)).toBeVisible();
  await expect(approveInBox(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(approval(page)).toHaveCount(0);
  done();
});

test("a design that waits for a choice says so instead of opening the box", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await row(page, /^Staff view/).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Approve", exact: true }).click();
  await expect(page.getByText("Choose an option first.").first()).toBeVisible();
  await expect(approval(page)).toHaveCount(0);
  done();
});

test("an option is chosen in a project without a factory", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ `/src/features/factory/${path}`);
    await (await load("sample/client.ts")).sampleClient.turnOff();
    await (await load("store.ts")).refreshFactory();
  });
  await row(page, /^Staff view/).click();
  await expect(frame(sheet(page), "staff-view/by-time/usual")).toHaveAttribute("aria-pressed", "true");
  await steps(page).getByRole("button", { name: "Choose A", exact: true }).press("Enter");
  // It was on a task before, which goes on with the option.
  await expect(row(page, /^Staff view, Approved: #52/)).toBeVisible();
  await expect(sheet(page).getByText("By time · Chosen", { exact: true })).toBeVisible();
  await expect(sheet(page).getByText("By table · Not chosen", { exact: true })).toBeVisible();
  await expect(page.getByText("The design book was not changed")).toHaveCount(0);
  done();
});

test("a feature is approved from the keyboard, taken back and approved again", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await feature(page).click({ button: "right" });
  // Letters move in a menu.
  await expect(page.getByRole("menuitem", { name: "Approve", exact: true })).toBeVisible();
  await page.keyboard.press("a");
  await page.keyboard.press("Enter");
  // What can't be approved yet is named with the reason, and stays as it is.
  const left = approval(page).getByRole("region", { name: "Left out" });
  await expect(left.getByRole("listitem")).toHaveCount(2);
  await expect(left).toContainText("Has no drawing yet");
  await expect(approval(page).getByRole("checkbox")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(approval(page)).toHaveCount(0);
  await expect(page.getByText(/ is on the board\.$/).first()).toBeVisible();
  await expect(row(page, /^Where Pay goes, Approved: /)).toBeVisible();
  await expect(row(page, /^Tip at checkout, Not drawn yet/)).toBeVisible();
  await expect(pages(page)).toBeFocused();

  await row(page, /^Where Pay goes/).click();
  await stepOf(page, "pay-place", "Take Back the Approval").press("Enter");
  await expect(page.getByText("The approval is taken back.").first()).toBeVisible();
  await expect(row(page, /^Where Pay goes, B is chosen/)).toBeVisible();
  await page.getByRole("button", { name: "Approve Again" }).first().click();
  await expect(row(page, /^Where Pay goes, Approved: /)).toBeVisible();
  await expect(approval(page)).toHaveCount(0);
  done();
});

test("a feature and its Approve stay in view in a narrow window", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 700 });
  const done = await open(page, "DesignNext");
  await feature(page).click();
  await expect(guests(page).getByRole("button", { name: "Open For guests" })).toBeInViewport({ ratio: 0.99 });
  await expect(guests(page).getByRole("button", { name: "Approve", exact: true })).toBeInViewport({ ratio: 0.99 });
  done();
});

const bar = (page: Page) => page.getByRole("toolbar", { name: "Design book" });

test("a capture is asked for and followed without leaving its button", async ({ page }) => {
  const done = await open(page, "DesignLeftOut");
  const capture = bar(page).getByRole("button", { name: "Capture", exact: true });
  await capture.press("Enter");
  await expect(page.getByRole("progressbar", { name: "Capture" })).toBeVisible();
  await expect(capture).toBeFocused();
  await expect(page.getByText("6 the same")).toBeVisible({ timeout: 10_000 });
  await expect(capture).toBeFocused();
  done();
});

test("what looks private is accepted from the keyboard", async ({ page }) => {
  const done = await open(page, "DesignLeftOut");
  const left = page.getByRole("region", { name: "Left out" });
  await expect(left).toContainText("2 screens were left out");
  await left.getByRole("button", { name: "Accept as Sample" }).first().press("Enter");
  await expect(left).toContainText("1 screen was left out");
  await expect(left.getByRole("button", { name: "Accept as Sample" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bar(page).getByRole("button", { name: "Capture", exact: true })).toBeFocused();
  done();
});

test("a running capture says how far it is at every width", async ({ page }) => {
  const done = await open(page, "DesignCapturing");
  for (const width of [1400, 760]) {
    // oxlint-disable-next-line no-await-in-loop
    await page.setViewportSize({ width, height: 700 });
    // oxlint-disable-next-line no-await-in-loop
    await expect(page.getByText("3 of 5")).toBeInViewport({ ratio: 0.99 });
    // oxlint-disable-next-line no-await-in-loop
    await expect(bar(page).getByRole("button", { name: "Capture", exact: true })).toBeInViewport({ ratio: 0.99 });
  }
  done();
});

test("Built without a drawing offers to find the screens", async ({ page }) => {
  const done = await open(page, "DesignBuiltEmpty");
  await expect(bar(page).getByRole("button", { name: "Capture", exact: true })).toBeVisible();
  await expect(bar(page).getByRole("button", { name: "Find Screens" })).toBeVisible();
  done();
});

test("how Built is filled is changed in a box that gives the keyboard back", async ({ page }) => {
  const done = await open(page, "DesignPictures");
  await expect(bar(page).getByText("Pictures come from the Tester")).toBeVisible();
  const more = bar(page).getByRole("button", { name: "More", exact: true });
  await more.press("Enter");
  await page.getByRole("menuitem", { name: "How Built Is Filled…" }).press("Enter");
  const box = page.getByRole("dialog", { name: "How Built Is Filled" });
  await expect(box).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await more.press("Enter");
  await page.getByRole("menuitem", { name: "How Built Is Filled…" }).press("Enter");
  await box.getByRole("radio", { name: "The browser" }).check();
  await box.getByRole("button", { name: "Save" }).press("Enter");
  await expect(box).toHaveCount(0);
  await expect(bar(page).getByRole("button", { name: "Capture", exact: true })).toBeVisible();
  done();
});
