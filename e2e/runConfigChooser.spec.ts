import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const primary = "Prepare invoices for the payments staging environment";

async function seedConfigurations(page: Page, mode: "select" | "run") {
  await page.evaluate(
    async ({ name, mode }) => {
      const path = "/src/features/run/store.ts";
      const { useRun } = await import(/* @vite-ignore */ path);
      const configs = [name, ...Array.from({ length: 19 }, (_, i) => `Payments check ${i + 1}`)].map((label, i) => ({
        id: `user:chooser-${i}`,
        name: label,
        kind: "shell",
        command: "node",
        args: ["src/index.ts"],
        cwd: null,
        env: {},
        detected: false,
        isTest: false,
        debugAdapter: null,
      }));
      useRun.setState({ configs, selectedId: configs[0]!.id, chooserMode: mode, chooserOpen: true, loaded: true });
    },
    { name: primary, mode },
  );
}

test("the run chooser fits a long name beside its inline actions and keeps its width while filtering", async ({
  workbench: page,
}) => {
  await page.setViewportSize({ width: 1120, height: 680 });
  await seedConfigurations(page, "select");
  const chooser = page.getByRole("dialog", { name: "Run/Debug Configurations", exact: true });
  const label = chooser.getByText(primary, { exact: true });
  await expect(label).toBeVisible();
  const width = (await chooser.boundingBox())!.width;
  expect(width).toBeGreaterThan(340);
  expect(width).toBeLessThanOrEqual(500);
  await expect(chooser.getByRole("button", { name: `Run '${primary}'`, exact: true })).toBeVisible();
  const nameOverflow = await label.evaluate(async (el) => {
    await document.fonts.ready;
    const text = document.createRange();
    text.selectNodeContents(el);
    return text.getBoundingClientRect().width - el.getBoundingClientRect().width;
  });
  expect(nameOverflow).toBeLessThanOrEqual(0);

  const search = chooser.getByRole("textbox", { name: "Search configurations" });
  await search.fill("Payments check 19");
  await expect(chooser.getByText("Payments check 19", { exact: true })).toBeVisible();
  expect((await chooser.boundingBox())!.width).toBeCloseTo(width);
  await page.keyboard.press("Enter");
  await expect(chooser).toBeHidden();
  await expect(page.locator("[data-run-chooser]")).toContainText("Payments check 19");
});

test("in a short window only the list scrolls, leaving the search and shortcuts visible", async ({
  workbench: page,
}) => {
  await page.setViewportSize({ width: 780, height: 280 });
  await seedConfigurations(page, "run");
  const chooser = page.getByRole("dialog", { name: "Run/Debug Configurations", exact: true });
  const list = chooser.getByRole("listbox", { name: "Configurations" });
  const search = chooser.getByRole("textbox", { name: "Search configurations" });
  const hint = chooser.getByText("Hold Shift to Debug, F4 to edit, Delete to remove", { exact: true });
  await expect(search).toBeFocused();
  await expect(hint).toBeInViewport({ ratio: 1 });
  expect(await chooser.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);

  await page.keyboard.press("End");
  await expect(chooser.getByRole("option", { name: /Edit Configurations/ })).toBeInViewport({ ratio: 1 });
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(search).toBeInViewport({ ratio: 1 });
  await expect(hint).toBeInViewport({ ratio: 1 });
});

test.describe("phone configuration actions", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } });

  test("an unselected configuration exposes actions without hovering or running it", async ({ page }) => {
    await page.goto("/");
    await page.locator("[data-mobile-shell]").waitFor();
    await seedConfigurations(page, "select");
    const row = page.getByRole("option", { name: /Payments check 2\b/ });
    await row.getByRole("button", { name: "More Actions" }).tap();
    const sheet = page.getByRole("dialog", { name: "Actions for Payments check 2", exact: true });
    await expect(sheet.getByRole("menuitem", { name: "Run", exact: true })).toBeInViewport({ ratio: 1 });
    await sheet.getByRole("button", { name: "Back" }).tap();
    await expect(row).toBeVisible();
  });
});

test.describe("in a project with a factory", () => {
  async function open(page: Page, scene: string, width = 1440, height = 900) {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`${scene}: ${e.stack ?? e.message}`));
    await page.setViewportSize({ width, height });
    await page.goto(`/?factory=${scene}`);
    await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
    return () => expect(errors, "uncaught page errors").toEqual([]);
  }

  /** The host's side of a run that changes hands. */
  async function answerOwners(page: Page) {
    await page.evaluate(async () => {
      const bindings = "/src/bindings.ts";
      const { commands } = await import(/* @vite-ignore */ bindings);
      const store = "/src/features/run/store.ts";
      const { useRun } = await import(/* @vite-ignore */ store);
      const tester = { kind: "member", name: "Tester", role: "tester", task: 52, startedBy: null, taken: false };
      const answer = (owner: object) => async (id: number) => {
        const session = useRun.getState().sessions.find((s: { runId: number | null }) => s.runId === id);
        return { status: "ok", data: { ...session, id, owner } };
      };
      commands.runTakeOver = answer({ ...tester, kind: "you", name: "", startedBy: "Tester", taken: true });
      commands.runHandBack = answer(tester);
    });
  }

  const chooserOf = (page: Page) => page.getByRole("dialog", { name: "Run/Debug Configurations", exact: true });
  const searchOf = (page: Page) =>
    chooserOf(page).getByRole("textbox", { name: "Search configurations and runs", exact: true });
  const runsOf = (page: Page) => chooserOf(page).getByRole("listbox", { name: /^Running/ });

  for (const [scene, width] of [
    ["RunOpen", 1440],
    ["RunOpen", 1100],
    ["RunOpen", 900],
    ["RunOpenLight", 1440],
    ["RunOpenLight", 900],
  ] as const) {
    test(`${scene} at ${width} lists what runs, where and by whom, and what can start here`, async ({ page }) => {
      const done = await open(page, scene, width);
      const chooser = chooserOf(page);
      await expect(searchOf(page)).toBeFocused();
      const box = (await chooser.boundingBox())!;
      expect(box.width).toBeCloseTo(456, 0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      const rows = runsOf(page).getByRole("option");
      await expect(rows.first()).toContainText("CRT-733");
      expect((await rows.first().boundingBox())!.height).toBeCloseTo(28, 0);
      await expect(chooser.getByText(/^Start in /)).toBeVisible();
      // Text gives way before the buttons: every row keeps both inside the dialog.
      for (const row of await rows.all()) {
        const more = (await row.getByRole("button", { name: "More Actions" }).boundingBox())!;
        expect(more.x + more.width).toBeLessThanOrEqual(box.x + box.width);
        await expect(row.getByRole("button", { name: /^Stop / })).toBeVisible();
      }
      await searchOf(page).fill("no such name");
      await expect(chooser.getByText("Nothing has this name", { exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(chooser).toBeHidden();
      done();
    });
  }

  test("a run is taken over from the chooser and handed back from its console, by keyboard", async ({ page }) => {
    const done = await open(page, "RunOpen");
    await answerOwners(page);
    await expect(searchOf(page)).toBeFocused();
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    const menu = page.getByRole("menu", { name: /^Actions for Orders API/ });
    await expect(menu.getByRole("menuitem", { name: "Go to CRT-733", exact: true })).toBeVisible();
    await menu.getByRole("menuitem", { name: "Take Over", exact: true }).press("Enter");
    await expect(page.getByText("It is yours now. The Tester leaves it alone.").first()).toBeVisible();
    await expect(runsOf(page).getByRole("option").first().getByRole("img", { name: "You" })).toBeVisible();

    await searchOf(page).press("Home");
    await page.keyboard.press("Enter");
    await expect(chooserOf(page)).toBeHidden();
    const header = page.getByRole("group", { name: "Whose run it is" });
    await expect(header).toContainText("Yours. The Tester started it");
    await header.getByRole("button", { name: "Hand Back", exact: true }).press("Enter");
    const take = header.getByRole("button", { name: "Take Over", exact: true });
    await expect(take).toBeFocused();
    await expect(header).toContainText("Started by the Tester");
    done();
  });

  for (const width of [1440, 1100, 900])
    test(`RunTaken at ${width} says above the console whose run it is`, async ({ page }) => {
      const done = await open(page, "RunTaken", width);
      const header = page.getByRole("group", { name: "Whose run it is" });
      await expect(header).toContainText("CRT-733");
      await expect(header).toContainText("Orders API");
      await expect(header).toContainText("Yours. The Tester started it");
      const button = header.getByRole("button", { name: "Hand Back", exact: true });
      await expect(button).toBeInViewport({ ratio: 1 });
      expect(await header.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      done();
    });

  test("RunWaits says why a start waits, and lets it start now by keyboard", async ({ page }) => {
    const done = await open(page, "RunWaits");
    const chooser = chooserOf(page);
    await expect(chooser.getByText("Running and waiting", { exact: true })).toBeVisible();
    await expect(chooser.getByText("Memory is at its limit, 4 of 4 GB", { exact: true })).toBeVisible();
    await expect(chooser.getByRole("button", { name: "Limits", exact: true })).toBeVisible();
    const rows = runsOf(page).getByRole("option");
    const waiting = rows.filter({ hasText: "waits" }).first();
    await expect(waiting.getByRole("button", { name: "Start Now", exact: true })).toBeVisible();
    // Down to the first row that waits.
    await searchOf(page).press("Home");
    const all = await rows.allTextContents();
    for (let i = all.findIndex((text) => text.includes("waits")); i > 0; i--) await page.keyboard.press("ArrowDown");
    await expect(waiting).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowRight");
    const menu = page.getByRole("menu", { name: /^Actions for / });
    await expect(menu.getByRole("menuitem", { name: "Show Limits", exact: true })).toBeVisible();
    await menu.getByRole("menuitem", { name: "Start Now", exact: true }).press("Enter");
    await expect(page.getByText(/started past the memory limit\.$/).first()).toBeVisible();
    done();
  });
});
