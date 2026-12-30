/** What stands over a chosen frame of the design canvas, and what its steps bring up beside or in the frame. */
import type { Page } from "@playwright/test";
import {
  approval,
  approveInBox,
  boxOf,
  frame,
  goTo,
  inFactory,
  nameOf,
  openScene as open,
  row,
  sheet,
  steps,
} from "./designCanvas";
import { expect, test } from "./fixtures";

const TIP = "checkout-tip/checkout/usual";
const DECLINED = "checkout-tip/checkout/declined";
const BUILT = `${TIP}#built`;

const step = (page: Page, name: string) => steps(page).getByRole("button", { name, exact: true });
/** The whole toolbar, in its order. */
const expectSteps = (page: Page, names: string[]) =>
  expect
    .poll(() =>
      steps(page)
        .getByRole("button")
        .evaluateAll((all) => all.map((el) => el.getAttribute("aria-label"))),
    )
    .toEqual(names);
/** Between what every drawn frame has. */
const around = (...own: string[]) => ["Try It", "Comment", ...own, "More"];

const earlier = (page: Page) => page.getByRole("toolbar", { name: "Earlier Drawings" });
const changes = (page: Page) => page.getByRole("region", { name: "What Changed", exact: true });

test("a drawn design is approved over its frame, taken back, and its story opened", async ({ page }) => {
  const done = await open(page, "CanvasNearSelected");
  await expectSteps(page, around("Approve This Design"));
  await step(page, "Approve This Design").click();
  await expect(approval(page).getByRole("heading", { name: "Tip at checkout" })).toBeVisible();
  await approveInBox(page).click();
  await expect(approval(page)).toHaveCount(0);

  await expectSteps(page, around("Take Back the Approval", "Open the Story"));
  await step(page, "Take Back the Approval").click();
  await expectSteps(page, around("Approve This Design"));

  await step(page, "Approve This Design").click();
  await approveInBox(page).click();
  await step(page, "Open the Story").click();
  await expect(page.locator("[data-factory-task]").getByRole("heading", { level: 1 })).toContainText("Tip at checkout");
  done();
});

test("an open choice is made over the option's frame", async ({ page }) => {
  const done = await open(page, "CanvasNearOptions");
  await expectSteps(page, around("Choose A"));
  await goTo(page, "staff-view/by-table/usual");
  await expectSteps(page, around("Choose B"));
  await step(page, "Choose B").click();
  await expect(sheet(page).getByText("By table · Chosen", { exact: true })).toBeVisible();
  await expect(sheet(page).getByText("By time · Not chosen", { exact: true })).toBeVisible();
  await expect(step(page, "Choose B")).toHaveCount(0);
  done();
});

test("until a chosen design is approved, another option can be chosen instead", async ({ page }) => {
  const done = await open(page, "CanvasNearSelected");
  await goTo(page, "pay-place/checkout-b/usual");
  await expectSteps(page, around("Approve This Design"));
  await goTo(page, "pay-place/checkout-a/usual");
  await expectSteps(page, around("Choose A Instead"));
  await step(page, "Choose A Instead").click();
  await expectSteps(page, around("Approve This Design"));
  await expect(row(page, /^Where Pay goes, A is chosen/)).toBeVisible();
  done();
});

test("a design that is built and not captured yet has Capture", async ({ page }) => {
  const done = await open(page, "DesignLeftOut");
  const left = page.getByRole("region", { name: "Left out" });
  await expect(left).toBeVisible();
  await goTo(page, "table-plan/tonight/usual");
  await expectSteps(page, around("Capture"));
  await step(page, "Capture").click();
  // What the last capture left out makes way for what this one found.
  await expect(left).toHaveCount(0);
  done();
});

test("a built screen says what a design changes in it, and is copied to Coming Next", async ({ page }) => {
  const done = await open(page, "CanvasNearSelected");
  await goTo(page, "booking/checkout/usual");
  await expectSteps(page, around("Copy to Coming Next", "What Changed"));
  await step(page, "What Changed").click();
  await expect(changes(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(changes(page)).toHaveCount(0);
  await step(page, "Copy to Coming Next").click();
  await expect(sheet(page).locator("[data-frame^='checkout-'][aria-pressed=true]")).toBeVisible();
  done();
});

test("several that are chosen can only be approved", async ({ page }) => {
  const done = await open(page, "CanvasNearSelected");
  await frame(sheet(page), DECLINED).click({ modifiers: ["Shift"] });
  await expect(frame(sheet(page), TIP)).toHaveAttribute("aria-pressed", "true");
  await expect(frame(sheet(page), DECLINED)).toHaveAttribute("aria-pressed", "true");
  await expectSteps(page, ["Approve"]);
  await step(page, "Approve").click();
  await expect(approval(page).getByRole("heading", { name: "Tip at checkout" })).toBeVisible();
  done();
});

test("what was built says for each state whether it matches, and looks right", async ({ page }) => {
  const done = await open(page, "CanvasNearAsBuilt");
  const name = nameOf(sheet(page), "checkout-tip").filter({ hasText: "As built" });
  await expect(name).toContainText("#52, 14:20");
  await expect(frame(sheet(page), BUILT)).toHaveAccessibleDescription("2 differences");
  await expect(frame(sheet(page), `${DECLINED}#built`)).toHaveAccessibleDescription("Matches");

  const card = page.getByRole("region", { name: "2 differences", exact: true });
  await expect(card.getByRole("list", { name: "Differences from the design" })).toContainText(
    "The sum has no line above it.",
  );
  await expect(card.getByRole("group", { name: "Differences in this state" })).toContainText("margin-top");

  await expectSteps(page, ["Comment", "Looks Right", "Send Back With a Note", "More"]);
  await step(page, "Looks Right").click();
  await expect(frame(sheet(page), BUILT)).toHaveAccessibleDescription("You said it looks right");
  await expectSteps(page, ["Comment", "Send Back With a Note", "More"]);
  done();
});

test("what was built goes back with a note that is written beside it", async ({ page }) => {
  const done = await open(page, "CanvasNearAsBuilt");
  await step(page, "Send Back With a Note").click();
  const note = page.getByRole("textbox", { name: "What is not right" });
  await expect(note).toBeFocused();
  await page.keyboard.type("Put the line back over the sum.");
  await page.keyboard.press("Enter");
  await expect(note).toHaveCount(0);
  await expect(page.getByText("Sent back with your note.").first()).toBeVisible();
  await expect(frame(sheet(page), BUILT)).toHaveAccessibleDescription("Sent back, being built again");
  await expectSteps(page, ["Comment", "More"]);
  done();
});

test("a design that was built differently leads to the state that differs", async ({ page }) => {
  const done = await open(page, "CanvasNearAsBuilt");
  await goTo(page, DECLINED);
  await expectSteps(page, around("Compare with What Was Built", "Open the Story"));
  await step(page, "Compare with What Was Built").click();
  await expect(frame(sheet(page), BUILT)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", { name: "2 differences", exact: true })).toBeVisible();
  done();
});

test("the Tester's picture stands under the option it was built from", async ({ page }) => {
  const done = await open(page, "DesignBuilt");
  const picture = frame(sheet(page), "closed/over-menu/usual#built");
  await expect(picture).toHaveAttribute("aria-pressed", "true");
  await expect(picture).toBeInViewport();
  // Those that are out of view are not in the page, so the places are asked for.
  const places = await inFactory(
    page,
    async (load) =>
      (await load("design/canvasApi.ts"))
        .placementNow()
        .frames.filter((f) => f.design === "closed")
        .map(({ key, x, y }) => ({ key, x, y })),
    null,
  );
  const at = (key: string) => places.find((f) => f.key === key);
  expect(places.filter((f) => f.key.endsWith("#built")).map((f) => f.key)).toEqual(["closed/over-menu/usual#built"]);
  expect(at("closed/over-menu/usual#built")!.x).toBe(at("closed/over-menu/usual")!.x);
  expect(at("closed/over-menu/usual#built")!.y).toBeGreaterThan(at("closed/over-menu/usual")!.y);
  done();
});

test("What Changed opens beside the frame and gives the keyboard back", async ({ page }) => {
  const done = await open(page, "CanvasNearSelected");
  await step(page, "More").click();
  await page.getByRole("menuitem", { name: "What Changed" }).click();
  const changed = changes(page).getByRole("region", { name: "Changed from the built screen" });
  await expect(changed.getByRole("listitem")).toHaveCount(3);
  await expect(changes(page).getByRole("region", { name: "Styles of this page" })).toBeVisible();
  await changes(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(changes(page)).toHaveCount(0);
  await expect(frame(sheet(page), TIP)).toBeFocused();
  done();
});

test("a long list of changes stays inside the canvas and scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 560 });
  const done = await open(page, "CanvasNearWhatChangedLong");
  await expect(changes(page)).toContainText("The product changed since");
  await expect(changes(page).getByRole("listitem")).toHaveCount(6);
  const [card, canvas] = [await boxOf(changes(page)), await boxOf(sheet(page))];
  expect(card.y + card.height).toBeLessThanOrEqual(canvas.y + canvas.height);
  await changes(page).getByRole("region", { name: "Styles of this page" }).scrollIntoViewIfNeeded();
  await expect(changes(page).getByRole("region", { name: "Styles of this page" })).toBeInViewport();
  done();
});

test("earlier drawings are leafed through in the frame's place, and one is brought back", async ({ page }) => {
  const done = await open(page, "CanvasNearSelected");
  const which = earlier(page).getByRole("status");
  const show = async () => {
    await step(page, "More").click();
    await page.getByRole("menuitem", { name: "Earlier Drawings" }).click();
  };
  await show();
  await expect(which).toHaveText("2 of 2");
  await expect(sheet(page).getByText("The tip stood over the card")).toBeVisible();
  await expect(steps(page)).toHaveCount(0);
  await page.keyboard.press("ArrowLeft");
  await expect(which).toHaveText("1 of 2");
  await expect(earlier(page).getByRole("button", { name: "Earlier", exact: true })).toBeDisabled();
  await page.keyboard.press("ArrowRight");
  await expect(which).toHaveText("2 of 2");
  await page.keyboard.press("ArrowRight");
  await expect(which).toHaveText("Now");
  await expect(earlier(page).getByRole("button", { name: "Bring Back" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(earlier(page)).toHaveCount(0);
  await expect(frame(sheet(page), TIP)).toHaveAttribute("aria-pressed", "true");

  await show();
  await expect(which).toHaveText("2 of 2");
  await earlier(page).getByRole("button", { name: "Bring Back" }).click();
  await expect(earlier(page)).toHaveCount(0);
  // The one that was brought back is the drawing of now, and the one it replaced is an earlier one.
  await show();
  await expect(which).toHaveText("2 of 2");
  await earlier(page).getByRole("button", { name: "Back to Now" }).click();
  await expect(steps(page)).toBeVisible();
  done();
});

test("a frame without earlier drawings says so", async ({ page }) => {
  const done = await open(page, "CanvasNearNoEarlier");
  await expect(earlier(page).getByRole("status")).toHaveText("Now");
  await expect(sheet(page).getByText(/^No earlier drawings on this computer/)).toBeVisible();
  for (const name of ["Earlier", "Later"])
    // oxlint-disable-next-line no-await-in-loop -- one button after the other
    await expect(earlier(page).getByRole("button", { name, exact: true })).toBeDisabled();
  await expect(earlier(page).getByRole("button", { name: "Bring Back" })).toHaveCount(0);
  await earlier(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(earlier(page)).toHaveCount(0);
  done();
});

test("a frame without room for words says under the pointer why it can't be shown", async ({ page }) => {
  await open(page, "CanvasNearCannotBeDrawn");
  await sheet(page).focus();
  const sign = sheet(page).locator("[data-tooltip^='This drawing can\\'t be shown']").first();
  const zoom = page.getByRole("button", { name: /^Zoom, \d+ %$/ });
  for (let at = await zoom.innerText(); !(await sign.isVisible()); at = await zoom.innerText()) {
    await page.keyboard.press("Meta+-");
    await expect(zoom).not.toHaveText(at);
  }
  await sign.hover();
  await expect(page.getByRole("tooltip")).toContainText("The drawing's file is missing.");
});
