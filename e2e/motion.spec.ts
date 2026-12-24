/** Motion of the Software Factory: what moves ends where it should, and nothing moves when it must not. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

test.use({ reducedMotion: "no-preference" });

interface Played {
  moves: boolean;
  duration: number;
  inLayer: boolean;
}
declare global {
  interface Window {
    played: Played[];
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.played = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const list = Array.isArray(frames) ? frames : [];
      window.played.push({
        moves: list.some((f) => !!f.transform && f.transform !== "none"),
        duration: Number(typeof options === "number" ? options : options?.duration),
        inLayer: !!this.closest("[data-mo-layer]"),
      });
      return animate.call(this, frames, options);
    };
  });
});

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const played = (page: Page) => page.evaluate(() => window.played);
const forget = (page: Page) => page.evaluate(() => void (window.played = []));
const card = (page: Page) => page.locator("[data-card]", { hasText: "Refuse orders after closing" });
const lane = (page: Page) => card(page).evaluate((el) => el.closest<HTMLElement>("[data-lane]")?.dataset.lane ?? "");
const addIt = (page: Page) => page.getByRole("button", { name: "Add It", exact: true }).first();

/** Waits until the card has stood in one lane for longer than a step of the story takes. */
async function settled(page: Page) {
  let last = "";
  let since = Date.now();
  await expect
    .poll(
      async () => {
        const at = await lane(page);
        if (at !== last) {
          last = at;
          since = Date.now();
        }
        return Date.now() - since > 2_000;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
}

test("a card that changes lists ends in its new one, and no copy stays behind", async ({ page }) => {
  const done = await open(page, "MotionBoard");
  await expect(card(page)).toBeVisible();
  const first = await lane(page);
  await forget(page);
  await addIt(page).click();
  await expect.poll(() => lane(page)).not.toBe(first);
  await expect.poll(async () => (await played(page)).some((p) => p.moves && p.inLayer)).toBe(true);
  await settled(page);

  await expect(page.locator("[data-mo-layer] > *")).toHaveCount(0);
  const at = await card(page).evaluate((el) => {
    const inner = el.getBoundingClientRect();
    const outer = el.closest("[data-lane]")!.getBoundingClientRect();
    const { opacity, transform } = getComputedStyle(el);
    return { inside: inner.left >= outer.left && inner.right <= outer.right, opacity, transform };
  });
  expect(at).toEqual({ inside: true, opacity: "1", transform: "none" });
  done();
});

test("under reduced motion no transform is ever set, and fades take at most 80 ms", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const done = await open(page, "MotionBoard");
  const first = await lane(page);
  await addIt(page).click();
  await expect.poll(() => lane(page)).not.toBe(first);
  await settled(page);
  const all = await played(page);
  expect(all.filter((p) => p.moves)).toEqual([]);
  expect(Math.max(0, ...all.map((p) => p.duration))).toBeLessThanOrEqual(80);
  await expect(page.locator("[data-mo-layer] > *")).toHaveCount(0);
  done();
});

test("an accepted suggestion leaves the list of suggestions, and typing moves nothing", async ({ page }) => {
  const done = await open(page, "MotionHealth");
  const add = page.getByRole("button", { name: "Add the Check", exact: true });
  await add.click();
  await expect(add).toHaveCount(0);
  await expect(page.locator("[data-mo-layer] > *")).toHaveCount(0);

  const box = page.getByPlaceholder("Tell the Lead a rule, or ask why something keeps happening");
  await box.click();
  await forget(page);
  await page.keyboard.type("Keep the summary short, and say first what the guest notices.");
  await expect(box).toHaveValue("Keep the summary short, and say first what the guest notices.");
  expect((await played(page)).filter((p) => p.moves)).toEqual([]);
  done();
});

test("200 named things are measured and compared well within a frame", async ({ page }) => {
  const done = await open(page, "MotionHealth");
  const best = await page.evaluate(async () => {
    const path = "/src/ui/motion/engine.ts";
    const { change, measure } = await import(path);
    const root = document.createElement("div");
    root.style.cssText = "position: fixed; inset: 0; overflow: auto";
    root.innerHTML = Array.from({ length: 200 }, (_, i) => `<p data-mo="perf:${i}">Row ${i}</p>`).join("");
    document.body.append(root);
    let least = Infinity;
    for (let turn = 0; turn < 10; turn++) {
      const start = performance.now();
      const before = measure(root);
      const measured = performance.now() - start;
      root.append(root.firstElementChild!);
      // The layout belongs to the change, not to the motion.
      root.getBoundingClientRect();
      const again = performance.now();
      change(before);
      least = Math.min(least, measured + performance.now() - again);
    }
    root.remove();
    return least;
  });
  expect(best).toBeLessThan(16);
  done();
});
