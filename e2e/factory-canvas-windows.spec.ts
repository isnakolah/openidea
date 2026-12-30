/** The small windows onto the design canvas: in a story, in its activity, in the chat and in the approve box. */
import type { Locator, Page } from "@playwright/test";
import { approval, boxOf, frame, inFactory, openScene as open, sheet } from "./designCanvas";
import { expect, test } from "./fixtures";

const TIP = "checkout-tip/checkout/usual";
const storyWindow = (page: Page) => page.locator('[data-design-canvas="story:54"]');
/** The window under a message; the same message may be on the page twice. */
const under = (page: Page, message: string) => page.locator(`[data-design-window="message:${message}"]`).first();
const line = (page: Page, design: string) => page.locator(`[data-design="${design}"]`).getByRole("button");

const viewOf = (window: Locator) =>
  window.evaluate((el) => el.querySelector<HTMLElement>("[data-drawing]")?.parentElement?.style.transform ?? "");
/** The page around it: how far it is scrolled, and how much further it goes. */
const around = (of: Locator) =>
  of.evaluate((el) => {
    let at = el.parentElement;
    while (at && !(at.scrollHeight > at.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(at).overflowY)))
      at = at.parentElement;
    return at ? { top: at.scrollTop, left: at.scrollHeight - at.clientHeight - at.scrollTop } : null;
  });

test("the wheel over a small window is the page's until it is pressed, and again after Escape", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 560 });
  const done = await open(page, "CanvasInStoryUsual");
  const window = storyWindow(page);
  await window.scrollIntoViewIfNeeded();
  await expect(window.locator("[data-frame]").first()).toBeVisible();
  const first = await viewOf(window);
  const box = await boxOf(window);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  const start = (await around(window))!;
  // Whichever way the page has room.
  const by = start.left > 40 ? 40 : -40;
  await page.mouse.wheel(0, by);
  await expect.poll(async () => (await around(window))!.top).not.toBe(start.top);
  expect(await viewOf(window)).toBe(first);

  const now = await boxOf(window);
  await page.mouse.click(now.x + now.width / 2, now.y + now.height / 2);
  const held = (await around(window))!.top;
  await page.mouse.wheel(0, 60);
  await expect.poll(() => viewOf(window)).not.toBe(first);
  expect((await around(window))!.top).toBe(held);

  await page.keyboard.press("Escape");
  const moved = await viewOf(window);
  await page.mouse.wheel(0, -by);
  await expect.poll(async () => (await around(window))!.top).not.toBe(held);
  expect(await viewOf(window)).toBe(moved);
  done();
});

test("a line of a story flies its window there, and a second press opens the canvas", async ({ page }) => {
  const done = await open(page, "CanvasInStoryUsual");
  await expect(storyWindow(page).locator("[data-frame]").first()).toBeVisible();
  await line(page, "checkout-tip").click();
  await expect(line(page, "checkout-tip")).toHaveAttribute("aria-pressed", "true");
  await expect(line(page, "pay-place")).toHaveAttribute("aria-pressed", "false");
  await expect(frame(storyWindow(page), TIP)).toBeInViewport();
  await line(page, "checkout-tip").click();
  await expect(frame(sheet(page), TIP)).toHaveAttribute("aria-pressed", "true");
  await expect(frame(sheet(page), TIP)).toBeInViewport();
  done();
});

test("a design that was built since shows the screen it became", async ({ page }) => {
  const done = await open(page, "CanvasInStoryBuiltSince");
  const window = under(page, "story-drew");
  await expect(window.getByRole("region", { name: "Design canvas, Booking" })).toBeVisible();
  await expect(window.getByText(/Tip at checkout, built since/).first()).toBeVisible();
  await expect(frame(window, "booking/checkout/usual")).toBeInViewport();
  done();
});

test("a design that was thrown away since says so, and its line leads nowhere", async ({ page }) => {
  const done = await open(page, "CanvasInStoryGone");
  await expect(under(page, "story-drew").getByText("This design is not in the book any more")).toBeVisible();
  await expect(line(page, "checkout-tip")).toHaveAttribute("aria-disabled", "true");
  await expect(line(page, "pay-place")).not.toHaveAttribute("aria-disabled", "true");
  done();
});

test("a window comes under a message of the Lead, and the chat stays at its end", async ({ page }) => {
  const done = await open(page, "StoryCard");
  const window = under(page, "lead-asks");
  await expect(window).toHaveCount(0);
  await inFactory(
    page,
    async (load) => {
      const scene = (await load("sample/current.ts")).currentScene();
      const said = (await load("sample/designCanvas.ts")).asksStaffView();
      scene.factory = { ...scene.factory, leadTalk: [...scene.factory.leadTalk, said] };
      await (await load("store.ts")).refreshFactory();
    },
    null,
  );
  await expect(window.getByRole("region", { name: "Design canvas, Staff view" })).toBeInViewport();
  await expect.poll(async () => (await around(window))?.left ?? 0).toBeLessThan(4);
  done();
});

test("the option the Lead recommends is chosen in the chat", async ({ page }) => {
  const done = await open(page, "CanvasInChatUsual");
  const window = under(page, "lead-asks");
  const choose = window.getByRole("button", { name: "Choose B", exact: true });
  await choose.press("Enter");
  await expect(choose).toHaveCount(0);
  // The step is gone, and the keyboard stays with what it was about.
  await expect(window.getByRole("region", { name: "Design canvas, Staff view" })).toBeFocused();
  await expect(window.locator('[data-drawing="staff-view/by-time/usual"]')).toHaveCSS("opacity", "0.5");
  done();
});

test("a design that is not approved stands back in the box", async ({ page }) => {
  const done = await open(page, "CanvasAtApprovalUsual");
  const window = approval(page).locator('[data-design-canvas="approval"]');
  const pay = window.locator('[data-drawing="pay-place/checkout-b/usual"]');
  await expect(pay).toHaveCSS("opacity", "1");
  await approval(page).getByRole("checkbox", { name: "Tip at checkout" }).press("Space");
  await expect(pay).toHaveCSS("opacity", "1");
  await approval(page).getByRole("checkbox", { name: "Where Pay goes" }).press("Space");
  await expect(pay).toHaveCSS("opacity", "0.25");
  done();
});
