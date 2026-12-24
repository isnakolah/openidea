/** Software Factory: the title bar says in which folder Build, Run and the branch work. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, scene: string, width = 1440, height = 900) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${scene}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height });
  await page.goto(`/?factory=${scene}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const bar = (page: Page) => page.locator("header").first();
const place = (page: Page) => bar(page).locator("[data-work-place]");
const menu = (page: Page) => page.getByRole("menu", { name: "Where Build and Run work" });
const LATE = "Build and run in CRT-733 Refuse orders after closing";

/** Git as the desktop reads it: the project's, and that of the worktree which is shown. */
const readGit = (page: Page) =>
  page.evaluate(async () => {
    const core = "/src/platform/tauriCore.ts";
    const { setInvokeRoute } = await import(/* @vite-ignore */ core);
    const places = "/src/workbench/contributions.ts";
    const { useWorkPlaces } = await import(/* @vite-ignore */ places);
    const own = () => useProject.getState().project.root;
    let shown: string | null = null;
    const headOf = (at: string | null) => (at && at !== own() ? "fix/CRT-733" : "main");
    const rowOf = (at: string, place: boolean) => ({
      root: at,
      branchRoot: own(),
      kind: "git",
      operation: null,
      head: headOf(at),
      headCommit: "a".repeat(40),
      place,
    });
    const changed = (at: string) => ({
      path: `${at}/src/hours.ts`,
      relPath: "src/hours.ts",
      staged: null,
      unstaged: "modified",
      renamedFrom: null,
    });
    const answers: Record<string, (args: { root?: string | null; repo?: string | null }) => unknown> = {
      vcs_show_place: ({ root }) => (shown = root ?? null),
      vcs_roots: () => [rowOf(own(), false), ...(shown ? [rowOf(shown, true)] : [])],
      vcs_worktrees: () =>
        useWorkPlaces.getState().places.map((p: { root: string; branch: string | null; isProject: boolean }) => ({
          path: p.root,
          branch: p.branch,
          head: "a".repeat(40),
          main: p.isProject,
          locked: false,
          prunable: false,
        })),
      vcs_status: () => [],
      vcs_status_paths: () => (shown ? [changed(shown)] : []),
      vcs_branch_info: ({ repo }) => ({
        head: headOf(repo ?? null),
        headCommit: "a".repeat(40),
        upstream: null,
        ahead: 0,
        behind: 0,
        operation: null,
      }),
      vcs_branches: () => [],
      vcs_tags: () => [],
      vcs_stashes: () => [],
    };
    setInvokeRoute((command: string, args: object) =>
      command in answers ? Promise.resolve(answers[command]!(args ?? {})) : null,
    );
    const vcs = "/src/features/vcs/store.ts";
    const project = "/src/platform/project.ts";
    const { useVcs } = await import(/* @vite-ignore */ vcs);
    const { useProject } = await import(/* @vite-ignore */ project);
    const { root } = useProject.getState().project;
    const branch = { head: "main", headCommit: "a".repeat(40), upstream: null, ahead: 0, behind: 0, operation: null };
    // Nobody answered while the scene opened: Git starts again, now with answers.
    const elsewhere = { roots: [], status: [], operations: {}, statusLoaded: false };
    useVcs.setState({ available: false, root: null, place: null, elsewhere });
    useVcs.setState({ available: true, root, roots: [root], repo: root, branchRoot: root, branch });
  });

/** Buttons of the bar that leave the window or lie on each other. */
const wrong = (page: Page) =>
  bar(page)
    .locator("button:visible")
    .evaluateAll((buttons) => {
      const boxes = buttons
        .map((button) => ({ name: button.getAttribute("aria-label") ?? "", box: button.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0)
        .sort((a, b) => a.box.left - b.box.left);
      return boxes
        .filter(({ box }, i) => box.right > innerWidth || box.left < (boxes[i - 1]?.box.right ?? 0) - 1)
        .map(({ name }) => name);
    });

test("the board works in the project, a task in its worktree", async ({ page }) => {
  let done = await open(page, "RunBoard");
  await expect(place(page)).toHaveAccessibleName("Build and run in orders itself, on main, as the tab");
  await expect(place(page)).toHaveText("");
  done();

  for (const scene of ["RunTask", "RunTaskLight"]) {
    done = await open(page, scene);
    await expect(place(page)).toHaveAccessibleName(`${LATE}, as the tab`);
    await expect(place(page)).toHaveText("CRT-733");
    expect((await place(page).boundingBox())!.height).toBe(28);
    done();
  }
});

test("the place stands before Build and Run, in one toolbar with them", async ({ page }) => {
  const done = await open(page, "RunTask");
  const toolbar = page.getByRole("toolbar", { name: "Build and run", exact: true });
  const x = async (selector: string) => (await toolbar.locator(selector).first().boundingBox())!.x;
  expect(await x("[data-work-place]")).toBeLessThan(await x('[data-title-item="build.project"]'));
  expect(await x('[data-title-item="build.project"]')).toBeLessThan(await x("[data-run-control]"));
  const others = toolbar.locator("[data-run-others]");
  if (await others.count()) expect((await others.boundingBox())!.x).toBeLessThan(await x("[data-work-place]"));
  done();
});

test("the menu keeps one place or follows the tab, by keyboard", async ({ page }) => {
  const done = await open(page, "RunTask");
  await place(page).focus();
  await page.keyboard.press("Enter");
  const follow = menu(page).getByRole("menuitemradio", { name: /^Follow the Tab/ });
  await expect(follow).toBeFocused();
  await expect(follow).toHaveAttribute("aria-checked", "true");
  await expect(follow).toContainText("now CRT-733");
  const box = (await menu(page).boundingBox())!;
  expect(box.width).toBe(372);
  expect((await follow.boundingBox())!.height).toBe(26);
  const late = menu(page).getByRole("menuitemradio", { name: /Refuse orders after closing/ });
  await expect(late).toHaveAttribute("title", /^orders\.worktrees\/CRT-733, on /);

  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await expect(place(page)).toBeFocused();

  // The first place under "Keep one place" is the project.
  await page.keyboard.press("Enter");
  await expect(follow).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(place(page)).toHaveAccessibleName("Build and run in orders itself, on main, kept");
  await expect(place(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu(page).locator('[aria-checked="true"]')).toBeFocused();
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(place(page)).toHaveAccessibleName(`${LATE}, as the tab`);
  done();
});

test("the places say what goes on in them", async ({ page }) => {
  const done = await open(page, "RunPlaces");
  if (!(await menu(page).isVisible())) await place(page).click();
  const rows = menu(page).getByRole("menuitemradio");
  await expect(rows.nth(1)).toHaveText("orders");
  await expect(rows.last()).toContainText("PR 8790");
  await expect(menu(page).getByRole("menuitemradio", { name: /Waiting list/ })).toContainText("2 errors");
  await expect(menu(page).getByRole("menuitemradio", { name: /Zoom on phones/ })).toContainText("building");
  await expect(menu(page).getByRole("menuitemradio", { name: /Photo menu/ })).toContainText("1 running");
  done();
});

test("the branch is the one of the shown place, and its menu says where it works", async ({ page }) => {
  const done = await open(page, "RunTask");
  await readGit(page);
  const branch = bar(page).locator("[data-branches-widget]");
  await expect(branch).toContainText("CRT-733");
  await branch.click();
  const popup = page.getByRole("dialog", { name: "Git Branches" });
  await expect(popup.getByText("In orders.worktrees/CRT-733", { exact: true })).toBeVisible();
  // Git works in the worktree: nothing is off there.
  for (const name of ["Update Project…", "Commit…", "Push…", "New Branch…"]) {
    await expect(popup.getByRole("option", { name })).toBeVisible();
    await expect(popup.locator("[aria-disabled=true]", { hasText: name })).toHaveCount(0);
  }
  await page.keyboard.press("Escape");
  await expect(popup).toHaveCount(0);

  await place(page).click();
  await menu(page).getByRole("menuitemradio").nth(1).click();
  await expect(branch).toContainText("main");
  await branch.click();
  await expect(popup.getByText("In orders", { exact: true })).toBeVisible();
  await expect(popup.locator("[aria-disabled=true]", { hasText: "Update Project…" })).toHaveCount(0);
  done();
});

test("the Commit window and Git's dialogs work in the shown place and name its folder", async ({ page }) => {
  const done = await open(page, "RunTask");
  await readGit(page);
  const repo = () =>
    page.evaluate(async () => {
      const store = "/src/features/vcs/store.ts";
      const { currentRepo } = await import(/* @vite-ignore */ store);
      return currentRepo() as string;
    });
  await expect.poll(repo).toMatch(/orders\.worktrees\/CRT-733$/);

  const run = (id: string) =>
    page.evaluate(async (action) => {
      const actions = "/src/platform/actions.ts";
      const { executeAction } = await import(/* @vite-ignore */ actions);
      void executeAction(action);
    }, id);
  await run("vcs.commit");
  const line = page.locator("[data-git-place]", { hasText: "In orders.worktrees/CRT-733" });
  await expect(line.first()).toBeVisible();
  await expect(page.locator("[data-changes-tree]").getByText("hours.ts")).toBeVisible();

  await run("vcs.resetHead");
  const dialog = page.getByRole("dialog", { name: /Reset/ });
  await expect(dialog.getByText("In orders.worktrees/CRT-733", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // Back in the project, the project is what Git works in again, and nothing names a folder.
  await place(page).click();
  await menu(page).getByRole("menuitemradio").nth(1).click();
  await expect.poll(repo).not.toMatch(/worktrees/);
  await expect(page.locator("[data-git-place]")).toHaveCount(0);
  done();
});

test("a narrow bar keeps the buttons: the branch is cut, then the port and the count go", async ({ page }) => {
  const done = await open(page, "RunNarrow");
  await readGit(page);
  const run = bar(page).locator("[data-run-control]");
  for (const width of [1440, 1000, 860, 600, 520, 480, 400]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => wrong(page), { message: `${width}px` }).toEqual([]);
    await expect(place(page)).toBeVisible();
    await expect(run).toBeVisible();
    await expect(bar(page).locator('[data-title-item="build.project"] button').first()).toBeVisible();
    await expect(bar(page).getByRole("button", { name: "Search Everywhere", exact: true })).toBeVisible();
    if (width > 860) continue;
    await expect(bar(page).locator("[data-run-others]:visible, [data-run-slot]:visible")).toHaveCount(0);
    const size = (selector: string) =>
      bar(page)
        .locator(selector)
        .evaluate((el) => el.getBoundingClientRect().width);
    expect(await size("[data-branches-widget]")).toBeLessThanOrEqual(96);
    if (width === 860) expect(await size("[data-branches-widget]")).toBeGreaterThanOrEqual(63);
    expect(await size("[data-run-control] [data-toolbar-label]")).toBeLessThanOrEqual(84);
  }

  // The menu opens to the left there, and stays in the window.
  await page.setViewportSize({ width: 860, height: 900 });
  if (!(await menu(page).isVisible())) await place(page).click();
  const [button, popup] = [(await place(page).boundingBox())!, (await menu(page).boundingBox())!];
  expect(popup.x).toBeGreaterThanOrEqual(0);
  expect(Math.abs(popup.x + popup.width - (button.x + button.width))).toBeLessThanOrEqual(1);
  done();
});

test("a project without a factory has no place button", async ({ workbench: page }) => {
  await expect(bar(page).locator("[data-run-control]")).toBeVisible();
  await expect(place(page)).toHaveCount(0);
  await expect(page.getByRole("toolbar", { name: "Build and run", exact: true })).toHaveCount(0);
});
