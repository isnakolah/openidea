/** Software Factory: a project becomes a factory on the Work tab, from the command to the way back. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string, width = 1440, height = 900) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width, height });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const work = (page: Page) => page.locator("[data-setup]");
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const fact = (page: Page, id: string) => page.locator(`[data-fact="${id}"]`);

/** Every control of the page is inside it, and none is cut in half. */
async function nothingCut(page: Page) {
  const cut = await work(page).evaluate((root) => {
    const box = root.getBoundingClientRect();
    return [...root.querySelectorAll<HTMLElement>("header button, [data-fact], [data-setup-go]")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.left < box.left - 1 || r.right > box.right + 1);
      })
      .map((el) => el.getAttribute("aria-label") ?? el.textContent);
  });
  expect(cut).toEqual([]);
}

test("the command is found under the name of the project", async ({ page }) => {
  const done = await open(page, "SetupFind");
  const search = page.getByRole("dialog", { name: "Search Everywhere", exact: true });
  const [make, fresh] = ["Make orders a Factory", "New Factory Project…"].map((title) =>
    search.locator(`[title="${title}"]`),
  );
  await expect(make!).toBeVisible();
  await expect(fresh!).toBeVisible();
  // The open project comes before a new one.
  expect((await make!.boundingBox())!.y).toBeLessThan((await fresh!.boundingBox())!.y);
  await search.getByRole("combobox", { name: "Search query" }).press("Enter");
  await expect(page.getByRole("region", { name: "Make orders a factory" })).toBeVisible();
  await expect(button(page, /^Make It a Factory/)).toBeFocused();
  // Nothing is read before the person says so.
  await expect(page.locator("[data-setup=start]")).toBeVisible();
  done();
});

test("Settings lead to the start page", async ({ page }) => {
  const done = await open(page, "SetupSettings");
  await expect(page.getByText("Not a factory", { exact: true })).toBeVisible();
  await button(page, "Make It a Factory").click();
  await expect(page.getByRole("region", { name: "Make orders a factory" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Settings" })).toHaveCount(0);
  done();
});

test("the start page has its button under the keyboard and goes away with Not Now", async ({ page }) => {
  const done = await open(page, "SetupStart");
  await expect(button(page, /^Make It a Factory/)).toBeFocused();
  const list = page.getByRole("list", { name: "What is here" });
  await expect(list).toContainText("C# and TypeScript, 5 branches with open work");
  await expect(list).toContainText("Jira and Azure DevOps, signed in");
  await expect(list).toContainText("Claude Code is installed");
  await button(page, "Not Now").click();
  await expect(work(page)).toHaveCount(0);
  done();
});

test("the reading shows how far it is, stops and goes on", async ({ page }) => {
  const done = await open(page, "SetupReading");
  await expect(page.getByRole("region", { name: "Reading orders" })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Reading orders" })).toBeAttached();
  await page.getByRole("region", { name: "Reading orders" }).getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Stopped" })).toBeVisible();
  await expect(button(page, "Go On")).toBeFocused();
  done();
});

for (const [scene, theme] of [
  ["SetupReady", "dark"],
  ["SetupReadyLight", "light"],
] as const)
  test(`the plan is ready, ${theme}`, async ({ page }) => {
    const done = await open(page, scene);
    await expect(page.getByRole("heading", { name: "Ready to start" })).toBeVisible();
    await expect(button(page, /^Start on \d+ Tasks?/)).toBeVisible();
    await expect(page.locator("[data-fact]")).toHaveCount(9);
    // The three groups stand beside each other, each fact in a row of 26 px.
    const [build, tests, finish] = await Promise.all(
      ["build", "tests", "finish"].map(async (id) => (await fact(page, id).boundingBox())!),
    );
    expect(tests!.y - build!.y).toBe(26);
    expect(finish!.y).toBe(build!.y);
    await nothingCut(page);
    done();
  });

test("facts are reached and corrected with the keyboard", async ({ page }) => {
  const done = await open(page, "SetupReady");
  await fact(page, "build").focus();
  await page.keyboard.press("ArrowRight");
  await expect(fact(page, "finish")).toBeFocused();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toContainText("When Every Check Passes");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(fact(page, "finish")).toBeFocused();
  await fact(page, "tests").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(fact(page, "tests")).toBeFocused();
  done();
});

test("the whole way with the keyboard alone, and back", async ({ page }) => {
  const done = await open(page, "SetupReady");
  await expect(button(page, /^Start on \d+ Tasks?/)).toBeFocused();
  await page.keyboard.press("Meta+Enter");
  const undo = button(page, "Undo the Start…");
  await expect(undo).toBeVisible();
  await undo.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Undo the start?" });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(undo).toBeFocused();
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Undo the Start" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Ready to start" })).toBeVisible();
  await expect(page.getByText("The factory is gone. orders is as it was.").first()).toBeVisible();
  done();
});

test("after the start the strip shows what was found, until it is dismissed", async ({ page }) => {
  const done = await open(page, "SetupStarted");
  const strip = page.getByRole("region", { name: "The start", exact: true });
  await expect(strip).toContainText("Your files and branches are as they were.");
  await strip.getByRole("button", { name: "What Was Found" }).click();
  await expect(strip.getByRole("listitem")).toHaveCount(9);
  await strip.getByRole("button", { name: "Dismiss" }).click();
  await expect(strip).toHaveCount(0);
  done();
});

test("the way back says what goes and what stays", async ({ page }) => {
  const done = await open(page, "SetupUndoLight");
  const dialog = page.getByRole("dialog", { name: "Undo the start?" });
  await expect(dialog).toContainText("Removed");
  await expect(dialog).toContainText(".openidea/factory");
  await expect(dialog).toContainText("Stays");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  done();
});

test("a project without Git gets a repository first", async ({ page }) => {
  const done = await open(page, "SetupNoGit");
  await expect(button(page, /^Create a Repository and Continue/)).toBeVisible();
  await expect(page.getByRole("list", { name: "What is here" })).toContainText(
    "The first commit takes 214 files, without bin, obj and .env.",
  );
  await button(page, "Choose Files…").click();
  await expect(page.getByRole("dialog", { name: "First commit" })).toBeVisible();
  done();
});

test("a plan without a repository offers one in place of Start", async ({ page }) => {
  const done = await open(page, "SetupPlanNoGit", 900);
  const head = page.getByRole("region", { name: "Not in Git" });
  await expect(head).toContainText("The first commit takes 214 files, without bin, obj and .env.");
  await expect(button(page, /^Start/)).toHaveCount(0);
  await nothingCut(page);
  await head.getByRole("button", { name: /^Create a Repository and Continue/ }).click();
  await expect(page.getByRole("region", { name: "Reading orders" })).toBeVisible();
  done();
});

test("on another computer the missing agent is installed there", async ({ page }) => {
  const done = await open(page, "SetupRemote");
  await expect(button(page, /^Install Claude Code and Continue/)).toBeVisible();
  await expect(page.getByText("Claude Code is not installed on shop-server")).toBeVisible();
  await expect(page.getByText("On shop-server over SSH")).toBeVisible();
  done();
});

test("where nothing is planned the Lead asks, and Start is off with the reason", async ({ page }) => {
  const done = await open(page, "SetupNothing");
  await expect(page.getByRole("heading", { name: "One question left" })).toBeVisible();
  const start = page.getByRole("button", { name: "Start", exact: true });
  await expect(start).toHaveAttribute("aria-disabled", "true");
  await expect(start).toHaveAttribute("aria-description", "Tell the Lead what should come first.");
  done();
});

for (const width of [1440, 1000, 900])
  test(`nothing is cut at ${width} px`, async ({ page }) => {
    const done = await open(page, "SetupNarrow", width);
    await expect(work(page)).toBeVisible();
    await nothingCut(page);
    await expect(button(page, /^Start on \d+ Tasks?/)).toBeInViewport({ ratio: 1 });
    const sentence = work(page).getByRole("status");
    expect(await sentence.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    done();
  });
