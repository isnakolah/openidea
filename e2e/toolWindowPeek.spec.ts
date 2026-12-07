import { expect, test } from "./fixtures";

test("resting on a closed tool window's stripe button peeks it over the editor until the pointer leaves", async ({
  workbench: page,
}, info) => {
  const button = page.locator('[data-stripe-button="project"]');
  const window = page.locator('section[data-toolwindow="project"]');
  // Start with the Project tool window closed.
  if (await window.isVisible()) await button.click();
  await expect(window).toBeHidden();
  const editor = page.locator("[data-editor-area]");
  const width = async () => (await editor.boundingBox())?.width ?? 0;
  const before = await width();
  // Clicking left the pointer on the button: arrive at it afresh.
  const area0 = (await editor.boundingBox())!;
  await page.mouse.move(area0.x + area0.width / 2, area0.y + area0.height / 2);

  await button.hover();
  await expect(window).toBeVisible();
  await expect(page.locator('[data-slot="left"][data-peek]')).toBeVisible();
  // Peeking lies over the editor: it keeps its size.
  expect(await width()).toBe(before);
  await info.attach("peek", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });

  // Into the window: it stays.
  const box = (await window.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await page.waitForTimeout(700);
  await expect(window).toBeVisible();

  // Out of it: it closes, and the button still opens it for good on a click.
  const area = (await editor.boundingBox())!;
  await page.mouse.move(area.x + area.width - 40, area.y + area.height / 2, { steps: 4 });
  await expect(window).toBeHidden();
  await button.click();
  await expect(window).toBeVisible();
  await expect(page.locator("[data-peek]")).toHaveCount(0);
});
