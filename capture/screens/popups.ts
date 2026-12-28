/** Popups and menus, each cut to itself. */
import type { Page } from "@playwright/test";
import { doubleShift, openFromTree } from "../../e2e/fixtures.ts";
import {
  expect,
  act,
  dialog,
  FLOATING,
  openDesktop,
  openRepository,
  openWorkbench,
  ROOT,
  USUAL,
  WINDOW,
  type Screen,
  type ScreenState,
} from "./screen.ts";

interface PopupScreen {
  id: string;
  title: string;
  covers: string[];
  open: (page: Page) => Promise<void>;
  states?: ScreenState[];
}

const onPage =
  (page: string, title: string) =>
  ({ covers, states = [], id, ...rest }: PopupScreen): Screen => ({
    ...rest,
    id: `${page}/${id}`,
    group: "popups",
    page: title,
    size: WINDOW,
    part: FLOATING,
    covers: covers.map((file) => (file.includes(":") ? file : `file:src/${file}`)),
    states: [USUAL, ...states],
  });

const menuOf = (page: Page, name: string) => expect(page.getByRole("menu", { name, exact: true })).toBeVisible();
const anyMenu = (page: Page) => expect(page.getByRole("menu").last()).toBeVisible();

async function everywhere(page: Page, tab: string) {
  await openWorkbench(page);
  await doubleShift(page);
  const popup = await dialog(page, "Search Everywhere");
  // The gesture is tried again when the popup is slow, and then it turns this on. The second time it is quick.
  if (await popup.getByRole("checkbox", { name: "Include non-project items" }).isChecked()) {
    await page.keyboard.press("Escape");
    await expect(popup).toBeHidden();
    await doubleShift(page);
  }
  await popup.getByRole("tab", { name: tab, exact: true }).click();
}

const typed = (text: string) => (page: Page) =>
  page.getByRole("dialog", { name: "Search Everywhere" }).getByRole("combobox").first().fill(text);

const search: PopupScreen[] = [
  ...["All", "Classes", "Files", "Symbols", "Actions", "Text"].map((tab): PopupScreen => ({
    id: `everywhere-${tab.toLowerCase()}`,
    title: tab === "All" ? "Search Everywhere" : `Search Everywhere, ${tab}`,
    covers: tab === "All" ? ["features/search/everywhere/SearchEverywhere.tsx", "overlay:search.everywhere"] : [],
    open: (page) => everywhere(page, tab),
    states: [
      { id: "found", title: "With results", do: typed(tab === "Actions" ? "Settings" : "Order") },
      ...(tab === "All" ? [{ id: "nothing", title: "Nothing found", do: typed("qqqzzz") }] : []),
    ],
  })),
  {
    id: "find-in-files",
    title: "Find in Files",
    covers: ["features/search/find/FindInFiles.tsx", "overlay:search.findInFiles"],
    async open(page) {
      await openWorkbench(page);
      await page.keyboard.press("Meta+Shift+F");
      await expect(page.locator(FLOATING).last()).toBeVisible();
    },
  },
  {
    id: "replace-in-files",
    title: "Replace in Files",
    covers: [],
    async open(page) {
      await openWorkbench(page);
      await page.keyboard.press("Meta+Shift+r");
      await expect(page.locator(FLOATING).last()).toBeVisible();
    },
  },
  {
    id: "recent-files",
    title: "Recent Files",
    covers: ["features/search/recent/RecentPopups.tsx", "overlay:search.recent"],
    async open(page) {
      await openDesktop(page);
      await page.evaluate((root) => {
        window.__ipc.handlers.recent_files = () =>
          ["README.md", "build.gradle.kts", "App.tsx"].map((name) => `${root}/${name}`);
      }, ROOT);
      await act(page, "navigate.recentFiles");
      await dialog(page, "Recent Files");
    },
  },
  {
    id: "bookmarks",
    title: "Bookmarks",
    covers: ["features/search/bookmarks/BookmarkPopups.tsx", "overlay:search.bookmarks"],
    async open(page) {
      await openWorkbench(page);
      const editor = await openFromTree(page, "build.gradle.kts");
      await editor.getByText("val order: Order = service.create(req)").first().click();
      await act(page, "navigate.toggleBookmark");
      await act(page, "navigate.showBookmarks");
      await expect(page.locator(FLOATING).last()).toBeVisible();
    },
  },
  {
    id: "run-anything",
    title: "Run Anything",
    covers: ["features/run-anything/RunAnything.tsx", "overlay:runAnything.popup"],
    async open(page) {
      await openWorkbench(page);
      await page.keyboard.press("Control");
      await page.keyboard.press("Control");
      await expect(page.locator(FLOATING).last()).toBeVisible();
    },
  },
];

const openedPopup = (what: "refactor" | "definition" | "documentation") => async (page: Page) => {
  await openWorkbench(page);
  await page.evaluate(async (what) => {
    const { openPopup } = await window.load("editor/lsp/popupStore.ts");
    const run = () => {};
    if (what === "refactor") {
      openPopup({
        kind: "list",
        title: "Refactor This",
        anchor: { x: 300, y: 140 },
        compact: true,
        numbered: true,
        items: [
          { id: "rename", label: "Rename…", shortcut: "Shift+F6", run },
          {
            id: "extractVariable",
            label: "Introduce Variable…",
            shortcut: "Ctrl+Alt+V",
            section: { id: "extract", label: "Extract/Introduce" },
            run,
          },
          { id: "inline", label: "Inline…", section: { id: "inline" }, run },
        ],
      });
    } else if (what === "definition") {
      openPopup({
        kind: "definition",
        anchor: { x: 320, y: 160 },
        targets: ["shipping", "billing"].map((group) => ({
          name: "formatTotal",
          firstLine: 2,
          location: {
            path: `/work/acme-api/src/${group}/totals.ts`,
            range: { start: { line: 2, col: 0 }, end: { line: 2, col: 11 } },
          },
          text: `export const formatTotal = "${group}";`,
          language: "typescript",
        })),
        index: 0,
        themeClasses: "",
        codeStyle: {},
      });
    } else {
      openPopup({
        kind: "doc",
        anchor: { x: 240, y: 180 },
        entries: [
          {
            markup: { kind: "plaintext", value: "total(order: Order): Money" },
            language: "TypeScript",
            externalUrl: null,
          },
        ],
        index: 0,
        themeClasses: "",
      });
    }
  }, what);
  await expect(page.locator(FLOATING).last()).toBeVisible();
};

const editor: PopupScreen[] = [
  { id: "refactor-this", title: "Refactor This", covers: ["editor/lsp/Popups.tsx"], open: openedPopup("refactor") },
  {
    id: "definition",
    title: "Quick Definition",
    covers: ["editor/lsp/FilePreviewPopup.tsx"],
    open: openedPopup("definition"),
  },
  {
    id: "documentation",
    title: "Quick Documentation",
    covers: ["overlay:editor-lsp.popups"],
    open: openedPopup("documentation"),
  },
  {
    id: "context-menu",
    title: "Context menu of the editor",
    covers: ["ui/Menu.tsx"],
    async open(page) {
      await openWorkbench(page);
      const pane = await openFromTree(page, "App.tsx");
      await pane.locator(".cm-line").first().click({ button: "right" });
      await anyMenu(page);
    },
  },
  {
    id: "tab-menu",
    title: "Context menu of a tab",
    covers: ["editor/core/view/EditorArea.tsx"],
    async open(page) {
      await openWorkbench(page);
      await openFromTree(page, "README.md");
      await page.getByRole("tab", { name: "README.md" }).click({ button: "right" });
      await anyMenu(page);
    },
  },
  {
    id: "line-separator",
    title: "Line Separator",
    covers: ["editor/core/view/StatusItems.tsx"],
    async open(page) {
      await openWorkbench(page);
      await openFromTree(page, "README.md");
      // The bar names the line ends only when they are not the usual ones.
      await act(page, "file.lineSeparators.crLf");
      await page.locator('[data-status-item="editor.lineEnding"] button').click();
      await menuOf(page, "Line Separator");
    },
  },
  {
    id: "select-in",
    title: "Select In",
    covers: [],
    async open(page) {
      await openWorkbench(page);
      const editor = await openFromTree(page, "settings.gradle.kts");
      // It opens beside what has the focus.
      await expect(editor.locator(".cm-content")).toBeFocused();
      await act(page, "navigate.selectIn");
      await menuOf(page, "Select In");
    },
  },
];

const ofWindow: PopupScreen[] = [
  {
    id: "project-tree-menu",
    title: "Context menu of the project tree",
    covers: ["features/project-tree/ProjectView.tsx"],
    async open(page) {
      await openWorkbench(page);
      await page.getByRole("treeitem", { name: "README.md", exact: true }).click({ button: "right" });
      await anyMenu(page);
    },
  },
  {
    id: "vcs-operations",
    title: "VCS Operations",
    covers: [],
    async open(page) {
      await openWorkbench(page);
      const pane = await openFromTree(page, "README.md");
      await pane.locator(".cm-content").focus();
      await act(page, "vcs.operations");
      await menuOf(page, "VCS Operations");
    },
  },
  {
    id: "branches",
    title: "Git Branches",
    covers: ["overlay:vcs.branches"],
    async open(page) {
      await openRepository(page);
      await page.evaluate(async () => {
        const { loadBranches, refreshNow } = await window.load("features/vcs/store.ts");
        await refreshNow();
        await loadBranches();
      });
      await act(page, "vcs.branches");
      await dialog(page, "Git Branches");
    },
  },
  {
    id: "background-tasks",
    title: "Background tasks",
    covers: ["workbench/StatusBar.tsx", "overlay:workbench.backgroundTasks"],
    async open(page) {
      await openWorkbench(page);
      const title = "Indexing acme-api";
      await page.evaluate(async (title) => {
        const { upsertTask } = await window.load("workbench/tasks.ts");
        upsertTask({ id: "refresh", title: "Refreshing project files", message: null, fraction: null, done: false });
        upsertTask({
          id: "index",
          title,
          message: "Reading 412 of 980 files",
          fraction: 0.42,
          done: false,
          cancel: () => {},
        });
      }, title);
      await page.getByRole("button", { name: `Background tasks: ${title}` }).click();
      await dialog(page, "In the Background");
    },
  },
  {
    id: "new-scratch-file",
    title: "New Scratch File",
    covers: ["features/scratch/ScratchChooser.tsx", "overlay:scratch.chooser"],
    async open(page) {
      await openWorkbench(page);
      await page.evaluate(async () => {
        const { setScratchBackend } = await window.load("features/scratch/scratches.ts");
        const { rememberLanguage } = await window.load("features/scratch/store.ts");
        setScratchBackend({
          scratchesDir: async () => "/sample/scratches",
          listNames: async () => [],
          createFile: async () => {},
          languages: async () => [
            { id: "java", name: "Java", ext: "java" },
            { id: "json", name: "JSON", ext: "json" },
            { id: "python", name: "Python", ext: "py" },
            { id: "sql", name: "SQL", ext: "sql" },
          ],
          open: async () => {},
        });
        rememberLanguage("json");
      });
      await act(page, "file.newScratchFile");
      await dialog(page, "New Scratch File");
    },
  },
  {
    id: "run-configurations",
    title: "Run/Debug Configurations",
    covers: ["features/run/ConfigChooser.tsx", "overlay:run.chooser"],
    async open(page) {
      await openWorkbench(page);
      await page.evaluate(async () => {
        const { useRun } = await window.load("features/run/store.ts");
        const configs = ["Orders API", "Orders worker", "All tests"].map((name, i) => ({
          id: `user:sample-${i}`,
          name,
          kind: "shell",
          command: "node",
          args: ["src/index.ts"],
          cwd: null,
          env: {},
          detected: false,
          isTest: i === 2,
          debugAdapter: null,
        }));
        useRun.setState({
          configs,
          selectedId: configs[0]!.id,
          chooserMode: "select",
          chooserOpen: true,
          loaded: true,
        });
      });
      await dialog(page, "Run/Debug Configurations");
    },
  },
];

export const popupScreens: Screen[] = [
  ...search.map(onPage("search-popups", "Search")),
  ...editor.map(onPage("editor-popups", "Editor popups")),
  ...ofWindow.map(onPage("window-popups", "Popups of the window")),
];
