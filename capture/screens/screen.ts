/** What a screen of the Built shelf is, and the few ways every recipe reaches one. */
import { expect as usual, type Locator, type Page } from "@playwright/test";
import { stubDesktop } from "../../e2e/fixtures.ts";
import type * as InPage from "../inpage.ts";

/** Several pages open at once, each from source: the usual five seconds are too few. */
export const expect = usual.configure({ timeout: 30_000 });

export interface Size {
  width: number;
  height: number;
}

export interface ScreenState {
  id: string;
  title: string;
  /** Of the window; the screen's own otherwise. */
  size?: Size;
  /** What the pointer rests on is part of the state. Otherwise the pointer is away. */
  pointer?: boolean;
  /** From a fresh page on which the screen was opened. */
  do?(page: Page): Promise<void>;
}

export interface Screen {
  /** Page and frame, `work-board/bar`. Proposals say it in `becomes`, so it never changes. */
  id: string;
  group: keyof typeof GROUPS;
  page: string;
  row?: string;
  title: string;
  caption?: string;
  /** Of the window. A drawing is as large as the part that is cut out of it. */
  size: Size;
  /** A selector of what is cut out; the last one shown counts. Without it the whole window. */
  part?: string;
  /** A dialog or popup in front of `part` is cut out instead, and the whole window when `part` is not there. */
  orPopup?: boolean;
  covers?: string[];
  /** The file under `src/` that makes it: the frame becomes a component entry. */
  component?: string;
  open(page: Page): Promise<void>;
  /** Once everything is loaded: puts right what depends on which part of the app came first. */
  rest?(page: Page): Promise<void>;
  states: ScreenState[];
}

declare global {
  interface Window {
    /** A module of the app by its path under `src/`. */
    // oxlint-disable-next-line typescript/no-explicit-any -- the module is known only where it is asked for
    load(path: string): Promise<any>;
    inpage: typeof InPage;
    /** What had the focus since the page began, the last one last. */
    hadFocus: Element[];
  }
}

export const WINDOW: Size = { width: 1400, height: 900 };
export const ROOT = "/dev/acme-api";
export const USUAL: ScreenState = { id: "usual", title: "Usual" };
/** Every popup, menu and dialog of the product is one of the two. */
export const FLOATING = "[data-popup], [role=dialog]";

export const GROUPS = {
  factory: "Software Factory",
  windows: "Windows",
  tools: "Tool Windows",
  editors: "Editor",
  dialogs: "Dialogs",
  popups: "Popups and Menus",
  settings: "Settings",
  parts: "Parts",
} as const;

/** The workbench on the sample project, as `e2e/fixtures.ts` starts it. */
export async function openWorkbench(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("tree", { name: "Project" })).toBeVisible();
  await expect(page.getByRole("treeitem", { name: /acme-api/ })).toBeVisible();
  // The start-up splash swallows raw mouse presses until it has faded out.
  await expect(page.locator("#splash")).toHaveCount(0);
}

/** Runs an action by its id. It is not waited for: a dialog's action ends with the dialog. */
export async function act(page: Page, id: string, arg?: unknown): Promise<void> {
  await page.evaluate(
    async ({ id, arg }) => {
      const { executeAction, getAction } = await window.load("platform/actions.ts");
      if (!getAction(id)) throw new Error(`there is no action "${id}"`);
      void executeAction(id, arg);
    },
    { id, arg },
  );
}

/** A dialog by its name, waited for. A popup with a role of its own is found the same way. */
export async function dialog(page: Page, name: string | RegExp): Promise<Locator> {
  const found = page.getByRole("dialog", { name, exact: typeof name === "string" });
  await expect(found).toBeVisible();
  return found;
}

/** The workbench as in the desktop app, with only the commands a screen needs. */
export async function openDesktop(page: Page): Promise<void> {
  await openWorkbench(page);
  await stubDesktop(page);
}

/** A repository on `main` for the Git dialogs; its commands answer from what is here. */
export async function openRepository(page: Page): Promise<void> {
  await openDesktop(page);
  await page.evaluate(async (root) => {
    const branch = {
      head: "main",
      headCommit: "a1234567",
      upstream: "origin/main",
      ahead: 1,
      behind: 2,
      operation: null,
    };
    const branchOf = (name: string, remote = false, current = false) => ({
      name,
      remote,
      current,
      upstream: null,
      ahead: 0,
      behind: 0,
      lastCommitMs: null,
      commit: "a1234567",
    });
    const status = [
      {
        path: `${root}/build.gradle.kts`,
        relPath: "build.gradle.kts",
        staged: null,
        unstaged: "modified",
        renamedFrom: null,
      },
      { path: `${root}/README.md`, relPath: "README.md", staged: null, unstaged: "modified", renamedFrom: null },
    ];
    Object.assign(window.__ipc.handlers, {
      vcs_operation: () => null,
      vcs_roots: () => [{ root, ...branch }],
      vcs_branch_info: () => branch,
      vcs_branches: () => [
        branchOf("main", false, true),
        branchOf("feature/weekly-totals"),
        branchOf("fix/order-rounding"),
        branchOf("origin/main", true),
        branchOf("origin/release", true),
      ],
      vcs_status: () => status,
      vcs_log: () => [],
      vcs_tags: () => ["v1.0"],
      vcs_remotes: () => [{ name: "origin", url: "https://example.com/acme/acme-api.git" }],
      vcs_stashes: () =>
        ["Update API totals", "Review cache changes"].map((message, index) => ({
          index,
          message,
          timeMs: null,
          id: `stash-${index}`,
          base: "a1234567",
        })),
      vcs_worktrees: () => [{ path: root, branch: "main", main: true, submodule: false }],
      vcs_worktree_include: () => ({ exists: true }),
      vcs_has_commit: () => true,
      vcs_merge_base: () => null,
      vcs_remote: () => new Promise(() => {}),
      vcs_changelists_save: () => null,
      cancel_request: () => null,
    });
    const { useVcs } = await window.load("features/vcs/store.ts");
    const { setContext } = await window.load("platform/context.ts");
    useVcs.setState({
      available: true,
      root,
      repo: root,
      roots: [root],
      branch,
      status,
      heads: { [root]: { head: "main", headCommit: "a1234567" } },
    });
    setContext("vcsAvailable", true);
  }, ROOT);
}

/** An id of the book from a name of the product: `agent-home` for `agent_Home`, `git-log` for `git.log`. */
export const idOf = (name: string): string =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64)
    .replace(/-$/, "");

/** `FactoryRules` as "Factory rules". */
export const wordsOf = (name: string): string => {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .split(/[\s._-]+/);
  return words.map((word, i) => (i ? word.toLowerCase() : word[0]!.toUpperCase() + word.slice(1))).join(" ");
};
