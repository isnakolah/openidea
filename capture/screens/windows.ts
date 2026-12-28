/** Whole windows. */
import type { Page } from "@playwright/test";
import { openFromTree } from "../../e2e/fixtures.ts";
import { openScene } from "./registered.ts";
import { expect, openDesktop, openWorkbench, USUAL, WINDOW, type Screen, type Size } from "./screen.ts";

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

export const windowScreens: Screen[] = [
  page("usual", "The usual window", async (at) => {
    await openWorkbench(at);
    await openFromTree(at, "App.tsx");
  }),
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
