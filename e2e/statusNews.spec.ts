/** The news in the status bar keeps its parts apart when the window is narrow. */
import { expect, test } from "./fixtures";

test("in a narrow window the text is cut, and Undo, the counter and Hide keep their place", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?factory=Main");
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  const news = page.locator("[data-status-news]");
  for (const task of [49, 45]) {
    await page.locator(`[data-card='${task}']`).filter({ visible: true }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Set Aside" }).click();
    await expect(news).toContainText(`#${task} is set aside`);
  }
  const text = news.getByText("#45 is set aside");
  const cut = () => text.evaluate((el) => el.scrollWidth > el.clientWidth);
  const parts = [
    text,
    news.getByRole("button", { name: "Undo" }),
    news.getByRole("button", { name: "1 of 2. Show the next" }),
    news.getByRole("button", { name: "Hide until something new" }),
  ];
  const apart = async () => {
    const boxes = await Promise.all(parts.map(async (part) => (await part.boundingBox())!));
    return boxes.every((box, i) => box.width > 0 && (i === 0 || box.x >= boxes[i - 1]!.x + boxes[i - 1]!.width));
  };
  // The pointer on it keeps it from fading while it is measured.
  await text.hover();
  expect(await cut()).toBe(false);
  expect(await apart()).toBe(true);
  // The narrowest the window gets (`minWidth` in tauri.conf.json).
  await page.setViewportSize({ width: 400, height: 600 });
  await expect.poll(cut).toBe(true);
  expect(await apart()).toBe(true);
});
