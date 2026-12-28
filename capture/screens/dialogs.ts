/** Dialogs, each cut to itself. */
import type { Page } from "@playwright/test";
import { openFromTree } from "../../e2e/fixtures.ts";
import {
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

interface DialogScreen {
  id: string;
  title: string;
  /** What it is called to a screen reader; says that the right one is open. */
  name: string | RegExp;
  covers: string[];
  start?: (page: Page) => Promise<void>;
  show: (page: Page) => Promise<void>;
  states?: ScreenState[];
}

const inRow =
  (page: string, row: string) =>
  ({ id, title, name, covers, start = openWorkbench, show, states = [] }: DialogScreen): Screen => ({
    id: `${page}/${id}`,
    group: "dialogs",
    page: row,
    title,
    size: WINDOW,
    part: FLOATING,
    covers: covers.map((file) => (file.includes(":") ? file : `file:src/${file}`)),
    async open(at) {
      await start(at);
      await show(at);
      await dialog(at, name);
    },
    states: [USUAL, ...states],
  });

const git: DialogScreen[] = [
  {
    id: "merge",
    title: "Merge",
    name: /Merge into/,
    covers: ["features/vcs/gitMenuDialogs.tsx"],
    show: (page) => act(page, "vcs.merge"),
  },
  { id: "rebase", title: "Rebase", name: /^Rebase/, covers: [], show: (page) => act(page, "vcs.rebase") },
  { id: "pull", title: "Pull", name: "Pull to main", covers: [], show: (page) => act(page, "vcs.pull") },
  {
    id: "reset",
    title: "Reset HEAD",
    name: "Git Reset",
    covers: ["features/vcs/operations.tsx"],
    show: (page) => act(page, "vcs.resetHead"),
  },
  {
    id: "tag",
    title: "New Tag",
    name: "Tag",
    covers: [],
    show: (page) => act(page, "vcs.newTag"),
    states: [
      {
        id: "taken",
        title: "The name is taken",
        do: (page) => page.getByRole("textbox", { name: "Tag name:", exact: true }).fill("v1.0"),
      },
    ],
  },
  {
    id: "stash",
    title: "Stash",
    name: "Stash",
    covers: ["features/vcs/changeOps.tsx"],
    show: (page) => act(page, "vcs.stash"),
    states: [
      {
        id: "filled",
        title: "With a message",
        do: (page) => page.getByRole("textbox", { name: "Message", exact: true }).fill("Set aside the weekly totals"),
      },
    ],
  },
  {
    id: "unstash",
    title: "Unstash Changes",
    name: "Unstash Changes",
    covers: [],
    show: (page) => act(page, "vcs.unstash"),
  },
  {
    id: "rollback",
    title: "Rollback Changes",
    name: "Rollback Changes",
    covers: [],
    show: (page) => act(page, "vcs.rollback", [ROOT]),
  },
  {
    id: "new-worktree",
    title: "New Worktree",
    name: "New Worktree",
    covers: ["features/vcs/NewWorktreeDialog.tsx"],
    show: (page) => act(page, "vcs.newWorktree"),
  },
  {
    id: "new-changelist",
    title: "New Changelist",
    name: "New Changelist",
    covers: ["features/vcs/changelistsUi.tsx"],
    async show(page) {
      await page.evaluate(async () => {
        const { initialChangelists, useChangelists } = await window.load("features/vcs/changelists.ts");
        useChangelists.setState({ state: initialChangelists(), loaded: true });
      });
      await act(page, "vcs.changelist.new");
    },
    states: [
      {
        id: "filled",
        title: "With a name",
        do: (page) => page.getByRole("textbox", { name: "Name:", exact: true }).fill("Review inbox"),
      },
    ],
  },
  {
    id: "new-branch",
    title: "Create New Branch",
    name: "Create New Branch",
    covers: ["features/vcs/BranchWidget.tsx"],
    async show(page) {
      await page.evaluate(async () => {
        const { loadBranches, refreshNow } = await window.load("features/vcs/store.ts");
        await refreshNow();
        await loadBranches();
      });
      await act(page, "vcs.newBranch");
    },
  },
];

const analysis: DialogScreen[] = [
  {
    id: "inspect-code",
    title: "Inspect Code",
    name: "Specify Inspection Scope",
    covers: ["features/analysis/AnalysisDialogs.tsx", "overlay:analysis.dialogs"],
    show: (page) => act(page, "analyze.inspectCode"),
  },
  {
    id: "code-cleanup",
    title: "Code Cleanup",
    name: "Run Code Cleanup",
    covers: [],
    show: (page) => act(page, "code.cleanup"),
  },
  {
    id: "locate-duplicates",
    title: "Locate Duplicates",
    name: "Locate Duplicates",
    covers: [],
    show: (page) => act(page, "analyze.locateDuplicates"),
  },
  {
    id: "structural-search",
    title: "Structural Search",
    name: "Structural Search",
    covers: [],
    show: (page) => act(page, "find.structural"),
  },
  {
    id: "structural-replace",
    title: "Structural Replace",
    name: "Structural Replace",
    covers: [],
    show: (page) => act(page, "find.replaceStructural"),
  },
  {
    id: "reformat-code",
    title: "Reformat Code",
    name: "Reformat Code",
    covers: [],
    show: (page) => act(page, "code.reformatFiles", { directories: [`${ROOT}/src`] }),
  },
  {
    id: "reformat-file",
    title: "Reformat File",
    name: /Reformat File/,
    covers: [],
    async show(page) {
      const editor = await openFromTree(page, "build.gradle.kts");
      await editor.locator(".cm-line").first().click();
      await act(page, "code.reformatDialog");
    },
  },
  {
    id: "stack-trace",
    title: "Analyze Stack Trace",
    name: /Stack Trace/,
    covers: ["features/run/stackTrace.tsx", "overlay:run.stackTraceDialog"],
    start: openDesktop,
    async show(page) {
      await page.evaluate(() => {
        window.__ipc.handlers.clipboard_text = () =>
          "java.lang.IllegalStateException: The order has no lines\n" +
          "\tat com.example.Orders.total(Orders.java:41)\n" +
          "\tat com.example.Orders.main(Orders.java:12)";
      });
      await act(page, "analyze.stackTrace");
    },
  },
];

const run: DialogScreen[] = [
  {
    id: "breakpoints",
    title: "Breakpoints",
    name: "Breakpoints",
    covers: ["features/debugger/ui/Overlays.tsx"],
    async show(page) {
      await page.evaluate(async (root) => {
        const { addBreakpoint } = await window.load("features/debugger/breakpoints/store.ts");
        addBreakpoint(`${root}/Orders.java`, 40, { condition: "amount > 100" });
        addBreakpoint(`${root}/Receipt.java`, 4);
      }, ROOT);
      await act(page, "debug.viewBreakpoints");
    },
  },
  {
    id: "attach-to-process",
    title: "Attach to Process",
    name: "Attach to process",
    covers: [],
    start: openDesktop,
    async show(page) {
      await page.evaluate(() => {
        window.__ipc.handlers.debug_attachable_processes = () => [
          {
            pid: 4100,
            name: "java",
            commandLine: "java -jar /sample/orders.jar",
            kind: "java",
            adapter: "java",
            host: "localhost",
            port: 5005,
          },
          {
            pid: 4201,
            name: "node",
            commandLine: "node /sample/orders-worker.js --stage totals",
            kind: "node",
            adapter: "js-debug",
            host: "localhost",
            port: 9230,
          },
        ];
      });
      await act(page, "debug.attachToProcess");
    },
    states: [
      {
        id: "no-match",
        title: "Nothing matches",
        do: (page) => page.getByRole("textbox", { name: "Filter processes" }).fill("ruby"),
      },
    ],
  },
];

const data: DialogScreen[] = [
  {
    id: "new-source",
    title: "New Data Source",
    name: "New Data Source",
    covers: ["features/database/SourceDialog.tsx"],
    show: (page) =>
      page.evaluate(async () => {
        const { openSourceDialog } = await window.load("features/database/store.ts");
        openSourceDialog(null, { name: "Orders", driver: "postgres", host: "localhost" });
      }),
    states: [{ id: "ssh", title: "SSH and SSL", do: (page) => page.getByRole("tab", { name: "SSH/SSL" }).click() }],
  },
  ...(["password", "sshSecret", "params"] as const).map((kind): DialogScreen => ({
    id: { password: "password", sshSecret: "ssh-secret", params: "parameters" }[kind],
    title: { password: "Password", sshSecret: "SSH password", params: "Query parameters" }[kind],
    name: /./,
    covers:
      kind === "params"
        ? ["features/database/DataDialogs.tsx"]
        : ["features/database/Dialogs.tsx", "overlay:database.dialogs"],
    show: (page) =>
      page.evaluate(async (kind) => {
        const { openDialog } = await window.load("features/database/store.ts");
        const source = {
          id: "orders",
          name: "Orders",
          driver: "postgres",
          user: "orders",
          ssh: { enabled: true, host: "bastion.example.com", auth: "password" },
        };
        const resolve = () => {};
        if (kind === "params") openDialog({ kind, names: ["customer", "since"], resolve });
        else if (kind === "sshSecret")
          openDialog({ kind, source, prompt: "SSH password for bastion.example.com", resolve });
        else openDialog({ kind, source, resolve });
      }, kind),
  })),
];

const general: DialogScreen[] = [
  {
    id: "settings",
    title: "Settings",
    name: "Settings",
    covers: [
      "features/settings/dialog/SettingsDialog.tsx",
      "features/settings/dialog/LazySettingsDialog.tsx",
      "overlay:settings.dialog",
    ],
    show: (page) => act(page, "file.settings"),
  },
  {
    id: "about",
    title: "About",
    name: "About OpenIDEA",
    covers: ["features/app/AboutDialog.tsx", "overlay:app.about"],
    show: (page) => act(page, "app.about"),
  },
  {
    id: "invalidate-caches",
    title: "Invalidate Caches",
    name: /Invalidate Caches/,
    covers: ["features/app/InvalidateCaches.tsx", "overlay:app.invalidateCaches"],
    show: (page) => act(page, "file.invalidateCaches"),
  },
  {
    id: "customize-toolbar",
    title: "Customize Main Toolbar",
    name: "Customize Main Toolbar",
    covers: ["workbench/MainToolbarDialog.tsx", "overlay:workbench.customizeToolbar"],
    show: (page) => act(page, "toolbar.customize"),
  },
  {
    id: "macros",
    title: "Edit Macros",
    name: /Macros/,
    covers: ["features/macros/MacrosDialog.tsx", "overlay:macros.dialogs"],
    async show(page) {
      await page.evaluate(async () => {
        const { saveMacro } = await window.load("features/macros/model.ts");
        saveMacro("Close the line", [
          { kind: "key", key: "End" },
          { kind: "text", text: ";" },
        ]);
      });
      await act(page, "macro.edit");
    },
  },
  {
    id: "go-to-line",
    title: "Go to Line",
    name: "Go to Line:Column",
    covers: ["editor/core/view/GotoLineDialog.tsx", "overlay:editor.gotoLine"],
    async show(page) {
      await openFromTree(page, "README.md");
      await act(page, "navigate.gotoLine");
    },
  },
  {
    id: "paste-history",
    title: "Paste from History",
    name: "Choose Content to Paste",
    covers: ["editor/core/view/PasteHistoryDialog.tsx", "overlay:editor.pasteHistory"],
    async show(page) {
      const editor = await openFromTree(page, "App.tsx");
      await editor.locator(".cm-content").focus();
      await page.evaluate(async () => {
        const { recordClipboard } = await window.load("editor/core/clipboardHistory.ts");
        recordClipboard("const older = 2;");
        recordClipboard("const newest = 1;\n// the second line");
      });
      await page.keyboard.press("Meta+Shift+v");
    },
  },
  {
    id: "project-structure",
    title: "Project Structure",
    name: "Project Structure",
    covers: ["overlay:settings.projectStructure"],
    show: (page) => act(page, "file.projectStructure", "modules"),
  },
  ...(
    [
      [
        "question",
        "Question",
        { title: "Delete Order", message: "Delete ORD-123? This cannot be undone.", ok: "Delete" },
      ],
      ["error", "Error", null],
    ] as const
  ).map(([id, title, question]): DialogScreen => ({
    id,
    title,
    name: /./,
    covers: ["workbench/messages.tsx"],
    show: (page) =>
      page.evaluate(async (question) => {
        const { confirm, showError } = await window.load("workbench/messages.tsx");
        if (question) void confirm(question);
        else void showError("Cannot save the order", "The file orders.json was changed on disk.");
      }, question),
  })),
  {
    id: "text-input",
    title: "Text input",
    name: /./,
    covers: ["workbench/inputDialogs.tsx"],
    show: (page) =>
      page.evaluate(async () => {
        const { promptInput } = await window.load("workbench/inputDialogs.tsx");
        void promptInput({ title: "Rename Order", label: "Name:", initial: "ORD-123" });
      }),
  },
];

export const dialogScreens: Screen[] = [
  ...git.map((one) => ({ start: openRepository, ...one })).map(inRow("git-dialogs", "Git dialogs")),
  ...analysis.map(inRow("analysis-dialogs", "Analysis dialogs")),
  ...run.map(inRow("run-dialogs", "Run and debug dialogs")),
  ...data.map(inRow("database-dialogs", "Database dialogs")),
  ...general.map(inRow("general-dialogs", "General dialogs")),
  {
    id: "general-dialogs/new-project",
    group: "dialogs",
    page: "General dialogs",
    title: "New Project",
    size: WINDOW,
    part: FLOATING,
    covers: ["file:src/features/app/NewProject.tsx", "overlay:app.newProject"],
    async open(page) {
      // The workbench it is opened from needs more room than the narrow one.
      const size = page.viewportSize()!;
      await page.setViewportSize(WINDOW);
      await openDesktop(page);
      await page.setViewportSize(size);
      await page.evaluate(() => {
        const generator = (id: string, name: string, group: string, icon: string, order: number) => ({
          id,
          name,
          group,
          icon,
          order,
          description: "",
          git: true,
          directory: null,
          dynamic: false,
          platforms: [],
          section: "",
          namePattern: null,
          fields: [],
        });
        Object.assign(window.__ipc.handlers, {
          scaffold_catalog: () => [
            generator("empty", "Empty Project", "Project", "folder", 1),
            generator("java", "Java", "Java", "project-java", 2),
            generator("vite", "Vite", "JavaScript", "folder", 3),
          ],
          scaffold_requirements: () => [],
          scaffold_target_taken: () => false,
          sdk_detect: () => [],
        });
      });
      await act(page, "file.newProject", { generator: "java" });
      await dialog(page, "New Project");
    },
    states: [USUAL, { id: "narrow", title: "Narrow", size: { width: 490, height: 570 } }],
  },
];
