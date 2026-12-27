import type { Page } from "@playwright/test";
import { expect, ipcCalls, stubDesktop, test } from "./fixtures";

/** The ways to a project, clicked and typed through: Welcome, the project dropdown and New Project. */
const HOME = "/Users/noor";
const FIELD = "Find a project, paste a URL, or say what to build";

/** Three made-up projects; `orders` has a question of its factory whose second answer needs its window. */
async function desktop(page: Page, { projects = 3, trusted = true } = {}) {
  await stubDesktop(page);
  await page.evaluate(
    ({ home, projects, trusted }) => {
      const h = window.__ipc.handlers;
      const names = ["orders", "billing", "price-list"].slice(0, projects);
      h["plugin:path|resolve_directory"] = () => home;
      h.recent_projects = () =>
        names.map((name, i) => ({ path: `${home}/dev/${name}`, name, openedAtMs: 9 - i, branch: "main" }));
      h.recent_project_groups = () => [];
      h.window_open_projects = () => [];
      h.window_open_project = () => ({ kind: "current" });
      h.factory_projects = () => [];
      h.factory_kinds = () => [];
      h.project_trust_status = ({ path }) => ({ root: path, trusted, decided: trusted });
      h.project_front = ({ path }) => ({
        files: [],
        isRepository: true,
        changes: { total: 0, files: [] },
        commits: [],
        problems: [],
        factory: !(path as string).endsWith("orders")
          ? null
          : {
              paused: false,
              running: 0,
              needsYou: 1,
              work: [],
              doneSince: null,
              question: {
                id: "d1",
                revision: 1,
                task: 7,
                by: "Lead",
                question: "Should cancelled orders stay in the list?",
                options: [
                  { id: "keep", label: "Keep them", detail: null, recommended: true },
                  { id: "other", label: "Something else", detail: null, recommended: false },
                ],
                inWindow: ["other"],
              },
            },
      });
      const generator = (id: string, name: string) => ({
        id,
        name,
        group: name,
        icon: "folder",
        order: 1,
        description: "",
        git: true,
        directory: null,
        dynamic: false,
        platforms: [],
        section: "",
        namePattern: null,
        fields: [],
      });
      h.scaffold_catalog = () => [generator("empty", "Empty Project"), generator("vite", "Vite")];
      h.scaffold_requirements = () => [];
      h.scaffold_target_taken = () => false;
    },
    { home: HOME, projects, trusted },
  );
}

async function welcome(page: Page, options?: Parameters<typeof desktop>[1]) {
  await desktop(page, options);
  await page.evaluate(async () => {
    const path = "/src/platform/project.ts";
    const { useProject } = await import(/* @vite-ignore */ path);
    useProject.setState({ project: null, lightEdit: false });
  });
  const side = page.getByRole("region", { name: "Projects", exact: true });
  return {
    field: side.getByRole("textbox", { name: FIELD }),
    rows: side.getByRole("option"),
    details: page.getByRole("region", { name: "Details" }),
  };
}

const newProject = (page: Page, request: Record<string, string>) =>
  page.evaluate(async (args) => {
    const path = "/src/platform/actions.ts";
    const { executeAction } = await import(/* @vite-ignore */ path);
    await executeAction("file.newProject", args);
  }, request);

const opened = async (page: Page) => (await ipcCalls(page, "open_project")).map((c) => (c as { path: string }).path);

test("a click on Welcome highlights a project, and Enter in the field opens it", async ({ workbench: page }) => {
  const { field, rows, details } = await welcome(page);
  await rows.nth(2).click();
  await expect(details.getByRole("heading", { level: 2 })).toHaveText("price-list");
  await expect(field).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(details.getByRole("heading", { level: 2 })).toHaveText("billing");
  expect(await opened(page)).toEqual([]);
  await page.keyboard.press("Enter");
  await expect.poll(() => opened(page)).toEqual([`${HOME}/dev/billing`]);
});

test("an answer that needs the project's window opens the project", async ({ workbench: page }) => {
  const { details } = await welcome(page);
  await details.getByRole("button", { name: "Something else" }).click();
  await expect.poll(() => opened(page)).toEqual([`${HOME}/dev/orders`]);
  expect(await ipcCalls(page, "project_factory_act")).toEqual([]);
});

test("a project that is not trusted shows its question and takes no answer on Welcome", async ({ workbench: page }) => {
  const { details } = await welcome(page, { trusted: false });
  const question = details.getByRole("region", { name: "Needs you" });
  await expect(question.getByRole("button", { name: "Open to Answer" })).toBeVisible();
  await expect(question).toContainText("Should cancelled orders stay in the list?");
  await expect(question.getByRole("button", { name: "Keep them" })).toHaveCount(0);
});

test("New Project on Welcome opens on what to build, and a sentence typed there goes into it", async ({
  workbench: page,
}) => {
  const { field, details } = await welcome(page, { projects: 0 });
  // With no project yet the list has the window to itself: New Project is the way to start one.
  await expect(details).toHaveCount(0);
  await page.getByRole("button", { name: "New Project", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New Project" });
  const kinds = dialog.getByRole("listbox", { name: "Generators" });
  await expect(kinds.getByRole("option", { name: "Say what you want built" })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByRole("textbox", { name: "What do you want built?" })).toBeFocused();
  // The templates Welcome used to show are in its list, once each.
  await expect(kinds.getByRole("option", { name: "Vite" })).toHaveCount(1);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();

  await field.fill("A page that lists open orders");
  await expect(details.getByRole("heading", { name: "New Factory Project" })).toBeVisible();
  await field.press("Enter");
  await expect(kinds.getByRole("option", { name: "Say what you want built" })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByRole("textbox", { name: "What do you want built?" })).toHaveValue(
    "A page that lists open orders",
  );
  await expect(dialog.getByRole("textbox", { name: "Name:" })).toHaveValue("lists-open-page");
});

test("the project dropdown filters while typing and hands an address to New Project", async ({ workbench: page }) => {
  await desktop(page);
  await page.getByRole("button", { name: "acme-api", exact: true }).click();
  const popup = page.getByRole("dialog", { name: "Projects" });
  await expect(popup.getByRole("option")).toHaveCount(3);
  await page.keyboard.type("bill");
  await expect(popup.getByRole("option")).toHaveCount(1);
  await popup.getByRole("textbox").fill("https://example.test/noor/orders.git");
  await expect(popup.getByRole("option")).toHaveText(/Clone Repository/);
  await page.keyboard.press("Enter");
  await expect(popup).toBeHidden();
  const dialog = page.getByRole("dialog", { name: "New Project" });
  await expect(dialog.getByRole("option", { name: "Repository URL" })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByRole("textbox", { name: "URL:" })).toHaveValue("https://example.test/noor/orders.git");
});

test("Clone, Remote Development and New Factory Project open New Project on their kind", async ({
  workbench: page,
}) => {
  await desktop(page);
  const dialog = page.getByRole("dialog", { name: "New Project" });
  for (const [action, kind] of [
    ["vcs.clone", "Repository URL"],
    ["remote.connect", "SSH"],
    ["factory.setup.new", "Say what you want built"],
  ]) {
    await page.evaluate(async (id) => {
      const path = "/src/platform/actions.ts";
      const { executeAction } = await import(/* @vite-ignore */ path);
      await executeAction(id);
    }, action!);
    await expect(dialog.getByRole("option", { name: kind, exact: true })).toHaveAttribute("aria-selected", "true");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toBeHidden();
  }
});

test("New Project starts in the text, goes on with Tab, and names the folder until the person does", async ({
  workbench: page,
}) => {
  await desktop(page);
  await newProject(page, { kind: "factory" });
  const dialog = page.getByRole("dialog", { name: "New Project" });
  const text = dialog.getByRole("textbox", { name: "What do you want built?" });
  const name = dialog.getByRole("textbox", { name: "Name:" });
  await expect(text).toBeFocused();
  await page.keyboard.type("A simple platformer game");
  await expect(name).toHaveValue("platformer-game");
  for (const next of [
    dialog.getByRole("button", { name: "Kind" }),
    name,
    dialog.getByRole("textbox", { name: "Location:" }),
    dialog.getByRole("button", { name: "Browse…" }),
    dialog.getByRole("button", { name: "Cancel", exact: true }),
    dialog.getByRole("button", { name: "Continue" }),
  ]) {
    await page.keyboard.press("Tab");
    await expect(next).toBeFocused();
  }
  await name.fill("fox");
  await text.fill("A simple platformer game with a fox");
  await expect(name).toHaveValue("fox");
  // Given up with Escape, the suggested name is back; the window stays.
  await name.fill("");
  await text.focus();
  await expect(name).toHaveValue("platformer-game-fox");
});

test("each step of a new project shows that it works, what failed, and goes on from there", async ({
  workbench: page,
}) => {
  // Without a project open there is no question which window it goes to.
  await welcome(page);
  await page.evaluate((home) => {
    const h = window.__ipc.handlers;
    const w = window as unknown as { step: { ok(): void; fail(message: string): void } };
    /** Holds a command until the test lets it go. */
    const held = (value: unknown) => () =>
      new Promise((ok, fail) => {
        w.step = { ok: () => ok(value), fail: (message) => fail({ kind: "io", message }) };
      });
    h.scaffold_create = held(`${home}/orders-page`);
    // The folder is there once its repository is made.
    h.scaffold_target_taken = () => window.__ipc.calls.some((c) => c.cmd === "factory_new_repository");
    const repository = held(null);
    // Asked again before the folder is opened again: it is there by then, and answers at once.
    h.factory_new_repository = () =>
      window.__ipc.calls.filter((c) => c.cmd === "factory_new_repository").length > 2 ? null : repository();
    h.open_project = held(null);
  }, HOME);
  const answer = (message?: string) =>
    page.evaluate((m) => {
      const { step } = window as unknown as { step: { ok(): void; fail(message: string): void } };
      if (m) step.fail(m);
      else step.ok();
    }, message);
  await newProject(page, { kind: "factory", text: "An orders page" });
  const dialog = page.getByRole("dialog", { name: "New Project" });
  await dialog.getByRole("textbox", { name: "Location:" }).fill(HOME);

  const again = dialog.getByRole("button", { name: "Try Again" });
  const steps: [note: string, command: string, error: string, says: RegExp][] = [
    ["Making the folder…", "scaffold_create", "disk full", /The folder could not be made/],
    ["Making the Git repository…", "factory_new_repository", "git executable not found", /Git is not installed/],
    ["Opening the project…", "open_project", "gone", /could not be opened/],
  ];
  await dialog.getByRole("button", { name: "Continue" }).click();
  for (const [note, command, error, says] of steps) {
    await expect(dialog.getByText(note)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Creating…" })).toBeVisible();
    await expect.poll(async () => (await ipcCalls(page, command)).length).toBe(1);
    await answer(error);
    await expect(dialog.getByRole("alert")).toHaveText(says);
    await expect(dialog.getByRole("textbox", { name: "What do you want built?" })).toHaveValue("An orders page");
    await again.click();
    await expect.poll(async () => (await ipcCalls(page, command)).length).toBe(2);
    await answer();
  }
  // What was made is not made again.
  expect(await ipcCalls(page, "scaffold_create")).toHaveLength(2);
});

test("a Lead that could not start is tried again in the open project", async ({ page }) => {
  await page.goto("/?factory=NewProjectNotStarted");
  const dialog = page.getByRole("dialog", { name: "New Project" });
  await expect(dialog.getByRole("alert")).toHaveText("The project is open, but the Lead could not start. Try again.");
  // It is open already: no other kind and no other folder.
  await expect(dialog.getByRole("listbox")).toHaveCount(0);
  await expect(dialog.getByRole("textbox", { name: "Location:" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Try Again" })).toBeEnabled();
});
