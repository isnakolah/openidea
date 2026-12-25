/**
 * The limits: the ring in the status bar with its popup, and the page with its table, where a limit is changed in
 * place and what waits at one is told.
 */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const THEMES = ["dark", "light"] as const;
const WIDTHS = [1440, 1100, 900] as const;

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const ring = (page: Page) => page.getByRole("button", { name: /^Limits: / });
const popup = (page: Page) => page.getByRole("dialog", { name: "Limits", exact: true });

async function openPage(page: Page, screen: string, width = 1440, theme?: (typeof THEMES)[number]) {
  // Without motion no copy of a thing on its way is in the page.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width, height: 900 });
  const done = await open(page, screen);
  if (theme) await page.evaluate((to) => (document.documentElement.dataset.theme = to), theme);
  await expect(page.getByRole("heading", { level: 1, name: "Limits and use" })).toBeVisible();
  return done;
}

const table = (page: Page) => page.getByRole("table", { name: "What is in use" });
const row = (page: Page, id: string) => table(page).locator(`[data-limit="${id}"]`);
const edit = (page: Page) => page.getByRole("button", { name: "Edit", exact: true });
const save = (page: Page) => page.getByRole("button", { name: "Save", exact: true });
const field = (page: Page, name: string) => table(page).getByRole("textbox", { name });

/** Names and numbers of the table that do not fit their cell; only what waits may end in an ellipsis. */
const cut = (page: Page) =>
  table(page).evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>("[role=row]:not(:first-child) > [role=cell]")]
      .map((cell, i) => (i % 8 === 0 ? (cell.firstElementChild as HTMLElement) : cell))
      .filter((cell) => cell.clientWidth > 0 && !cell.querySelector("input"))
      .filter((cell) => cell.scrollWidth > cell.clientWidth + 1)
      .map((cell) => cell.textContent),
  );

/** Points at every text in `area` that ends in an ellipsis: its tooltip has it whole. Gives those texts. */
async function readCut(page: Page, area: Locator) {
  const texts = await area.evaluate((root) => {
    const isCut = (el: Element) =>
      getComputedStyle(el).textOverflow === "ellipsis" && el.clientWidth > 0 && el.scrollWidth > el.clientWidth;
    return [...root.querySelectorAll("*")]
      .filter((el) => isCut(el) && el.textContent!.trim() && ![...el.querySelectorAll("*")].some(isCut))
      .map((el, i) => {
        el.setAttribute("data-cut", String(i));
        return el.textContent!.trim();
      });
  });
  for (const [i, text] of texts.entries()) {
    const el = area.locator(`[data-cut="${i}"]`);
    await el.scrollIntoViewIfNeeded();
    const { width, height } = (await el.boundingBox())!;
    // At its end, past a link at its start that has a tooltip of its own.
    await el.hover({ position: { x: width - 3, y: height / 2 } });
    await expect(page.getByRole("tooltip")).toContainText(text);
    await page.mouse.move(0, 0);
    await expect(page.getByRole("tooltip")).toHaveCount(0);
  }
  return texts;
}

/** How far anything around the table can be scrolled sideways. */
const sideways = (page: Page) =>
  table(page).evaluate((el) => {
    let most = 0;
    for (let at: Element | null = el; at; at = at.parentElement)
      if (/auto|scroll/.test(getComputedStyle(at).overflowX)) most = Math.max(most, at.scrollWidth - at.clientWidth);
    return most;
  });

test("the ring opens the popup, Escape closes it and the focus is on the ring again", async ({ page }) => {
  const done = await open(page, "Limits");
  await page.keyboard.press("Escape");
  await expect(popup(page)).toHaveCount(0);
  await expect(ring(page)).toHaveAccessibleName("Limits: memory is the fullest, at 73%");

  await ring(page).click();
  await expect(popup(page)).toBeVisible();
  await expect(ring(page)).toHaveAttribute("aria-expanded", "true");
  await expect(popup(page)).toBeInViewport({ ratio: 0.99 });
  await expect(popup(page).getByRole("row", { name: /OpenIDEA/ })).toContainText("0.7 GB");
  await page.keyboard.press("Escape");
  await expect(popup(page)).toHaveCount(0);
  await expect(ring(page)).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(popup(page)).toBeVisible();
  // The ring closes what it opened.
  await ring(page).click();
  await expect(popup(page)).toHaveCount(0);
  done();
});

test("a limit is changed in its place with the keyboard", async ({ page }) => {
  const done = await open(page, "Limits");
  const memory = popup(page).getByRole("button", { name: /^Memory: / });
  await memory.focus();
  await page.keyboard.press("Enter");
  const field = popup(page).getByRole("textbox", { name: "Limit: Memory" });
  await expect(field).toBeFocused();

  await field.fill("lots");
  await page.keyboard.press("Enter");
  await expect(popup(page).getByRole("alert")).toContainText("Type a number");
  // Escape leaves the field, not the popup.
  await page.keyboard.press("Escape");
  await expect(memory).toBeFocused();
  await expect(memory).toHaveText("2.9 of 4 GB");

  await page.keyboard.press("Enter");
  await field.fill("8");
  await page.keyboard.press("Enter");
  await expect(memory).toHaveText("2.9 of 8 GB");
  await expect(memory).toBeFocused();
  await expect(ring(page)).toHaveAccessibleName(/the plan is the fullest, at 61%/);
  done();
});

test("a click elsewhere saves the field and closes the popup", async ({ page }) => {
  const done = await open(page, "Limits");
  await popup(page)
    .getByRole("button", { name: /^Memory: / })
    .click();
  await popup(page).getByRole("textbox", { name: "Limit: Memory" }).fill("8");
  await page.mouse.click(300, 400);
  await expect(popup(page)).toHaveCount(0);
  await expect(ring(page)).toHaveAccessibleName(/the plan is the fullest/);
  done();
});

test("at a limit the popup says what waits, and more memory lets it go on", async ({ page }) => {
  const done = await open(page, "LimitsFull");
  await expect(ring(page)).toHaveAccessibleName("Limits: memory is at its limit, 2 starts wait");
  // Amber: work waits, nothing is broken.
  const tones = await ring(page).evaluate((el) => {
    const of = (name: string, from: Element) => getComputedStyle(from).getPropertyValue(name).trim();
    return { ring: of("--tone", el), warning: of("--warning", document.documentElement) };
  });
  expect(tones.ring).toBe(tones.warning);
  const waiting = popup(page).getByRole("status").filter({ hasText: "Memory is at its limit." });
  await expect(waiting).toContainText("2 starts wait and go on by themselves");
  await expect(waiting).toContainText("#53 Staff view of the day and the tests of CRT-741");

  await popup(page)
    .getByRole("button", { name: /^Memory: / })
    .click();
  await popup(page).getByRole("textbox", { name: "Limit: Memory" }).fill("6");
  await page.keyboard.press("Enter");
  await expect(waiting).toHaveCount(0);
  done();
});

test("a limit is no more than the machine has, and the field says so", async ({ page }) => {
  const done = await open(page, "Limits");
  const processor = popup(page).getByRole("button", { name: /^Processor: / });
  await processor.click();
  const field = popup(page).getByRole("textbox", { name: "Limit: Processor" });
  await field.fill("99999999999");
  await page.keyboard.press("Enter");
  await expect(popup(page).getByRole("alert")).toHaveText("atlas has 16 cores. Type 16 or less");
  await expect(field).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(processor).toHaveText("1.8 of 4 cores");
  done();
});

test("Escape in the cleanup leaves the popup, with the focus on what opened it", async ({ page }) => {
  // Too small for both beside each other.
  await page.setViewportSize({ width: 900, height: 600 });
  const done = await open(page, "Limits");
  const cleanUp = popup(page).getByRole("button", { name: "Clean Up…" });
  const question = page.getByRole("dialog", { name: "Clean up finished work?" });
  for (const openIt of [() => cleanUp.press("Enter"), () => cleanUp.click()]) {
    await openIt();
    await expect(question.getByText("Build caches")).toBeVisible();
    await question.getByRole("button", { name: "Clean Up 2.3 GB Now" }).click({ trial: true });
    await page.keyboard.press("Escape");
    await expect(question).toHaveCount(0);
    await expect(popup(page)).toBeVisible();
    await expect(cleanUp).toBeFocused();
  }
  done();
});

test("a limit for the spend is set in its sentence", async ({ page }) => {
  const done = await open(page, "Limits");
  const spend = popup(page).getByRole("button", { name: /^Spend: / });
  await expect(spend).toHaveText("no limit is set");
  await spend.click();
  await popup(page).getByRole("textbox", { name: "Limit: Spend" }).fill("110");
  await page.keyboard.press("Enter");
  await expect(spend).toHaveText("$107.90 of $110 in all");
  await expect(spend).toBeFocused();
  await expect(ring(page)).toHaveAccessibleName("Limits: the spend is the fullest, at 98%");
  done();
});

test("a task opened from the popup takes its place", async ({ page }) => {
  const done = await open(page, "LimitsFull");
  await popup(page).getByRole("button", { name: "CRT-741" }).click();
  await expect(popup(page)).toHaveCount(0);
  done();
});

test("a row without room for its words shows them in a tooltip", async ({ page }) => {
  const done = await open(page, "Limits");
  await popup(page).getByText("editor, servers").hover();
  await expect(page.getByRole("tooltip")).toContainText("editor, servers");
  done();
});

test("the ring is amber when every Builder that may work does", async ({ page }) => {
  const done = await open(page, "Limits");
  await popup(page).getByRole("button", { name: "Change…" }).click();
  await expect(popup(page)).toHaveCount(0);
  await expect(field(page, "Limit of the processor, in cores")).toBeFocused();
  await table(page)
    .getByRole("button", { name: /^Builders at once: / })
    .click();
  await page.getByRole("option", { name: "1", exact: true }).click();
  await save(page).click();
  await expect(ring(page)).toHaveAccessibleName("Limits: 1 of 1 Builders are at work");
  await expect(ring(page)).toHaveAttribute("data-tone", "full");
  await ring(page).click();
  await expect(popup(page).getByRole("button", { name: /^Builders: 1 of 1/ })).toBeVisible();
  done();
});

test("By Day and Task opens on the days and the tasks", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 640 });
  const done = await open(page, "Limits");
  await popup(page).getByRole("button", { name: "By Day and Task" }).click();
  await expect(popup(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "By day" })).toBeInViewport();
  await expect(page.getByRole("group", { name: "By Day and Task" })).toBeFocused();
  await expect(page.getByRole("table", { name: "Use by day" }).getByRole("row").nth(1)).toContainText("Today");
  done();
});

test("the popup fits a small window", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  const done = await open(page, "LimitsFull");
  await expect(popup(page)).toBeInViewport({ ratio: 0.99 });
  await popup(page).getByRole("button", { name: "By Day and Task" }).scrollIntoViewIfNeeded();
  await expect(popup(page).getByRole("button", { name: "By Day and Task" })).toBeInViewport();
  done();
});

for (const screen of ["FactoryLimits", "FactoryLimitsEdit", "FactoryFull"])
  for (const theme of THEMES)
    for (const width of WIDTHS)
      test(`${screen} shows its table whole, ${theme}, ${width}`, async ({ page }) => {
        const done = await openPage(page, screen, width, theme);
        await expect(table(page)).toBeInViewport({ ratio: 0.99 });
        expect(await cut(page)).toEqual([]);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
        done();
      });

test("FactoryLimitsLight and FactoryLimitsNarrow show the same limits", async ({ page }) => {
  for (const [screen, width] of [
    ["FactoryLimitsLight", 1440],
    ["FactoryLimitsNarrow", 900],
  ] as const) {
    const done = await openPage(page, screen, width);
    await expect(table(page).getByRole("row")).toHaveCount(9);
    await expect(row(page, "memoryGb")).toContainText("Memory");
    expect(await cut(page)).toEqual([]);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    done();
  }
});

test("Edit makes the limits fields without moving a row; Escape and Save give the focus back", async ({ page }) => {
  const done = await openPage(page, "FactoryLimits");
  const tops = () =>
    table(page)
      .getByRole("row")
      .evaluateAll((rows) => rows.map((r) => Math.round(r.getBoundingClientRect().top)));
  const before = await tops();
  await edit(page).focus();
  await page.keyboard.press("Enter");
  await expect(field(page, "Limit of the processor, in cores")).toBeFocused();
  expect(await tops()).toEqual(before);
  await page.keyboard.press("Escape");
  await expect(table(page).getByRole("textbox")).toHaveCount(0);
  await expect(edit(page)).toBeFocused();

  await page.keyboard.press("Enter");
  const memory = field(page, "Limit of memory, in GB");
  const was = await memory.inputValue();
  await memory.fill("lots");
  await expect(memory).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("alert")).toHaveText("Type a number, or leave it empty for no limit");
  await memory.press("Enter");
  await expect(memory).toBeFocused();
  await memory.fill("12");
  await memory.press("Enter");
  await expect(edit(page)).toBeFocused();
  await expect(row(page, "memoryGb").getByRole("cell").last()).toHaveText("12 GB");
  await expect(page.getByText("The limits are changed. Nothing that runs is stopped.").first()).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(row(page, "memoryGb").getByRole("cell").last()).toHaveText(`${was} GB`);
  done();
});

test("the menu of a count closes on Escape and leaves the fields open", async ({ page }) => {
  const done = await openPage(page, "FactoryLimitsEdit");
  const builders = table(page).getByRole("button", { name: /^Builders at once: / });
  await builders.click();
  await expect(page.getByRole("option", { name: "5", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(builders).toBeVisible();
  done();
});

test("a full limit says in its row what waits, in amber", async ({ page }) => {
  const done = await openPage(page, "FactoryFull");
  const memory = row(page, "memoryGb");
  await expect(memory).toHaveAttribute("data-tone", "full");
  const note = memory.locator("[data-note]");
  await expect(note).toHaveText(/starts? waits?$/);
  const [shown, amber] = await note.evaluate((el) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = "var(--warning)";
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return [getComputedStyle(el).color, colour];
  });
  expect(shown).toBe(amber);
  await expect(page.getByRole("status").filter({ hasText: "go on by themselves" })).toBeVisible();
  done();
});

test("a narrow table keeps in the tooltip what it has no column for", async ({ page }) => {
  const done = await openPage(page, "FactoryLimitsNarrow", 900);
  await row(page, "memoryGb").getByRole("cell").first().hover();
  await expect(page.getByRole("tooltip")).toContainText("peak today");
  await expect(page.getByRole("tooltip")).toContainText("the IDE");
  done();
});

test("a start of your own that waits can be started or given up from the popup", async ({ page }) => {
  const done = await open(page, "RunWaits");
  await page.keyboard.press("Escape");
  await ring(page).click();
  await expect(
    popup(page)
      .getByRole("button", { name: /^Start Now/ })
      .first(),
  ).toBeVisible();
  await expect(
    popup(page)
      .getByRole("button", { name: /^Do Not Start/ })
      .first(),
  ).toBeVisible();
  done();
});

test("what a narrow page or popup cuts is whole in its tooltip and for a screen reader", async ({ page }) => {
  test.slow();
  const done = await openPage(page, "FactoryFull", 900);
  const content = page.getByRole("heading", { level: 1, name: "Limits and use" }).locator("xpath=../..");
  await readCut(page, content);

  // Narrower than any window makes it: what waits goes to a line of its own and is whole.
  await table(page).evaluate((el) => (el.parentElement!.style.width = "300px"));
  const note = row(page, "memoryGb").locator("[data-note]");
  const text = (await note.textContent())!;
  expect(await readCut(page, table(page))).not.toContain(text);
  expect(await note.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await expect(row(page, "memoryGb").getByRole("cell").first()).toHaveAccessibleName(new RegExp(`${text}$`));

  // With room for it, only the numbers of the row are told.
  await table(page).evaluate((el) => (el.parentElement!.style.width = ""));
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => note.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await note.hover();
  await expect(page.getByRole("tooltip")).toContainText("peak today");
  await expect(page.getByRole("tooltip")).not.toContainText(text);

  await page.setViewportSize({ width: 900, height: 900 });
  await ring(page).click();
  await popup(page).evaluate((el) => (el.style.width = "320px"));
  expect((await readCut(page, popup(page))).length).toBeGreaterThan(0);
  done();
});

test("the numbers a narrow table hides are there for the keyboard and a screen reader", async ({ page }) => {
  const done = await openPage(page, "FactoryLimitsNarrow", 900);
  const memory = row(page, "memoryGb");
  const cells = memory.getByRole("cell", { includeHidden: true });
  // In use, IDE, project, Reserved, Peak today.
  const numbers = (await cells.allTextContents()).slice(2, 7).filter(Boolean);
  expect(await cells.evaluateAll((all) => all.some((c) => getComputedStyle(c).display === "none"))).toBe(true);

  await edit(page).focus();
  await page.keyboard.press("Tab");
  await expect(row(page, "cpuCores")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(memory).toBeFocused();
  for (const number of numbers) {
    await expect(memory).toHaveAccessibleDescription(new RegExp(number.replaceAll(".", "\\.")));
    await expect(page.getByRole("tooltip")).toContainText(number);
  }
  // Any key hides it.
  await page.keyboard.press("Shift");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await expect(memory).toBeFocused();
  // One tab stop: the next one is not a row.
  await page.keyboard.press("Tab");
  await expect(table(page).locator("[role=row]:focus")).toHaveCount(0);
  done();
});

test("the page and the popup tell without a mouse what their tooltips tell", async ({ page }) => {
  const done = await openPage(page, "FactoryLimits");
  const tip = page.getByRole("tooltip");
  const legend = page.getByRole("list", { name: "What the bars show" }).getByRole("listitem");
  await legend.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(legend.nth(1)).toBeFocused();
  await expect(tip).toContainText("The project being built");

  const tree = page.getByRole("table", { name: "What uses it" }).getByRole("row", { name: /task-49/ });
  await page.getByRole("button", { name: "Clean Up…" }).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("End");
  for (let i = 0; i < 9 && !(await tree.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press("ArrowUp");
  await expect(tree).toBeFocused();
  await expect(tip).toContainText("Waiting list");
  await expect(tree).toHaveAccessibleDescription(/Waiting list/);

  await ring(page).focus();
  await page.keyboard.press("Enter");
  const place = popup(page).getByRole("row", { name: /task-49/ });
  await popup(page)
    .getByRole("row", { name: /OpenIDEA/ })
    .focus();
  for (let i = 0; i < 9 && !(await place.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press("ArrowDown");
  await expect(place).toBeFocused();
  await expect(tip).toContainText("Waiting list");
  // The first Escape closes the popup, and the tooltip with it.
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCount(0);
  await expect(ring(page)).toBeFocused();
  done();
});

/** The question of the scene `FactoryCleanUp`, which is open at once. */
function cleanupQuestion(page: Page) {
  const question = page.getByRole("dialog", { name: "Clean up finished work?" });
  const saved = question
    .getByRole("region", { name: "Left alone" })
    .getByRole("listitem")
    .filter({ hasText: "Saved uncommitted files" });
  return {
    question,
    saved,
    path: saved.locator("code"),
    choice: question.getByRole("checkbox", { name: /^Also remove saved uncommitted files/ }),
    cancel: question.getByRole("button", { name: "Cancel" }),
  };
}

/** Presses `key` until `target` has the focus; the order of a dialog's buttons differs between systems. */
async function tabTo(page: Page, key: "Tab" | "Shift+Tab", target: Locator) {
  for (let i = 0; i < 12; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

for (const width of [1440, 900] as const)
  test(`the cleanup takes old saved files only when they are chosen, by keyboard, ${width}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: 900 });
    const done = await open(page, "FactoryCleanUp");
    const { question, saved, path, choice, cancel } = cleanupQuestion(page);
    const opener = page.getByRole("button", { name: "Clean Up…" });
    await expect(saved).toContainText("700 MB");
    await expect(choice).not.toBeChecked();

    // Enter right after it opened cancels.
    await expect(cancel).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(question).toHaveCount(0);

    await opener.press("Enter");
    await expect(saved).toContainText("700 MB");
    await expect(cancel).toBeFocused();
    await tabTo(page, "Shift+Tab", choice);
    await page.keyboard.press("Space");
    await expect(choice).toBeChecked();
    await expect(question.getByRole("button", { name: "Clean Up 2.8 GB Now" })).toBeEnabled();

    // The path is cut in its middle: its start gives way and its last two names stay.
    await tabTo(page, "Shift+Tab", path);
    const whole = (await path.textContent())!;
    expect(whole).toMatch(/^\/srv\/.+\/factory\/recovered$/);
    const cuts = await path.evaluate((el) => [...el.children].map((part) => part.scrollWidth > part.clientWidth));
    expect(cuts).toEqual([true, false]);
    await expect(page.getByRole("tooltip")).toHaveText(whole);

    await tabTo(page, "Tab", cancel);
    await page.keyboard.press("Enter");
    await expect(question).toHaveCount(0);
    await expect(opener).toBeFocused();

    // A choice that was cancelled is not kept, and nothing went.
    await page.keyboard.press("Enter");
    await expect(saved).toContainText("700 MB");
    await expect(choice).not.toBeChecked();
    await expect(question.getByRole("button", { name: "Clean Up 2.3 GB Now" })).toBeEnabled();
    await tabTo(page, "Shift+Tab", choice);
    await page.keyboard.press("Space");
    await tabTo(page, "Tab", question.getByRole("button", { name: "Clean Up 2.8 GB Now" }));
    await page.keyboard.press("Enter");
    await expect(question).toHaveCount(0);
    await expect(opener).toBeFocused();

    // The sample takes the old files only when it is sent `oldSaved: true`.
    await page.keyboard.press("Enter");
    await expect(saved).toContainText("200 MB");
    await expect(choice).toHaveCount(0);
    await expect(question.getByRole("button", { name: "Clean Up Now" })).toBeDisabled();
    done();
  });

test("the path of the saved files is whole in its tooltip under the pointer", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const done = await open(page, "FactoryCleanUp");
  const { path } = cleanupQuestion(page);
  await path.hover();
  await expect(page.getByRole("tooltip")).toHaveText((await path.textContent())!);
  await page.mouse.move(0, 0);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  done();
});

for (const [width, height] of [
  [1440, 900],
  [900, 900],
  [1100, 460],
] as const)
  test(`the Limits link of a task's Usage opens the popup beside it, ${width} × ${height}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height });
    const done = await open(page, "TaskUsage");
    const link = page
      .locator("[data-factory-usage='52']")
      .getByRole("region", { name: "Machine" })
      .getByRole("button", { name: "Limits", exact: true });

    // Low in its page, then high: it opens below when it fits there, else above or where there is more room.
    for (const block of ["end", "start"] as const) {
      await link.evaluate((el, at) => el.scrollIntoView({ block: at }), block);
      await link.click();
      await expect(popup(page)).toBeInViewport({ ratio: 0.99 });
      const at = (await link.boundingBox())!;
      const [above, below] = [at.y, height - at.y - at.height];
      const natural = await popup(page).evaluate((el) => el.scrollHeight);
      const box = (await popup(page).boundingBox())!;
      expect(box.y >= at.y + at.height || box.y + box.height <= at.y, "the link stays in sight").toBe(true);
      // Within a few pixels of an even choice either side is right.
      if (natural + 20 < below) expect(box.y).toBeGreaterThan(at.y);
      else if (natural - 20 > below && above > below + 20) expect(box.y).toBeLessThan(at.y);

      // The same link closes it, and so does Escape; the focus is on the link again.
      await link.click();
      await expect(popup(page)).toHaveCount(0);
      await expect(link).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(popup(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(popup(page)).toHaveCount(0);
      await expect(link).toBeFocused();
    }

    // The ring still opens its own.
    await ring(page).click();
    const [own, bar] = [(await popup(page).boundingBox())!, (await ring(page).boundingBox())!];
    expect(own.y + own.height).toBeLessThanOrEqual(bar.y);
    expect(Math.round(width - own.x - own.width)).toBe(8);
    done();
  });
