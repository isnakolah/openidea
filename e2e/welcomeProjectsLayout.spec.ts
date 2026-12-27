import type { Page } from "@playwright/test";
import { expect, ipcCalls, stubDesktop, test } from "./fixtures";

const FIELD = "Find a project, paste a URL, or say what to build";

async function closeProject(page: Page) {
  await page.evaluate(async () => {
    const projectPath = "/src/platform/project.ts";
    const { useProject } = await import(/* @vite-ignore */ projectPath);
    useProject.setState({ project: null, lightEdit: false });
  });
}

test("Welcome shows the highlighted project beside the list, and the list alone in a narrow window", async ({
  workbench: page,
}) => {
  // The Welcome window's own size (`welcome_window.rs`).
  await page.setViewportSize({ width: 800, height: 650 });
  await closeProject(page);
  const projects = page.getByRole("region", { name: "Projects", exact: true });
  const search = projects.getByRole("textbox", { name: FIELD });
  const list = projects.getByRole("listbox", { name: "Recent projects" });
  const more = projects.getByRole("button", { name: "More Actions", exact: true });
  const front = page.getByRole("region", { name: "Details" });
  await expect(list.getByRole("option")).toHaveCount(4);
  await expect(front.getByRole("button", { name: "Open", exact: true })).toBeInViewport({ ratio: 1 });
  for (const name of ["New Project", "Open…", "Clone Repository", "Remote Development", "More Actions"])
    await expect(projects.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  for (const region of [projects, front])
    await expect.poll(() => region.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);

  await search.press("ArrowDown");
  const second = list.getByRole("option").nth(1);
  await expect(second).toHaveAttribute("aria-selected", "true");
  await expect(second).toContainText(await front.getByRole("heading", { level: 2 }).innerText());

  await page.setViewportSize({ width: 440, height: 620 });
  await expect(front).toHaveCount(0);
  for (const locator of [search, more]) {
    const box = (await locator.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(440);
  }
  await expect.poll(() => projects.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);

  await search.fill("tokio");
  await expect(list.getByRole("option")).toHaveCount(1);
  await expect(list.getByRole("option")).toContainText("tokio");
  await more.press("Enter");
  const menu = page.getByRole("menu", { name: "More Actions" });
  for (const label of ["New File", "Open File"]) {
    await expect(menu.getByRole("menuitem", { name: new RegExp(label) })).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(more).toBeFocused();
  await expect(search).toHaveValue("tokio");
});

test("Welcome offers to clone a pasted address", async ({ workbench: page }) => {
  await closeProject(page);
  const projects = page.getByRole("region", { name: "Projects", exact: true });
  await projects.getByRole("textbox", { name: FIELD }).fill("https://example.test/orders/api.git");
  await expect(projects.getByRole("option")).toHaveCount(1);
  await expect(projects.getByRole("option")).toContainText("Clone Repository");
  // The form of New Project, filled in, stands beside the list.
  const details = page.getByRole("region", { name: "Details" });
  await expect(details.getByRole("textbox", { name: "URL:" })).toHaveValue("https://example.test/orders/api.git");
  await expect(details.getByRole("textbox", { name: "Name:" })).toHaveValue("api");
  await expect(details.getByRole("button", { name: "Clone", exact: true })).toBeInViewport({ ratio: 1 });
});

test("Welcome answers a question of a factory without opening its project", async ({ workbench: page }) => {
  await stubDesktop(page);
  await page.evaluate(() => {
    const h = window.__ipc.handlers;
    const factory = { paused: false, running: 1, needsYou: 1, question: null, work: [], doneSince: null };
    h.recent_projects = () => [{ path: "/dev/orders", name: "orders", openedAtMs: 1, branch: "main" }];
    h.recent_project_groups = () => [];
    h.project_trust_status = ({ path }) => ({ root: path, trusted: true, decided: true });
    h.project_front = () => ({
      files: [],
      isRepository: true,
      changes: { total: 0, files: [] },
      commits: [],
      problems: [],
      factory: {
        ...factory,
        question: {
          id: "d1",
          revision: 1,
          task: 7,
          by: "Lead",
          question: "Should cancelled orders stay in the list?",
          options: [{ id: "keep", label: "Keep them", detail: null, recommended: true }],
          inWindow: [],
        },
      },
    });
    h.project_factory_act = () => ({ ...factory, needsYou: 0 });
  });
  await closeProject(page);
  const question = page.getByRole("region", { name: "Needs you" });
  await question.getByRole("button", { name: "Keep them" }).click();
  await expect(question).toBeHidden();
  await expect
    .poll(() => ipcCalls(page, "project_factory_act"))
    .toMatchObject([{ path: "/dev/orders", act: { type: "decide", decision: "d1", revision: 1, option: "keep" } }]);
  expect(await ipcCalls(page, "open_project")).toHaveLength(0);
});

test("Welcome lists local and remote projects at the same level", async ({ workbench: page }) => {
  await closeProject(page);
  const list = page.getByRole("listbox", { name: "Recent projects" });
  const rows = list.getByRole("option");
  await expect(rows).toHaveCount(4);
  await page.evaluate(async () => {
    const recentPath = "/src/features/welcome/recent.ts";
    const { useRecent } = await import(/* @vite-ignore */ recentPath);
    useRecent.setState({
      groups: [],
      projects: [
        { name: "tty7", path: "ssh://macmini/Users/thomas/repo/tty7", branch: null, openedAtMs: 100 },
        { name: "OpenIDEA", path: "/Users/dev/dev/openidea", branch: null, openedAtMs: 90 },
        { name: "tty7", path: "/Users/dev/dev/tty7", branch: null, openedAtMs: 80 },
      ],
    });
  });
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("macmini:/Users/thomas/repo/tty7");
  await expect(rows.nth(1)).toContainText("OpenIDEA");
  await expect(rows.nth(2)).toContainText("~/dev/tty7");
  await expect(list.locator("[aria-expanded]")).toHaveCount(0);
  await expect(list.locator("[data-remote-badge]")).toHaveCount(1);
  const avatars = await rows.evaluateAll((els) => els.map((el) => el.firstElementChild!.getBoundingClientRect().x));
  expect(avatars).toEqual([avatars[0], avatars[0], avatars[0]]);
});
