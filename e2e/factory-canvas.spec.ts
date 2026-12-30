/** The design canvas of the Design tool: one path down, names that stay, and the whole way with the keyboard. */
import type { Page } from "@playwright/test";
import {
  addDesign,
  approval,
  approveInBox,
  band,
  boxOf,
  field,
  frame,
  inFactory,
  list,
  nameOf,
  openScene as open,
  row,
  sheet,
} from "./designCanvas";
import { expect, test } from "./fixtures";

/** The strip with the band's name, over everything else on the canvas. */
const STRIP = 32;

/** Every frame of the book in the order it stands on the sheet. */
const placed = (page: Page): Promise<string[]> =>
  inFactory(
    page,
    async (load) => {
      const { placementNow } = await load("design/canvasApi.ts");
      return placementNow().frames.map((f) => f.key);
    },
    null,
  );

/** What is in view now, and where the canvas is. */
const seen = (page: Page) =>
  page.evaluate((strip) => {
    const root = document.querySelector<HTMLElement>("[data-design-canvas=design]")!;
    const view = root.getBoundingClientRect();
    const frames = [...root.querySelectorAll<HTMLElement>("[data-frame]")]
      .map((el) => ({ key: el.dataset.frame!, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.bottom > view.top + strip + 1 && box.top < view.bottom);
    const first = frames.toSorted(
      (a, b) =>
        Math.max(a.box.top, view.top + strip) - Math.max(b.box.top, view.top + strip) || a.box.left - b.box.left,
    )[0];
    return {
      keys: frames.map((f) => f.key),
      outside: frames.filter(({ box }) => box.left < view.left - 1 || box.right > view.right + 1).map((f) => f.key),
      whole: frames.filter(({ box }) => box.bottom <= view.bottom).map((f) => f.key),
      first: first?.key ?? null,
      at: root.querySelector<HTMLElement>("[data-drawing]")?.parentElement?.style.transform ?? "",
    };
  }, STRIP);

const overSheet = async (page: Page) => {
  const box = await boxOf(sheet(page));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
};

const designOf = (page: Page, key: string): Promise<string> =>
  inFactory(
    page,
    async (load, at) => (await load("design/canvasApi.ts")).placementNow().frameByKey.get(at)!.design,
    key,
  );

test("the wheel alone brings every state into view once, and nothing stands to a side", async ({ page }) => {
  const done = await open(page, "CanvasWholeUsual");
  const all = await placed(page);
  await overSheet(page);
  const met = new Set<string>();
  const gone = new Set<string>();
  for (let step = 0; step < 200; step++) {
    // oxlint-disable-next-line no-await-in-loop -- one turn of the wheel after the other
    const now = await seen(page);
    expect(now.outside, "frames past the edge of the sheet").toEqual([]);
    expect(
      now.keys.filter((key) => gone.has(key)),
      "frames that came back",
    ).toEqual([]);
    for (const key of met) if (!now.keys.includes(key)) gone.add(key);
    for (const key of now.keys) met.add(key);
    if (now.whole.includes(all.at(-1)!)) break;
    // oxlint-disable-next-line no-await-in-loop -- as above
    await page.mouse.wheel(0, 300);
    // oxlint-disable-next-line no-await-in-loop -- as above
    await expect.poll(async () => (await seen(page)).at).not.toBe(now.at);
  }
  expect(
    all.filter((key) => !met.has(key)),
    "frames that never came",
  ).toEqual([]);
  done();
});

test("the design at the top left has its name on the screen at every zoom from 5 %", async ({ page }) => {
  const done = await open(page, "CanvasWholeUsual");
  const zoom = page.getByRole("button", { name: /^Zoom, \d+ %$/ });
  const isNamed = async () => {
    const { first } = await seen(page);
    expect(first).not.toBeNull();
    const names = nameOf(sheet(page), await designOf(page, first!));
    // Over its lines it may have left; then it stands at the edge.
    const area = await boxOf(sheet(page));
    await expect
      .poll(
        () =>
          names.evaluateAll(
            (all, { y, height }) =>
              all.some((el) => {
                const r = el.getBoundingClientRect();
                return r.top >= y && r.bottom <= y + height;
              }),
            area,
          ),
        { message: `the name over ${first}` },
      )
      .toBe(true);
  };
  for (const keys of [["Home"], ["Home", "PageDown"], ["Home", "PageDown", "PageDown", "PageDown"], ["End"]]) {
    /* oxlint-disable no-await-in-loop -- one place after the other, each from the width down to 5 % */
    await sheet(page).focus();
    await page.keyboard.press("Shift+1");
    for (const key of keys) await page.keyboard.press(key);
    for (let i = 0; i < 12; i++) {
      await isNamed();
      const before = await zoom.innerText();
      if (before === "5 %") break;
      await page.keyboard.press("Meta+-");
      await expect(zoom).not.toHaveText(before);
    }
    await expect(zoom).toHaveText("5 %");
    /* oxlint-enable no-await-in-loop */
  }
  done();
});

test("a design that is added above what is in view moves nothing", async ({ page }) => {
  const done = await open(page, "CanvasWholeUsual");
  await row(page, /^Staff view/).click();
  const looked = frame(sheet(page), "staff-view/by-time/usual");
  await expect(looked).toHaveAttribute("aria-pressed", "true");
  await expect(looked).toBeInViewport();
  const before = await boxOf(looked);
  await addDesign(page, { id: "welcome", title: "Welcome back", group: "guests" });
  await expect(row(page, /^Welcome back/)).toHaveCount(1);
  const after = await boxOf(looked);
  expect(Math.abs(after.x - before.x)).toBeLessThan(1.5);
  expect(Math.abs(after.y - before.y)).toBeLessThan(1.5);
  done();
});

test("a built screen has what it becomes directly below it, also from another feature", async ({ page }) => {
  const done = await open(page, "CanvasWholeUsual");
  for (const { title, built, next } of [
    { title: /^Where Pay goes/, built: "booking/checkout/usual@pay-place", next: "pay-place/checkout-b/usual" },
    { title: /^Tip at checkout/, built: "booking/checkout/usual@checkout-tip", next: "checkout-tip/checkout/usual" },
    { title: /^Closed on a holiday/, built: "site/hours/usual@holiday-hours", next: "holiday-hours/hours/usual" },
  ]) {
    /* oxlint-disable no-await-in-loop -- one design after the other */
    await row(page, title).click();
    await expect(frame(sheet(page), next)).toHaveAttribute("aria-pressed", "true");
    const [over, under] = [await boxOf(frame(sheet(page), built)), await boxOf(frame(sheet(page), next))];
    expect(Math.abs(over.x - under.x), built).toBeLessThan(1.5);
    expect(under.y, built).toBeGreaterThan(over.y + over.height);
    // Nothing else of the design stands between the two.
    const between = (await seen(page)).keys.filter((key) => key !== built && key !== next);
    for (const key of between) {
      const other = await boxOf(frame(sheet(page), key));
      const inColumn = other.x < under.x + under.width && other.x + other.width > under.x;
      expect(inColumn && other.y >= over.y + over.height && other.y + other.height <= under.y, key).toBe(false);
    }
    /* oxlint-enable no-await-in-loop */
  }
  // From where it is built it is one press away.
  await row(page, /^For guests, 3 designs, Built/).click();
  await sheet(page).getByRole("button", { name: "Closed on a holiday is coming. Go there" }).click();
  await expect(frame(sheet(page), "holiday-hours/hours/usual")).toBeFocused();
  await expect(frame(sheet(page), "holiday-hours/hours/usual")).toBeInViewport();
  done();
});

test("find, fly, choose, approve, open and back need no pointer", async ({ page }) => {
  const done = await open(page, "CanvasWholeUsual");
  await list(page).focus();
  await page.keyboard.type("holiday");
  await expect(field(page)).toHaveValue("holiday");
  await page.keyboard.press("Enter");
  const usual = frame(sheet(page), "holiday-hours/hours/usual");
  const closed = frame(sheet(page), "holiday-hours/hours/closed");
  await expect(usual).toHaveAttribute("aria-pressed", "true");
  await expect(usual).toBeInViewport();
  const isOnFrame = () => page.evaluate(() => document.activeElement?.hasAttribute("data-frame") ?? false);
  // oxlint-disable-next-line no-await-in-loop -- from the field over the list to the canvas
  for (let i = 0; i < 12 && !(await isOnFrame()); i++) await page.keyboard.press("Tab");
  await expect(usual).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(closed).toBeFocused();
  await expect(closed).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("Meta+Enter");
  await expect(approval(page).getByRole("heading", { name: "Closed on a holiday" })).toBeVisible();
  await expect(approveInBox(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(approval(page)).toHaveCount(0);
  await expect(row(page, /^Closed on a holiday, Approved: /)).toBeVisible();
  await expect(closed).toBeFocused();

  const before = await boxOf(closed);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await boxOf(closed)).width).toBeGreaterThan(before.width * 1.2);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await boxOf(closed)).width).toBeCloseTo(before.width, 0);
  const after = await boxOf(closed);
  expect(Math.abs(after.x - before.x)).toBeLessThan(1.5);
  expect(Math.abs(after.y - before.y)).toBeLessThan(1.5);
  await expect(closed).toBeFocused();
  done();
});

test("an agent that draws moves the canvas only while Follow is on, until the person moves it", async ({ page }) => {
  const done = await open(page, "CanvasWholeUsual");
  const byTable = frame(sheet(page), "staff-view/by-table/usual");
  const cursor = sheet(page).getByText("Designer", { exact: true });
  await expect(sheet(page).locator("[data-frame]").first()).toBeVisible();
  const start = (await seen(page)).at;
  await addDesign(page, {
    id: "first",
    title: "First of them",
    group: "staff",
    designerOn: "staff-view/by-table/usual",
  });
  await expect(row(page, /^First of them/)).toHaveCount(1);
  expect((await seen(page)).at).toBe(start);
  await expect(cursor).toHaveCount(0);

  await inFactory(page, async (load) => (await load("follow/store.ts")).follow({ type: "everyone" }), null);
  await expect(byTable).toBeInViewport();
  await expect(cursor).toBeVisible();

  await overSheet(page);
  await page.mouse.wheel(0, 120);
  // What makes it go along is off from the first turn of the wheel on.
  const goesAlong = () => inFactory(page, async (load) => (await load("design/canvasStore.ts")).goesAlong(), null);
  await expect.poll(goesAlong).toBe(false);
  const own = (await boxOf(byTable)).y;
  await addDesign(page, { id: "second", title: "Second of them", group: "messages", designerOn: "late/message/usual" });
  await expect(row(page, /^Second of them/)).toHaveCount(1);
  await expect(byTable).toBeInViewport();
  expect(Math.abs((await boxOf(byTable)).y - own)).toBeLessThan(1.5);
  expect(await goesAlong()).toBe(false);
  done();
});

test("the canvas starts at the top, and a link of an old message still leads to its place", async ({ page }) => {
  const done = await open(page, "CanvasWholeUsual");
  await expect(band(sheet(page), "coming:guests").getByRole("button", { name: "Open For guests" })).toBeInViewport();
  for (const { arg, to } of [
    { arg: { page: "staff-view", step: "options" }, to: "staff-view/by-time/usual" },
    { arg: { page: "pay-place", step: "chosen" }, to: "pay-place/checkout-b/usual" },
    // Built since: what it became.
    { arg: { page: "booking-start", step: "built" }, to: "booking/form/usual" },
  ]) {
    /* oxlint-disable no-await-in-loop -- one link after the other */
    await page.evaluate(async (given) => {
      const load = (path: string) => import(/* @vite-ignore */ `/src/${path}`);
      await (await load("platform/actions.ts")).executeAction("factory.design.decide", given);
    }, arg);
    await expect(frame(sheet(page), to)).toHaveAttribute("aria-pressed", "true");
    await expect(frame(sheet(page), to)).toBeInViewport();
    /* oxlint-enable no-await-in-loop */
  }
  done();
});

test("a number in the Book is what a press shows, and a kind with nothing has none", async ({ page }) => {
  const done = await open(page, "CanvasWholeUsual");
  const sections = page.getByRole("navigation", { name: "Sections of the design book" });
  const view = (name: string) => page.getByRole("radio", { name, exact: true });
  await view("Book").click();
  await expect(sections.getByRole("button", { name: "Screens, 20", exact: true })).toBeVisible();
  await sections.getByRole("button", { name: "Components, 7", exact: true }).click();
  await expect(band(sheet(page), "components")).toBeInViewport();
  await expect(row(page, /^Components, 7$/)).toHaveCount(1);
  await view("Book").click();
  await inFactory(
    page,
    async (load) => {
      const scene = (await load("sample/current.ts")).currentScene();
      const entries = scene.design.entries.filter((e) => e.kind !== "asset");
      scene.design = { ...scene.design, entries };
      await (await load("design/state.ts")).loadBook();
    },
    null,
  );
  await expect(sections.getByRole("button", { name: "Assets", exact: true })).toHaveAttribute("aria-disabled", "true");
  done();
});

test("the marked row of the list goes along with the canvas", async ({ page }) => {
  const done = await open(page, "CanvasWholeUsual");
  const marked = list(page).locator("[aria-current=location]");
  await expect(marked).toHaveText("For guests");
  await row(page, /^For staff/)
    .first()
    .click();
  await expect(marked).toHaveText("For staff");
  await overSheet(page);
  await page.mouse.wheel(0, 150);
  await expect(marked).toHaveText("Staff view");
  done();
});

test("a filter lets the other designs stand back, and moves nothing", async ({ page }) => {
  const done = await open(page, "CanvasWholeUsual");
  const drawing = sheet(page).locator('[data-drawing="email/narrow/usual"]');
  await expect(drawing).toHaveCSS("opacity", "1");
  const before = (await seen(page)).at;
  const waits = page.getByRole("toolbar", { name: "Show only" }).getByRole("button", { name: /^Waits for you/ });
  await waits.press("Enter");
  await expect(drawing).toHaveCSS("opacity", "0.25");
  expect((await seen(page)).at).toBe(before);
  await waits.press("Enter");
  await expect(drawing).toHaveCSS("opacity", "1");
  done();
});

test("Design in the bar over the board leads to the canvas, and back to where it was left", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const done = await open(page, "CanvasWholeUsual");
  const views = page.getByRole("navigation", { name: "Views" }).filter({ visible: true });
  const current = views.locator("[aria-current=page]");
  const tab = (view: string) => views.locator(`[data-work-view=${view}]`);
  await expect(sheet(page)).toBeVisible();
  await tab("board").click();
  await expect(current).toHaveText("Board");
  await expect(sheet(page)).toBeHidden();
  await tab("design").press("Enter");
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page)).toBeFocused();
  await expect(current).toHaveText("Design");
  await expect(views.getByRole("button", { name: /^Design/ })).toHaveCount(1);
  await expect.poll(async () => (await seen(page)).keys.length).toBeGreaterThan(0);
  const start = (await seen(page)).at;
  await overSheet(page);
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await seen(page)).at).not.toBe(start);
  const left = (await seen(page)).at;
  await tab("board").click();
  await expect(sheet(page)).toBeHidden();
  await expect(current).toHaveText("Board");
  await tab("design").click();
  await expect(sheet(page)).toBeVisible();
  await expect.poll(async () => (await seen(page)).at).toBe(left);
  done();
});

interface PaintWatch {
  faults: string[];
  zooms: number[];
  painted: number;
  looks: number;
  stop(): void;
}

test("zooming out and in leaves no frame's place white, empty or loaded anew", async ({ page }) => {
  test.slow();
  const done = await open(page, "CanvasLarge");
  await page.evaluate(async () => {
    document.documentElement.dataset.theme = "dark";
    const load = (path: string) => import(/* @vite-ignore */ `/src/${path}`);
    await (await load("platform/actions.ts")).executeAction("factory.design.open");
  });
  const painted = sheet(page).locator("iframe[data-painted]");
  await expect(painted.first()).toBeAttached();
  await overSheet(page);
  await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>("[data-design-canvas=design]")!;
    const world = root.querySelector<HTMLElement>("[data-drawing]")!.parentElement!;
    const isLight = (el: Element) => {
      const parts =
        getComputedStyle(el)
          .backgroundColor.match(/[\d.]+/g)
          ?.map(Number) ?? [];
      return (parts[3] ?? 1) > 0 && Math.min(parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0) > 180;
    };
    const watch: PaintWatch = { faults: [], zooms: [], painted: 0, looks: 0, stop: () => (running = false) };
    let running = true;
    // The same element added again was moved, and a document that is moved loads again.
    const known = new WeakSet<Node>(world.children);
    const moves = new MutationObserver((all) => {
      for (const node of all.flatMap((one) => [...one.addedNodes])) {
        if (known.has(node)) watch.faults.push(`moved: ${(node as HTMLElement).dataset.drawing}`);
        known.add(node);
      }
    });
    moves.observe(world, { childList: true });
    const look = () => {
      if (!running) return moves.disconnect();
      const view = root.getBoundingClientRect();
      watch.looks++;
      watch.zooms.push(new DOMMatrix(world.style.transform).a);
      for (const el of world.querySelectorAll<HTMLElement>("[data-drawing]")) {
        const box = el.getBoundingClientRect();
        if (box.bottom < view.top || box.top > view.bottom || box.right < view.left || box.left > view.right) continue;
        const key = el.dataset.drawing!;
        const below = el.querySelector("[data-sheet], img");
        const place = below ?? el.firstElementChild;
        if (!place) watch.faults.push(`empty: ${key}`);
        else if (isLight(place)) watch.faults.push(`light: ${key}`);
        for (const page of el.querySelectorAll("iframe")) {
          const isPainted = page.hasAttribute("data-painted");
          if (isPainted) watch.painted++;
          else if (getComputedStyle(page).opacity !== "0") watch.faults.push(`not painted, but seen: ${key}`);
          if (!below) watch.faults.push(`nothing below: ${key}`);
        }
      }
      requestAnimationFrame(look);
    };
    (window as never as { paintWatch: PaintWatch }).paintWatch = watch;
    look();
  });
  await page.keyboard.down("Control");
  /* oxlint-disable no-await-in-loop -- one turn of the wheel after the other */
  for (let round = 0; round < 2; round++) {
    for (const turn of [20, -20])
      for (let i = 0; i < 14; i++) {
        await page.mouse.wheel(0, turn);
        await page.waitForTimeout(16);
      }
    // At rest the drawings of the new view come, and the next round begins with them.
    await expect(painted.first()).toBeAttached();
    await page.waitForTimeout(300);
  }
  // At rest far out nothing is live, so what is zoomed into comes anew.
  for (let i = 0; i < 14; i++) await page.mouse.wheel(0, 20);
  await expect(sheet(page).locator("[data-drawing] iframe")).toHaveCount(0);
  for (let i = 0; i < 14; i++) await page.mouse.wheel(0, -20);
  await expect(painted.first()).toBeAttached();
  /* oxlint-enable no-await-in-loop */
  await page.keyboard.up("Control");
  const seenThen = await page.evaluate(() => {
    const { paintWatch } = window as never as { paintWatch: PaintWatch };
    paintWatch.stop();
    return { ...paintWatch, faults: [...new Set(paintWatch.faults)], stop: undefined };
  });
  expect(seenThen.faults).toEqual([]);
  // It was near enough for live drawings, and too far for them.
  expect(Math.min(...seenThen.zooms)).toBeLessThan(0.12);
  expect(Math.max(...seenThen.zooms)).toBeGreaterThan(0.12);
  expect(seenThen.painted).toBeGreaterThan(0);
  done();
});
