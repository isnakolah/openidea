/** The notice in the status bar: where the path was, beside the Follow switch, and whole but for its words when the window is narrow. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const news = (page: Page) => page.locator("[data-status-news]:not([aria-hidden=true] *)");
const crumbs = (page: Page) => page.locator("footer > [data-status-item='factory.crumbs']");

async function open(page: Page, scene: string, width = 1440, height = 900) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${scene}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height });
  await page.goto(`/?factory=${scene}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

/** The parts of the notice in their order, and what of each is cut. */
const parts = (page: Page) =>
  news(page).evaluate((el) => {
    const cut = (part: Element) => part.scrollWidth > part.clientWidth + 1;
    const bar = el.closest("footer")!.getBoundingClientRect();
    const [words, ...rest] = [...el.children];
    const boxes = [...el.children].map((part) => part.getBoundingClientRect());
    return {
      wordsCut: [...words!.querySelectorAll("span, b")].some(cut),
      restCut: rest.filter(cut).map((part) => part.textContent),
      apart: boxes.every((box, i) => box.width > 0 && (i === 0 || box.left >= boxes[i - 1]!.right - 0.5)),
      inBar: el.getBoundingClientRect().right <= bar.right && boxes.at(-1)!.right <= el.getBoundingClientRect().right,
      height: el.getBoundingClientRect().height,
    };
  });

const SCENES: { scene: string; says: string; buttons: string[] }[] = [
  { scene: "Notice", says: "is set aside.", buttons: ["Undo"] },
  { scene: "NoticeWarn", says: "Memory is at its limit", buttons: ["Open Limits"] },
  { scene: "NoticeError", says: "Build failed", buttons: ["Open WaitingList.cs:31", "Fix with Claude"] },
  {
    scene: "NoticeNarrow",
    says: "Build failed",
    buttons: ["Open WaitingListController.cs:18", "Fix with Claude"],
  },
];

for (const { scene, says, buttons } of SCENES)
  for (const width of [1440, 1000, 900])
    test(`${scene} at ${width}: the place and the buttons are whole`, async ({ page }) => {
      const done = await open(page, scene, width);
      const notice = news(page);
      await expect(notice).toContainText(says);
      for (const name of [...buttons, "Dismiss"])
        await expect(notice.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
      await expect.poll(() => parts(page)).toMatchObject({ restCut: [], apart: true, inBar: true, height: 22 });
      // It stands where the path was, right after the Follow switch, which stays first.
      await expect(crumbs(page)).toBeHidden();
      const first = page.locator("footer > [data-status-item]").first();
      await expect(first).toHaveAttribute("data-status-item", "agents.follow");
      const follow = (await first.boundingBox())!;
      expect(follow.x).toBeLessThanOrEqual(10);
      const gap = (await notice.boundingBox())!.x - (follow.x + follow.width);
      expect(gap).toBeGreaterThanOrEqual(-0.5);
      expect(gap).toBeLessThan(12);
      if (scene === "NoticeNarrow" && width < 1440) expect((await parts(page)).wordsCut).toBe(true);
      if (scene === "Notice") expect((await parts(page)).wordsCut).toBe(false);
      done();
    });

test("the path comes back when the notice is closed, and nothing at the right moves", async ({ page }) => {
  const done = await open(page, "Main");
  await expect(crumbs(page)).toBeVisible();
  const right = page.locator("footer [data-status-item='factory.spend']");
  const before = (await right.boundingBox())!;
  await page.locator("[data-card='49']").filter({ visible: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set Aside" }).click();
  await expect(news(page)).toContainText("is set aside");
  await expect(crumbs(page)).toBeHidden();
  expect((await right.boundingBox())!.x).toBe(before.x);
  await news(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(news(page)).toHaveCount(0);
  await expect(crumbs(page)).toBeVisible();
  done();
});

test("in the narrowest window the words are cut, and Undo, the counter and Dismiss keep their place", async ({
  page,
}) => {
  const done = await open(page, "Main");
  for (const task of [49, 45]) {
    await page.locator(`[data-card='${task}']`).filter({ visible: true }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Set Aside" }).click();
    await expect(news(page)).toContainText("is set aside");
  }
  await expect(news(page).getByRole("button", { name: "1 of 2. Show the next" })).toBeVisible();
  // The pointer on it keeps it from leaving while it is measured.
  await news(page)
    .getByRole("button", { name: /^Open: / })
    .hover();
  await expect.poll(() => parts(page)).toMatchObject({ wordsCut: false, restCut: [], apart: true });
  // The narrowest the window gets (`minWidth` in tauri.conf.json).
  await page.setViewportSize({ width: 400, height: 600 });
  await expect.poll(() => parts(page)).toMatchObject({ restCut: [], apart: true, inBar: true });
  await expect(news(page).getByRole("button", { name: "Undo" })).toBeInViewport({ ratio: 1 });
  done();
});
