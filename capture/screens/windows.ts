/** Whole windows. */
import type { Page } from "@playwright/test";
import { openFromTree } from "../../e2e/fixtures.ts";
import { openScene, openSettings, SETTINGS_PAGE } from "./registered.ts";
import { act, expect, openDesktop, openWorkbench, FLOATING, USUAL, WINDOW, type Screen, type Size } from "./screen.ts";

const page = (id: string, title: string, open: Screen["open"], more: Partial<Screen> = {}): Screen => ({
  id: `windows/${id}`,
  group: "windows",
  page: "Whole windows",
  title,
  size: WINDOW,
  open,
  states: [USUAL],
  ...more,
});

const HOME = "/Users/noor";

/** Welcome with three made-up projects, or none, as in `e2e/startProject.spec.ts`. */
async function openWelcome(at: Page, projects: string[]) {
  // The workbench it is opened from needs more room than a narrow Welcome.
  const size = at.viewportSize()!;
  await at.setViewportSize(WINDOW);
  await openDesktop(at);
  await at.evaluate(
    async ({ home, projects }) => {
      Object.assign(window.__ipc.handlers, {
        "plugin:path|resolve_directory": () => home,
        recent_projects: () =>
          projects.map((name, i) => ({ path: `${home}/dev/${name}`, name, openedAtMs: 9 - i, branch: "main" })),
        recent_project_groups: () => [],
        window_open_projects: () => [],
        factory_projects: () => [],
        factory_kinds: () => [],
        project_trust_status: ({ path }: { path: string }) => ({ root: path, trusted: true, decided: true }),
        project_front: () => ({
          files: [],
          isRepository: true,
          changes: { total: 0, files: [] },
          commits: [],
          problems: [],
          factory: null,
        }),
        scaffold_catalog: () => [],
      });
      const { useProject } = await window.load("platform/project.ts");
      useProject.setState({ project: null, lightEdit: false });
    },
    { home: HOME, projects },
  );
  await at.setViewportSize(size);
  await expect(at.getByRole("region", { name: "Projects", exact: true })).toBeVisible();
}

const WELCOME: Size = { width: 800, height: 650 };

/** Beside the design's name on the canvas: its row in the tree has one too. */
const approveOf = (at: Page) =>
  at
    .locator('[data-design-canvas=design] [data-name="pay-place"]')
    .getByRole("button", { name: "Approve This Design" });

/** Without a factory the box says that the approval is kept. */
async function pressApprove(at: Page) {
  await approveOf(at).press("Enter");
  await expect(at.getByRole("dialog", { name: "Approve", exact: true })).toContainText("The approval is kept.");
}

/** Before the start of a project that names no tickets, with Jira signed in on the computer. */
async function openJiraOffered(at: Page) {
  await openScene(at, "SetupNothing");
  await at.evaluate(async () => {
    const { useSetup } = await window.load("features/factory/setup/store.ts");
    const { OFFERED } = await window.load("features/factory/shared/trackers.ts");
    const { setup } = useSetup.getState();
    const jira = { ...setup.sources[0], id: "jira", title: "Jira", state: "skipped", detail: OFFERED, read: 0 };
    useSetup.setState({ setup: { ...setup, sources: [...setup.sources, { ...jira, total: null, lastMs: null }] } });
  });
  await expect(at.getByRole("button", { name: "Add It", exact: true })).toBeVisible();
}

const setAside = (at: Page) => at.getByRole("button", { name: /^Set aside \d+/ });

async function openWithoutTasks(at: Page) {
  await openScene(at, "SetupReady");
  await at.getByRole("button", { name: "Start Without Tasks" }).press("Enter");
  await expect(setAside(at)).toBeVisible();
}

/** The status bar's sign while agents work. The setting itself is on the page System. */
async function keepAwake(at: Page) {
  await at.evaluate(async () => {
    const { useKeepAwake } = await window.load("platform/keepAwake.ts");
    useKeepAwake.setState({
      status: { reason: "working", lidClosed: false, lidAllowed: false, lowBattery: false },
    });
  });
  await expect(at.getByRole("button", { name: /^Keeping the computer awake/ })).toBeVisible();
}

/** The page System, with the rows only a Mac has. */
const systemSettings: Screen = {
  id: "settings/system",
  group: "settings",
  page: "Settings",
  title: "System Settings",
  size: WINDOW,
  part: SETTINGS_PAGE,
  async open(at) {
    await openSettings(at, "general");
    await at.evaluate(async () => {
      const { usePlatform } = await window.load("platform/platformInfo.ts");
      usePlatform.setState({ os: "macos" });
    });
    await expect(at.getByText("Keep the computer awake", { exact: true })).toBeVisible();
  },
  states: [USUAL],
};

export const windowScreens: Screen[] = [
  systemSettings,
  page(
    "usual",
    "The usual window",
    async (at) => {
      await openWorkbench(at);
      await openFromTree(at, "App.tsx");
    },
    { states: [USUAL, { id: "kept-awake", title: "The computer is kept awake", do: keepAwake }] },
  ),
  page(
    "narrow",
    "A narrow window",
    async (at) => {
      await openWorkbench(at);
      await openFromTree(at, "App.tsx");
    },
    { size: { width: 700, height: 600 } },
  ),
  // The factory's tabs, each by the scene that shows it as it usually is.
  page("factory-work", "Software Factory, Work", (at) => openScene(at, "Main"), {
    covers: ["editorKind:factory.board"],
  }),
  page("factory-task", "Software Factory, a task", (at) => openScene(at, "Task"), {
    covers: ["editorKind:factory.task"],
  }),
  page("factory-design", "Software Factory, Design", (at) => openScene(at, "Design"), {
    covers: ["editorKind:factory.design"],
  }),
  page(
    "factory-tracker-left-out",
    "Software Factory, a tracker left out",
    async (at) => {
      await openScene(at, "SetupReady");
      await at.locator('[data-fact="tickets"]').click();
      await at
        .getByRole("button", { name: /^Leave Out / })
        .first()
        .click();
      await expect(at.getByRole("button", { name: /^Read .+ Again$/ }).first()).toBeVisible();
    },
    { part: FLOATING },
  ),
  page(
    "factory-design-read-only",
    "Software Factory, Design before the start",
    async (at) => {
      await openScene(at, "SetupDesign");
      await at.getByRole("tab", { name: "Design" }).click();
      await act(at, "factory.design.open", { page: "pay-place" });
      await expect(approveOf(at)).toBeVisible();
    },
    { part: FLOATING, states: [{ id: "usual", title: "Approve pressed", do: pressApprove }] },
  ),
  page(
    "factory-start-branch",
    "Software Factory, the branch it works from",
    async (at) => {
      await openScene(at, "SetupReady");
      await at.locator('[data-fact="branch"]').press("Enter");
      await expect(at.getByRole("menu")).toBeVisible();
    },
    { part: FLOATING },
  ),
  page("factory-start-jira", "Software Factory, Jira offered before the start", openJiraOffered, {
    part: "[data-toolwindow-frame]",
  }),
  page("factory-start-without-tasks", "Software Factory, started without tasks", openWithoutTasks, {
    part: "[data-toolwindow-frame]",
  }),
  page(
    "factory-start-set-aside",
    "Software Factory, what a start without tasks sets aside",
    async (at) => {
      await openWithoutTasks(at);
      await setAside(at).press("Enter");
      await expect(at.locator("[data-take-back]").first()).toBeVisible();
    },
    { part: FLOATING },
  ),
  page("factory-manage", "Software Factory, Factory", (at) => openScene(at, "Factory"), {
    covers: ["editorKind:factory.manage"],
  }),
  page("welcome", "Welcome", (at) => openWelcome(at, ["orders", "billing", "price-list"]), {
    size: WELCOME,
    states: [
      USUAL,
      { id: "narrow", title: "Narrow", size: { width: 440, height: 620 } },
      { id: "chosen", title: "Another project chosen", do: (at) => at.getByRole("option").nth(2).click() },
    ],
  }),
  page("welcome-first", "Welcome, before the first project", (at) => openWelcome(at, []), { size: WELCOME }),
];
