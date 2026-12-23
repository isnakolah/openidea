/** Software Factory: the Changes view of a task, in the IDE's own diff viewer. */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string, width = 1440, height = 900) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Diff", exact: true });
const codeLine = (page: Page, text: string) => page.locator(".cm-line", { hasText: text }).last();
/** The team's note, and the comment of the pull request. */
const note = (page: Page) => page.locator('[data-thread="note:now"]');
const comment = (page: Page) => page.locator('[data-thread^="pr:8768"]');

test("the change reads side by side and unified, with the same threads under the lines they are about", async ({
  page,
}) => {
  const done = await open(page, "Changes");
  await expect(page.locator(".cm-merge-a")).toBeVisible();
  await expect(note(page)).toContainText("nothing here the task does not need");
  // The note is about the first of three added lines: it stands under the last, and they stay together.
  const under = async () => {
    const line = await codeLine(page, 'return Refuse("Shop is closed");').boundingBox();
    const card = await note(page).boundingBox();
    return card!.y - (line!.y + line!.height);
  };
  expect(await under()).toBeGreaterThanOrEqual(0);
  expect(await under()).toBeLessThan(16);
  const first = (await codeLine(page, "var now = clock.Now;").boundingBox())!;
  const second = (await codeLine(page, "if (now >= shop.ClosesAt)").boundingBox())!;
  expect(second.y - (first.y + first.height)).toBeLessThan(1);

  await toolbar(page).getByRole("button", { name: "Unified Viewer" }).click();
  await expect(page.locator(".cm-merge-a")).toHaveCount(0);
  await expect(note(page)).toBeVisible();
  expect(await under()).toBeGreaterThanOrEqual(0);
  expect(await under()).toBeLessThan(16);
  done();
});

test("the files, the comments and the pull request are in the toolbar", async ({ page }) => {
  const done = await open(page, "Changes");
  const bar = toolbar(page);
  await expect(bar.getByRole("button", { name: "Pull request 8768" })).toBeVisible();
  const comments = bar.getByRole("button", { name: "Show Comments" });
  await expect(comments).toContainText("2");
  await comments.click();
  await expect(note(page)).toHaveCount(0);
  await comments.click();
  await expect(note(page)).toBeVisible();

  await bar.getByRole("button", { name: "1/3 files" }).click();
  const files = page.getByRole("dialog", { name: "Changed files" });
  await expect(files.getByRole("treeitem", { name: /OrderServiceShould\.cs/ })).toContainText("+15");
  await files.getByRole("treeitem", { name: /OrderServiceShould\.cs/ }).dblclick();
  await expect(bar.getByRole("button", { name: /\d\/3 files/ })).toBeVisible();
  await expect(comment(page)).toContainText("Please add a case for a shop that closes after midnight.");
  done();
});

test("F7 and Shift+F7 go through the differences", async ({ page }) => {
  const done = await open(page, "Changes");
  await expect(toolbar(page)).toContainText("1 of 2 differences");
  await codeLine(page, "var now = clock.Now;").click();
  await page.keyboard.press("F7");
  await expect(toolbar(page)).toContainText("2 of 2 differences");
  await page.keyboard.press("Shift+F7");
  await expect(toolbar(page)).toContainText("1 of 2 differences");
  done();
});

test("the keyboard stays in the change when it goes on to another file", async ({ page }) => {
  const done = await open(page, "Changes");
  const bar = toolbar(page);
  const code = () => page.evaluate(() => document.activeElement?.className ?? "");
  await codeLine(page, "var now = clock.Now;").click();
  await page.keyboard.press("F7");
  await expect(bar).toContainText("2 of 2 differences");
  // The first press past the last difference says where the next one leads.
  await page.keyboard.press("F7");
  await page.keyboard.press("F7");
  await expect(bar.getByRole("button", { name: "2/3 files" })).toBeVisible();
  await expect(comment(page)).toBeVisible();
  await expect.poll(code).toContain("cm-content");
  await page.keyboard.press("Shift+F7");
  await page.keyboard.press("Shift+F7");
  await expect(bar.getByRole("button", { name: "1/3 files" })).toBeVisible();
  await expect(note(page)).toBeVisible();
  await expect.poll(code).toContain("cm-content");
  done();
});

test("the file is the same after a look at another view of the task", async ({ page }) => {
  const done = await open(page, "Changes");
  const bar = toolbar(page);
  await bar.getByRole("button", { name: "Compare Next File" }).click();
  await expect(bar.getByRole("button", { name: "2/3 files" })).toBeVisible();
  const views = page.getByRole("navigation", { name: "Views of the task" });
  await views.getByRole("button", { name: /^Checks/ }).click();
  await expect(bar).toHaveCount(0);
  await views.getByRole("button", { name: /^Changes/ }).click();
  await expect(bar.getByRole("button", { name: "2/3 files" })).toBeVisible();
  done();
});

test("a thread is resolved and taken back from the change, by keyboard", async ({ page }) => {
  const done = await open(page, "Changes");
  const count = toolbar(page).getByRole("button", { name: "Show Comments" });
  await note(page).getByRole("button", { name: "Resolve", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(note(page)).not.toContainText("nothing here the task does not need");
  await expect(count).toContainText("1");
  await expect(note(page).getByRole("button", { name: "Undo" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(note(page)).toContainText("nothing here the task does not need");
  await expect(count).toContainText("2");
  done();
});

for (const [width, height, panes] of [
  [1440, 900, 2],
  [900, 700, 2],
  [700, 600, 1],
] as const)
  test(`a thread and its reply box fit beside the code at ${width}x${height}`, async ({ page }) => {
    const done = await open(page, "Changes", width, height);
    await expect(note(page)).toBeVisible();
    await expect(page.locator(".cm-merge-a")).toHaveCount(panes - 1);
    const fits = async () => {
      const card = (await note(page).boundingBox())!;
      const pane = (await page.locator(".cm-editor", { has: note(page) }).boundingBox())!;
      expect(card.x).toBeGreaterThan(pane.x);
      expect(card.x + card.width).toBeLessThanOrEqual(pane.x + pane.width);
      const clipped = await note(page)
        .locator("header, textarea, button")
        .evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
      expect(clipped).toEqual([]);
    };
    await fits();
    await note(page).getByRole("button", { name: "Reply to the Reviewer" }).click();
    await expect(note(page).getByRole("textbox")).toBeFocused();
    await fits();
    done();
  });

test("Ask the Team About This Line puts the line in the task's message box", async ({ page }) => {
  const done = await open(page, "Changes");
  await codeLine(page, "return Accept(order, now);").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ask the Team About This Line" }).click();
  // The box is under the task's activity, on its overview.
  const box = page.getByRole("textbox", { name: "Write to the team about CRT-733, or @ someone", exact: true });
  await expect(box).toBeFocused();
  await expect(box).toHaveValue(/src\/Orders\/OrderService\.cs:63/);
  done();
});

test("unified, with coverage of the changed lines on request", async ({ page }) => {
  const done = await open(page, "ChangesUnified");
  const bar = toolbar(page);
  await expect(bar.getByRole("button", { name: "Unified Viewer" })).toHaveAttribute("aria-pressed", "true");
  await expect(codeLine(page, "X-Test-Clock: 22:00")).toBeVisible();
  await expect(bar.getByRole("button", { name: "Show Coverage" })).toHaveAttribute("aria-pressed", "true");
  // The flow has no coverage; the service has.
  await expect(page.locator(".cm-factoryCoverageBar")).toHaveCount(0);
  await bar.getByRole("button", { name: /\d\/3 files/ }).click();
  const files = page.getByRole("dialog", { name: "Changed files" });
  await files.getByRole("treeitem", { name: /OrderService\.cs/ }).dblclick();
  await expect(page.locator(".cm-factoryCoverageBar")).toHaveCount(4);
  done();
});

const rendered = (page: Page) => page.getByRole("document", { name: "Rendered Markdown diff" });
const top = (at: Locator) => at.evaluate((el) => Math.round(el.getBoundingClientRect().top));
/** Where it is once the scrolling is done. */
async function settled(at: Locator) {
  let last = Number.NaN;
  await expect
    .poll(async () => {
      const [before, now] = [last, await top(at)];
      last = now;
      return now === before;
    })
    .toBe(true);
  return last;
}

test("a rendered document folds what is unchanged, and opens it by click and by keyboard", async ({ page }) => {
  const done = await open(page, "ChangesReadme");
  const doc = rendered(page);
  const folds = doc.locator("details:not([open]) > summary");
  await expect(folds).toHaveText(["38 unchanged lines", "14 unchanged lines"]);
  await expect(doc.getByRole("heading", { name: "Getting started" })).toBeHidden();
  await expect(doc.getByText("An order is refused from closing time on")).toBeInViewport();

  await folds.first().focus();
  await page.keyboard.press("Enter");
  await expect(doc.getByRole("heading", { name: "Getting started" })).toBeVisible();
  await expect(doc).toBeFocused();
  await folds.first().click();
  await expect(folds).toHaveCount(0);

  const collapse = toolbar(page).getByRole("button", { name: "Collapse Unchanged Fragments" });
  await collapse.click();
  await collapse.click();
  await expect(folds).toHaveCount(2);
  // The document's own headings, not those of the task's page.
  const size = (at: Locator) => at.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
  expect(await size(doc.getByRole("heading", { name: "The states of an order" }))).toBeGreaterThan(
    await size(doc.getByText("The clock of the server decides")),
  );
  expect(await doc.evaluate((el) => getComputedStyle(el).overflowX)).toBe("hidden");
  done();
});

test("the next difference of a rendered document is counted, marked and scrolled to", async ({ page }) => {
  const done = await open(page, "ChangesReadme", 1440, 600);
  const doc = rendered(page);
  const row = doc.getByRole("row", { name: /Order for tomorrow/ });
  await expect(toolbar(page)).toContainText("1 of 2 differences");
  await expect(row).not.toBeInViewport();
  await toolbar(page).getByRole("button", { name: "Next Difference" }).click();
  await expect(toolbar(page)).toContainText("2 of 2 differences");
  await expect(row).toBeInViewport();
  await expect(row).toHaveAttribute("data-current");
  await page.keyboard.press("Shift+F7");
  await expect(toolbar(page)).toContainText("1 of 2 differences");
  await expect(doc.getByText("An order is refused from closing time on")).toBeInViewport();

  // The text has the same difference, and its own controls again.
  const preview = toolbar(page).getByRole("button", { name: "Show Rendered Markdown" });
  await expect(toolbar(page).getByRole("button", { name: /^Unified Viewer: turn off/ })).toBeDisabled();
  await expect(toolbar(page).getByRole("button", { name: "Show Coverage: this file has none" })).toBeVisible();
  await preview.click();
  await expect(toolbar(page)).toContainText("1 of 2 differences");
  await expect(toolbar(page).getByRole("button", { name: "Side-by-side Viewer" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  done();
});

test("a comment on an unchanged line shows in the document and in the text", async ({ page }) => {
  const done = await open(page, "ChangesReadme");
  const said = (within: Locator) => within.locator("[data-thread]", { hasText: "A refused order has no state" });
  await expect(said(rendered(page))).toBeVisible();
  await toolbar(page).getByRole("button", { name: "Show Rendered Markdown" }).click();
  await expect(rendered(page)).toHaveCount(0);
  await expect(said(page.locator(".cm-merge-b"))).toBeVisible();
  done();
});

test("the text keeps its place and its difference when it folds or changes its layout", async ({ page }) => {
  const done = await open(page, "ChangesReadme");
  const bar = toolbar(page);
  await bar.getByRole("button", { name: "Show Rendered Markdown" }).click();
  await bar.getByRole("button", { name: "Next Difference" }).click();
  await expect(bar).toContainText("2 of 2 differences");
  const line = codeLine(page, "Split the order");
  await expect(line).toBeInViewport();
  const before = await settled(line);
  const collapse = bar.getByRole("button", { name: "Collapse Unchanged Fragments" });
  await collapse.click();
  await expect(collapse).toHaveAttribute("aria-pressed", "false");
  await expect.poll(async () => Math.abs((await top(line)) - before)).toBeLessThan(4);
  await bar.getByRole("button", { name: "Unified Viewer" }).click();
  await expect(bar).toContainText("2 of 2 differences");
  await expect(line).toBeInViewport();
  done();
});

test("renamed and deleted files are named, and a picture is compared as one", async ({ page }) => {
  const done = await open(page, "ChangesOtherFiles");
  const view = page.getByRole("tabpanel").or(page.locator("main")).first();
  const next = page.getByRole("button", { name: "Compare Next File" });
  await expect(view).toContainText("docs/orders-at-night.md");
  await expect(view).toContainText("docs/late-orders.md");
  await next.click();
  await expect(view).toContainText("docs/phone-orders.md");
  await expect(view).toContainText("(deleted)");
  await next.click();
  await expect(toolbar(page)).toContainText("Contents are identical");
  await next.click();
  await expect(page.getByText("docs/pictures/counter.png")).toBeVisible();
  await expect(page.getByRole("button", { name: "4/4 files" })).toBeVisible();
  await expect(page.getByText("320 × 180")).toHaveCount(2);
  done();
});
