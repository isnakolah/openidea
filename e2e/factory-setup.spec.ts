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
  // The settings are in the list too by now, below it: Enter makes the factory.
  await expect(search.getByText("Factory Skills", { exact: true })).toBeVisible();
  await expect(fresh!).toBeVisible();
  // The open project comes before a new one.
  expect((await make!.boundingBox())!.y).toBeLessThan((await fresh!.boundingBox())!.y);
  await search.getByRole("combobox", { name: "Search query" }).press("Enter");
  await expect(page.getByRole("region", { name: "Make orders a Factory" })).toBeVisible();
  await expect(button(page, /^Make It a Factory/)).toBeFocused();
  // Nothing is read before the person says so.
  await expect(page.locator("[data-setup=start]")).toBeVisible();
  done();
});

test("Settings lead to the start page", async ({ page }) => {
  const done = await open(page, "SetupSettings");
  await expect(page.getByText("Not a factory", { exact: true })).toBeVisible();
  await button(page, "Make It a Factory").click();
  await expect(page.getByRole("region", { name: "Make orders a Factory" })).toBeVisible();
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
  // The arrows go on from the first card.
  await expect(page.locator("[data-factory-board] [data-card] > button:focus")).toHaveCount(1);
  await undo.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Undo the start?" });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(undo).toBeFocused();
  await page.keyboard.press("Enter");
  // It is off until the dialog knows what would go.
  await expect(dialog.getByRole("button", { name: "Undo the Start" })).toBeEnabled();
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

for (const [scene, first] of [
  ["SetupStart", /^Make It a Factory/],
  ["SetupNoGit", /^Create a Repository and Continue/],
  ["SetupPlanNoGit", /^Create a Repository and Continue/],
  ["SetupReady", /^Start on \d+ Tasks?/],
  ["SetupNothing", /^Answer the Lead/],
  ["SetupNewIdea", /^Open the Review/],
] as const)
  test(`${scene} opens with the keyboard on its first control`, async ({ page }) => {
    const done = await open(page, scene);
    await expect(button(page, first)).toBeFocused();
    done();
  });

test("the stroke of the main button works after a press on empty space", async ({ page }) => {
  const done = await open(page, "SetupStart");
  await expect(button(page, /^Make It a Factory/)).toBeFocused();
  const box = (await work(page).boundingBox())!;
  await page.mouse.click(box.x + 20, box.y + box.height - 20);
  await expect(button(page, /^Make It a Factory/)).not.toBeFocused();
  await page.keyboard.press("Meta+Enter");
  await expect(page.getByRole("region", { name: "Reading orders" })).toBeVisible();
  done();
});

test("before the start it says what becomes of the person's branches", async ({ page }) => {
  const done = await open(page, "SetupMerge", 900);
  const say = work(page).getByRole("status");
  await expect(say).toContainText("Each task works on a branch of its own. Finished work goes into main");
  expect(await say.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
  await fact(page, "left").click();
  await expect(fact(page, "left")).toContainText("3 folders of yours");
  await expect(
    page
      .getByRole("dialog")
      .getByRole("listitem")
      .filter({ hasText: /^orders/ }),
  ).toHaveCount(3);
  done();
});

test("a fact that is cut keeps the count of what it does not name", async ({ page }) => {
  const done = await open(page, "SetupNarrow", 900);
  for (const id of ["run", "follow"]) {
    const [cell, rest] = await Promise.all([
      fact(page, id).boundingBox(),
      fact(page, id)
        .getByText(/1 more|skills/)
        .last()
        .boundingBox(),
    ]);
    expect(rest!.x + rest!.width).toBeLessThanOrEqual(cell!.x + cell!.width);
  }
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

test("a new project is made step by step, and goes on from the step that failed", async ({ page }) => {
  const done = await open(page, "NewProjectFilled");
  // The desktop's side of it: Git is missing the first time.
  await page.evaluate(async () => {
    const [ipc, actions, project] = ["ipc", "actions", "project"].map((name) => `/src/platform/${name}.ts`);
    const [sample, setup] = ["scene", "setup"].map((name) => `/src/features/factory/sample/${name}.ts`);
    const { commands } = await import(ipc!);
    const { registerAction } = await import(actions!);
    const { useProject } = await import(project!);
    const { currentScene } = await import(sample!);
    const { fromIdea } = await import(setup!);
    const asked: string[] = [];
    Object.assign(window, { asked });
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      value: { transformCallback: () => 1, invoke: async () => null },
    });
    const ok = (data: unknown) => ({ status: "ok", data });
    let made = false;
    let hasGit = false;
    commands.scaffoldTargetTaken = async () => ok(made);
    commands.scaffoldCreate = async (r: { location: string; name: string }) => {
      asked.push(`folder ${r.name}`);
      made = true;
      return ok(`${r.location}/${r.name}`);
    };
    commands.factoryNewRepository = async (root: string) => {
      asked.push("repository");
      if (hasGit) return ok(null);
      hasGit = true;
      return { status: "error", error: { kind: "internal", message: `git executable not found in ${root}` } };
    };
    registerAction({
      id: "file.openMadeProject",
      title: "Open the New Project",
      hidden: true,
      run: async ({ arg }: { arg: { path: string } }) => {
        asked.push(`open ${arg.path}`);
        // From here the sample's Lead answers.
        currentScene().answers.setupStart = async () => {
          asked.push("start");
          return fromIdea();
        };
        Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
        useProject.setState({ project: { root: arg.path, name: "platformer-game" } });
      },
    });
  });
  const asked = () => page.evaluate(() => (window as unknown as { asked: string[] }).asked);
  const dialog = page.getByRole("dialog", { name: "New Factory Project" });
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Git is not installed. Install Git, then try again.");
  expect(await asked()).toEqual(["folder platformer-game", "repository"]);
  // What was typed is still there, and the folder is not made a second time.
  await expect(dialog.getByRole("textbox", { name: "What do you want built?" })).toHaveValue(/^A simple platformer/);
  await dialog.getByRole("button", { name: "Try Again", exact: true }).press("Enter");
  await expect
    .poll(asked)
    .toEqual([
      "folder platformer-game",
      "repository",
      "repository",
      "open /Users/noor/projects/platformer-game",
      "start",
    ]);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Try Again", exact: true })).toHaveCount(0);
  done();
});

test("a page that failed can be left, and shows again with Reload", async ({ page }) => {
  await open(page, "PageFailed");
  const failed = page.getByRole("alert").filter({ hasText: "This page could not be displayed" });
  await expect(failed).toContainText("This page has no data to show");
  // The rest of the window works: another tab, and back.
  await page.getByRole("tab", { name: "Work" }).click();
  await expect(failed).toHaveCount(0);
  await expect(page.locator("[data-factory-board]")).toBeVisible();
  await page.getByRole("tab", { name: "CRT-733", exact: true }).click();
  await expect(failed).toBeVisible();
  await page.evaluate(async () => {
    const path = "/src/workbench/contributions.ts";
    const { registerEditorKind } = await import(path);
    registerEditorKind({
      kind: "sample.fails",
      component: () => "Here it is",
      title: () => "CRT-733",
      icon: () => "document",
      singleton: true,
    });
  });
  await failed.getByRole("button", { name: "Reload" }).press("Enter");
  await expect(page.getByText("Here it is")).toBeVisible();
  await expect(failed).toHaveCount(0);
});
