/** The head of a row in the activity of a task: one line at every width, with nothing over anything else. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string, width: number) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const task = (page: Page) => page.locator("[data-factory-task]");
const heads = (page: Page) => task(page).locator("[data-row] article > div > header");

/** What is wrong with the heads: parts over each other or outside, a second line, a cut name. */
const wrong = (page: Page) =>
  heads(page).evaluateAll((all) =>
    all.flatMap((head) => {
      const name = head.querySelector("strong")!;
      const outer = head.getBoundingClientRect();
      const boxes = [...head.children]
        .map((part) => ({
          text: part.textContent || part.getAttribute("aria-label"),
          box: part.getBoundingClientRect(),
        }))
        .filter(({ box }) => box.width > 0);
      const over = (a: DOMRect, b: DOMRect) =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      const at = name.textContent;
      return [
        ...(name.scrollWidth > name.clientWidth ? [`${at} is cut`] : []),
        ...(outer.height > 26 ? [`${at}: the head is ${outer.height} high`] : []),
        ...boxes
          .filter(({ box }) => box.right > outer.right + 0.5 || box.left < outer.left - 0.5)
          .map(({ text }) => `${at}: ${text} sticks out`),
        ...boxes.flatMap((a, i) =>
          boxes
            .slice(i + 1)
            .filter((b) => over(a.box, b.box))
            .map((b) => `${at}: ${a.text} over ${b.text}`),
        ),
      ];
    }),
  );

test.describe("the head of a row", () => {
  // A row on its way is in the page twice.
  test.use({ reducedMotion: "reduce" });

  for (const width of [1440, 760, 640])
    test(`is one line without overlaps at ${width} wide`, async ({ page }) => {
      const done = await open(page, "Comments", width);
      await expect(heads(page).filter({ hasText: "Reviewer" }).first()).toBeAttached();
      await expect(heads(page).filter({ hasText: "Noor Bakr" })).toBeAttached();
      expect(await wrong(page)).toEqual([]);
      // Both buttons have their room, seen or not.
      const comment = heads(page).filter({ hasText: "Noor Bakr" });
      for (const button of ["Reply or Ask About It", "More About This Comment"])
        // oxlint-disable-next-line no-await-in-loop -- one page
        expect((await comment.getByRole("button", { name: button }).boundingBox())!.width).toBeGreaterThanOrEqual(20);
      done();
    });

  for (const width of [1100, 900])
    test(`is one line without overlaps at ${width} wide with the details open`, async ({ page }) => {
      const done = await open(page, "Comments", width);
      const details = task(page).getByRole("complementary", { name: "Details", exact: true });
      const button = task(page).getByRole("button", { name: "Details", exact: true });
      if ((await button.getAttribute("aria-pressed")) !== "true") await button.press("Enter");
      await expect(details).toBeVisible();
      await expect(heads(page).filter({ hasText: "Noor Bakr" })).toBeAttached();
      expect(await wrong(page)).toEqual([]);
      done();
    });
});
