/** What an editor tab can show, cut to the editor area. */
import type { Page } from "@playwright/test";
import { openFromTree, stubDesktop } from "../../e2e/fixtures.ts";
import {
  expect,
  act,
  openDesktop,
  openRepository,
  openWorkbench,
  ROOT,
  USUAL,
  WINDOW,
  type Screen,
  type ScreenState,
} from "./screen.ts";

const AREA = "[data-editor-area]";

const editor = (
  id: string,
  title: string,
  kinds: string[],
  open: (page: Page) => Promise<void>,
  states: ScreenState[] = [],
): Screen => ({
  id: `editors/${id}`,
  group: "editors",
  page: "Editors",
  title,
  size: WINDOW,
  part: AREA,
  covers: kinds.map((kind) => `editorKind:${kind}`),
  open,
  states: [USUAL, ...states],
});

const BEFORE = `export function total(order: Order) {
  let sum = 0;
  for (const line of order.lines) {
    sum += line.price * line.count;
  }
  return sum;
}
`;
const AFTER = `export function total(order: Order): Money {
  const sum = order.lines.reduce((all, line) => all + line.price * line.count, 0);
  return round(sum, order.currency);
}
`;

/** 128 × 96, black. */
const PICTURE =
  "iVBORw0KGgoAAAANSUhEUgAAAIAAAABgCAYAAADVenpJAAAAtklEQVR42u3SQREAAAyDMPyb3oQ0jxjgqDqmiWAADIABMAAGwAAYAANgAAyAATAABsAAGAADYAAMgAEwAAbAABgAA2AADIABMAAGwAAYAANgAAyAATAABsAAGAADYAAMgAEwAAbAABgAA2AADIABMAAGwAAYAANgAAyAATAABsAAGAADYAAMgAEwAAbAABgAA2AADIABMAAGwAAYAANgAAyAATAABkAEA2AADIABMAAGwAAYgAUPjHPSwnYk55QAAAAASUVORK5CYII=";

async function openTable(page: Page, rows: number) {
  await openDesktop(page);
  await page.evaluate(async (count) => {
    const { useDatabase } = await window.load("features/database/store.ts");
    const { tableInput } = await window.load("features/database/tableInput.ts");
    const { editorService } = await window.load("workbench/contributions.ts");
    const names = ["id", "name", "city", "since"];
    const people = ["Noor Bakr", "Ida Holm"];
    const result = {
      statement: "",
      columns: names.map((name) => ({ name, typeName: "TEXT" })),
      rows: Array.from({ length: count }, (_, i) => [
        String(i + 1),
        people[i % 2],
        i % 3 ? "Oslo" : "Rotterdam",
        `2026-01-${10 + i}`,
      ]),
      affected: null,
      hasMore: false,
      elapsedMs: 4,
      executionMs: 2,
      truncated: [],
    };
    const details = {
      columns: names.map((name) => ({
        name,
        dataType: "text",
        nullable: true,
        default: null,
        primaryKey: name === "id",
      })),
      indexes: [],
      foreignKeys: [],
      triggers: [],
    };
    Object.assign(window.__ipc.handlers, {
      db_table_page: () => ({ result, details, offset: 0 }),
      cancel_request: () => null,
    });
    useDatabase.setState({
      loaded: true,
      sources: [{ id: "shop", name: "Shop", driver: "postgres", readOnly: false }],
    });
    await editorService().openInput(tableInput("shop", "public", "customer"), { focus: true });
  }, rows);
  await expect(page.getByRole("grid", { name: "customer data", exact: true })).toBeVisible();
}

export const editorScreens: Screen[] = [
  editor("code", "Code", [], async (page) => {
    await openWorkbench(page);
    await openFromTree(page, "App.tsx");
  }),
  editor("empty", "Nothing open", [], openWorkbench),
  editor("diff", "Diff", ["diff"], async (page) => {
    await openWorkbench(page);
    await page.evaluate(() => {
      const options = {
        mode: "split",
        ignore: "none",
        highlight: "words",
        collapse: false,
        alignChanges: true,
        syncScroll: true,
      };
      localStorage.setItem("openidea.vcs.diffOptions", JSON.stringify(options));
    });
    await act(page, "diff.compareTexts", {
      path: "src/total.ts",
      title: "total.ts",
      left: { text: BEFORE, label: "HEAD" },
      right: { text: AFTER, label: "Working tree" },
    });
    await expect(page.locator(`${AREA} .cm-content`).last()).toContainText("round(sum");
  }),
  editor("directories", "Compare Directories", ["directoryCompare"], async (page) => {
    await openDesktop(page);
    await page.evaluate(() => {
      const entry = {
        leftKind: "file",
        rightKind: "file",
        status: "different",
        leftSize: 120,
        rightSize: 144,
        leftModified: Date.UTC(2026, 0, 8, 12),
        rightModified: Date.UTC(2026, 0, 9, 12),
      };
      Object.assign(window.__ipc.handlers, {
        fs_entry_kind: ({ path }: { path: string }) => (path.endsWith(".txt") ? "file" : "dir"),
        cancel_request: () => null,
        fs_read_text: () => "",
        fs_compare_directories: () => [
          { ...entry, path: "orders.txt" },
          { ...entry, path: "customers.txt", rightKind: null, rightSize: null, status: "leftOnly" },
          { ...entry, path: "totals.txt", status: "equal" },
        ],
      });
    });
    await act(page, "diff.compareDirectories", [`${ROOT}/source`, `${ROOT}/target`]);
    await expect(page.getByRole("grid", { name: "Compared files" })).toBeVisible();
  }),
  editor("picture", "Picture", ["image"], async (page) => {
    await openDesktop(page);
    await page.evaluate(
      async ({ path, data }) => {
        window.__ipc.handlers.fs_read_image = () => `data:image/png;base64,${data}`;
        window.__ipc.handlers.fs_probe = () => ({ size: 4096, binary: false, tooLarge: false });
        const { editorService } = await window.load("workbench/contributions.ts");
        await editorService().openFile(path);
      },
      { path: `${ROOT}/status.png`, data: PICTURE },
    );
    await expect(page.getByRole("toolbar", { name: "Image viewer", exact: true })).toBeVisible();
  }),
  editor("large-table-file", "A CSV file too large to edit", ["csv-preview"], async (page) => {
    await openDesktop(page);
    await page.evaluate(
      async ({ path, text }) => {
        const total = 600 * 1024 * 1024;
        window.__ipc.handlers.fs_probe = () => ({ size: total, binary: false, tooLarge: true });
        window.__ipc.handlers.fs_read_range = ({ offset }) => ({ offset, data: offset ? "" : btoa(text), total });
        const { editorService } = await window.load("workbench/contributions.ts");
        await editorService().openFile(path);
      },
      {
        path: `${ROOT}/orders-export.csv`,
        text: [
          "id,customer,city,amount,status",
          ...Array.from({ length: 40 }, (_, i) => `${1001 + i},Customer ${i + 1},Oslo,125.00,paid`),
          "",
        ].join("\n"),
      },
    );
    await expect(page.getByRole("grid", { name: "Table view of the file" })).toBeVisible();
  }),
  editor("notebook", "Notebook", ["notebook"], async (page) => {
    await openDesktop(page);
    await page.evaluate(async (path) => {
      const cell = (id: string, cellType: string, source: string, executionCount: number | null = null) => ({
        id,
        cellType,
        source,
        metadata: {},
        attachments: {},
        executionCount,
        outputs: [],
      });
      const book = {
        id: "totals",
        path,
        version: 1,
        dirty: false,
        nbformat: 4,
        nbformatMinor: 5,
        metadata: {},
        canUndo: false,
        canRedo: false,
        cells: [
          cell("notes", "markdown", "## Totals of the week"),
          cell("load", "code", "orders = [12, 30, 8]", 1),
          cell("total", "code", "sum(orders)"),
        ],
      };
      Object.assign(window.__ipc.handlers, {
        notebook_open: () => structuredClone(book),
        notebook_get: () => structuredClone(book),
        notebook_cell_docs: () => [],
        sdk_detect: () => [],
        sdk_python_effective: () => null,
        jupyter_servers: () => [],
        fs_probe: () => ({ size: 512, binary: false, tooLarge: false }),
      });
      const { editorService } = await window.load("workbench/contributions.ts");
      await editorService().openFile(path);
    }, `${ROOT}/totals.ipynb`);
    await expect(page.locator(AREA).getByText("Totals of the week")).toBeVisible();
  }),
  editor("query-workspace", "Query Workspace", ["db-workspace"], async (page) => {
    await openDesktop(page);
    await page.evaluate(async () => {
      const sources = ["accounts", "events"].map((id) => ({ id, name: id, driver: "postgres", readOnly: false }));
      const { useDatabase } = await window.load("features/database/store.ts");
      useDatabase.setState({ loaded: true, sources });
      Object.assign(window.__ipc.handlers, {
        db_sources: () => sources,
        db_connected: () => [],
        db_completion: () => ({ defaultSchema: "public", tables: [], foreignKeys: [] }),
        db_jdbc_drivers: () => [],
      });
    });
    await act(page, "db.queryWorkspace");
    await expect(page.getByRole("region", { name: "Query Workspace" })).toBeVisible();
  }),
  editor("table", "Table of a database", ["db-table"], (page) => openTable(page, 12)),
  editor("table-empty", "An empty table of a database", [], (page) => openTable(page, 0)),
  editor("local-history", "Local History", ["localHistory"], async (page) => {
    await openWorkbench(page);
    await openFromTree(page, "build.gradle.kts");
    await stubDesktop(page);
    const file = `${ROOT}/build.gradle.kts`;
    await page.evaluate((file) => {
      const at = Date.UTC(2026, 0, 15, 9, 40);
      const entries = [
        { id: "after", path: file, timestampMs: at, label: "Saved", size: 31, kind: "snapshot" },
        { id: "before", path: file, timestampMs: at - 1_800_000, label: "Original", size: 34, kind: "snapshot" },
      ];
      Object.assign(window.__ipc.handlers, {
        history_list_dir: () => ({ entries, deleted: [] }),
        history_content: ({ id }: { id: string }) => `val reportMode = "${id === "before" ? "summary" : "detailed"}"\n`,
        vcs_file_mode: () => null,
        fs_probe: () => ({ size: 32, binary: false, tooLarge: false }),
      });
    }, file);
    await act(page, "vcs.localHistory", file);
    await expect(page.getByRole("listbox", { name: "Revisions" }).getByRole("option", { name: /Saved/ })).toBeVisible();
  }),
  editor("branch-comparison", "Compare Branches", ["git-branch-comparison"], async (page) => {
    await openRepository(page);
    await page.evaluate(() => {
      const commit = (id: string, summary: string) => ({
        id: id.repeat(40),
        shortId: id.repeat(8),
        parents: ["0".repeat(40)],
        refs: [],
        summary,
        message: summary,
        author: "Noor Bakr",
        email: "noor@example.com",
        timeMs: Date.UTC(2026, 0, 14, 15),
      });
      Object.assign(window.__ipc.handlers, {
        vcs_log_refs: () => ({}),
        vcs_config_get: () => null,
        vcs_commit_files: () => [],
        vcs_diff_revisions: () => [{ path: "src/orders.ts", kind: "modified", oldPath: null }],
        vcs_log_details_batch: ({ revisions }: { revisions: string[] }) =>
          revisions.map(() => ({ message: "", containingBranches: [], signature: "N" })),
        vcs_log: ({ query }: { query: { ranges?: string[]; skip: number } }) =>
          query.skip
            ? []
            : query.ranges?.[0]?.startsWith("refs/heads/main..")
              ? [commit("c", "Add the weekly totals")]
              : [commit("b", "Round order lines before the sum")],
      });
    });
    await act(page, "vcs.log.compareBranches", {
      name: "feature/weekly-totals",
      rev: "refs/heads/feature/weekly-totals",
    });
    await expect(page.getByRole("tab", { name: /Compare main/ })).toBeVisible();
  }),
  editor("staged", "Staged version", ["git-staged"], async (page) => {
    await openRepository(page);
    const file = `${ROOT}/build.gradle.kts`;
    await page.evaluate(async () => {
      Object.assign(window.__ipc.handlers, {
        vcs_file_at: () => "val totals = false\n",
        vcs_staged_text: () => ({ text: "val totals = true\n", version: "one" }),
      });
      const { useProject } = await window.load("platform/project.ts");
      useProject.setState((s: { project: object; settings: object }) => ({
        project: { ...s.project, isGit: true },
        settings: { ...s.settings, files: { autoSave: false }, vcs: { git: { stagingArea: true } } },
      }));
      await (await window.load("features/vcs/store.ts")).refreshNow();
    });
    await act(page, "vcs.showStagedVersion", file);
    await expect(page.locator('.cm-content[aria-label="Staged version editor"]')).toContainText("val totals = true");
  }),
];
