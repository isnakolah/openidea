import type { Page } from "@playwright/test";
import type { AgentEntry, AgentTask } from "../src/bindings";
import { agentList, expect, test } from "./fixtures";

const ROOT = "/dev/acme-api";
const HANDLER = `${ROOT}/src/todo-handler.ts`;
const STORE = `${ROOT}/src/todo-store.ts`;

const START = `import { todos } from "./todo-store";

export function create(title: string) {
  const todo = { id: crypto.randomUUID(), title };
  todos.set(todo.id, todo);
  return todo;
}
`;
const OLD = "  const todo = { id: crypto.randomUUID(), title };";
const NEW = `  const name = title.trim();
  if (exists(name)) throw new Error("There is already a todo with this title");
  const todo = { id: crypto.randomUUID(), title: name };`;
const STORE_TEXT = `export const todos = new Map<string, { id: string; title: string }>();\n`;
const STORE_NEW = `${STORE_TEXT}
export const exists = (title: string) => [...todos.values()].some((t) => t.title === title);
`;

const session = (id: string, title: string, over: Partial<AgentTask> = {}): AgentTask => ({
  id,
  title,
  provider: "claude",
  status: "ready",
  isolation: "local",
  toolProfile: "workbench",
  model: null,
  cwd: ROOT,
  branch: null,
  base: null,
  baseCommit: null,
  error: null,
  createdMs: 0,
  updatedMs: 0,
  config: [],
  commands: [],
  usage: null,
  queue: [],
  capabilities: {},
  ...over,
});

const user: AgentEntry = { type: "user", text: "Refuse a title that is taken.", attachments: [], steered: false };
const say = (text: string) => ({ type: "agent", text }) as AgentEntry;
const edit = (id: string, path: string, oldText: string, newText: string, added: number) =>
  ({
    type: "tool",
    id,
    title: `Edit ${path.split("/").at(-1)}`,
    kind: "edit",
    status: "completed",
    locations: [path],
    output: null,
    surface: "editor",
    diffs: [{ path, added, removed: oldText ? 1 : 0, oldText, newText }],
  }) as unknown as AgentEntry;

const first = [
  user,
  say("Refuses a title that is already taken. It looks the title up before it saves anything."),
  edit("e1", HANDLER, OLD, NEW, 3),
];
const second = [
  ...first,
  say("Adds the lookup the handler asks for. It compares the titles as they are stored."),
  edit("e2", STORE, STORE_TEXT, STORE_NEW, 2),
];

/** The workbench with a chat at work, and two others beside it in the list. Follow is off, as in every new window. */
async function start(page: Page, theme: "light" | "dark") {
  await page.evaluate(
    async ({ theme, tasks, files, user }) => {
      const load = (path: string) => import(/* @vite-ignore */ path);
      await (await load("/src/workbench/theme.ts")).setTheme(theme);
      const { docBackend } = await load("/src/editor/core/backend.ts");
      const texts = docBackend().files as Map<string, string>;
      for (const [path, text] of files) texts.set(path, text);
      const { commands } = await load("/src/platform/ipc.ts");
      const calls: unknown[] = [];
      Object.assign(window, { calls, texts });
      const ok = async () => ({ status: "ok", data: null });
      commands.fsReadText = async (path: string) =>
        texts.has(path) ? { status: "ok", data: texts.get(path) } : { status: "error", error: { message: "gone" } };
      commands.fsProbe = commands.fsReadText;
      commands.agentSetYours = (...args: unknown[]) => (calls.push(["yours", ...args]), ok());
      commands.agentSetPaused = (...args: unknown[]) => (calls.push(["paused", ...args]), ok());
      const store = await load("/src/features/agents/store.ts");
      store.useAgents.setState({
        loaded: true,
        providers: [{ id: "claude", name: "Claude Code", installed: true, commands: [], config: [], source: {} }],
        tasks: new Map(tasks.map((t: { id: string }) => [t.id, t])),
        entries: new Map([[tasks[0]!.id, [user]]]),
      });
      store.openTask(tasks[0]!.id);
    },
    {
      theme,
      user,
      tasks: [
        session("t", "Refuse duplicate titles", { status: "running", updatedMs: Date.now() }),
        session("b", "Todo due dates spec", { updatedMs: Date.now() - 1 }),
        session("c", "Fix the login redirect", { updatedMs: Date.now() - 2 }),
      ],
      files: [
        [HANDLER, START],
        [STORE, STORE_TEXT],
      ] as [string, string][],
    },
  );
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeVisible();
}

const followSwitch = (page: Page) =>
  page.locator("footer [data-status-item='agents.follow']").getByRole("button", { name: "Follow", exact: true });

/** The agent did `entries` so far, and the files read `files` now. */
const works = (page: Page, entries: AgentEntry[], files: [string, string][]) =>
  page.evaluate(
    async ({ entries, files }) => {
      const w = window as unknown as { texts: Map<string, string> };
      for (const [path, text] of files) w.texts.set(path, text);
      const path = "/src/features/agents/store.ts";
      const { useAgents } = await import(/* @vite-ignore */ path);
      useAgents.setState({ entries: new Map([["t", entries]]) });
    },
    { entries, files },
  );

const calls = (page: Page) => page.evaluate(() => (window as unknown as { calls: unknown[] }).calls);

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: Follow keeps a step until it was read, and waits for the user`, async ({
    workbench: page,
  }, testInfo) => {
    const shot = (name: string) =>
      page.screenshot({ path: testInfo.outputPath(`${name}-${theme}.png`), animations: "disabled" });
    await start(page, theme);
    await followSwitch(page).click();
    const line = page.getByTestId("step-line");
    await works(page, first, [[HANDLER, START.replace(OLD, NEW)]]);
    await expect(line).toContainText("Refuses a title that is already taken");
    await expect(line).toContainText("1 of 1");
    await expect(page.locator("[data-editor-area] .cm-content").first()).toContainText("if (exists(name))");
    await shot("1-step");

    // The next step is there, and the page stays on the one being read.
    await works(page, second, [[STORE, STORE_NEW]]);
    await expect(line).toContainText("1 step ahead");
    await expect(line).toContainText("1 of 2");
    await expect(page.getByRole("tab", { name: /todo-handler/ })).toHaveAttribute("aria-selected", "true");
    const height = (await line.boundingBox())!.height;
    await shot("2-ahead");

    await line.getByRole("button", { name: "Hold" }).click();
    await line.getByRole("button", { name: "Continue" }).click();
    await expect(line).toContainText("Adds the lookup the handler asks for");
    await expect(page.locator("[data-editor-area] .cm-content").first()).toContainText("export const exists");

    // Another file keeps the place.
    await page.getByRole("treeitem", { name: /README\.md/ }).dblclick();
    await expect(line).toContainText("You opened README.md");
    expect((await line.boundingBox())!.height).toBe(height);
    await shot("3-away");
    await line.getByRole("button", { name: "Go Back" }).click();
    await expect(line).toContainText("Adds the lookup the handler asks for");
  });

  test(`${theme}: the two marks give and take the lead, and rows keep their places`, async ({
    workbench: page,
  }, testInfo) => {
    const shot = (name: string) =>
      page.screenshot({ path: testInfo.outputPath(`${name}-${theme}.png`), animations: "disabled" });
    await start(page, theme);
    await followSwitch(page).click();
    await works(page, first, [[HANDLER, START.replace(OLD, NEW)]]);
    const line = page.getByTestId("step-line");
    await expect(line).toBeVisible();
    await page.getByRole("button", { name: "Take the Lead" }).first().click();
    await expect.poll(() => calls(page)).toContainEqual(["paused", "t", true, null]);
    await page.evaluate(async () => {
      const path = "/src/features/agents/pause.ts";
      const { applyPauseState } = await import(/* @vite-ignore */ path);
      applyPauseState({ taskId: "t", paused: true, held: null });
    });
    await expect(line).toContainText("You have the lead");
    await shot("4-lead");
    await line.getByRole("button", { name: "Hand Back", exact: true }).click();
    await expect.poll(() => calls(page)).toContainEqual(["paused", "t", false, null]);

    const row = (title: string) => agentList(page).getByRole("treeitem", { name: new RegExp(title) });
    const order = () =>
      agentList(page)
        .getByRole("treeitem")
        .evaluateAll((rows) => rows.map((el) => el.getAttribute("data-tree-key")));
    const before = await order();
    expect(before).toHaveLength(3);
    await expect(row("Refuse duplicate titles")).toHaveAttribute("aria-selected", "true");
    await row("Fix the login redirect").click();
    await expect(row("Fix the login redirect")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("region", { name: "Fix the login redirect", exact: true })).toBeVisible();
    expect(await order()).toEqual(before);
    await shot("5-sessions");
  });
}

test("nothing opens by itself until Follow is switched on, and again once it is off", async ({ workbench: page }) => {
  await start(page, "dark");
  const line = page.getByTestId("step-line");
  const steps = page.getByRole("tab", { name: /todo-(handler|store)/ });
  await expect(followSwitch(page)).toHaveAttribute("aria-pressed", "false");
  await works(page, first, [[HANDLER, START.replace(OLD, NEW)]]);
  // Long enough for a step to have opened its file.
  await page.waitForTimeout(500);
  await expect(line).toHaveCount(0);
  await expect(steps).toHaveCount(0);

  await followSwitch(page).click();
  await expect(followSwitch(page)).toHaveAttribute("aria-pressed", "true");
  await expect(line).toContainText("Refuses a title that is already taken");
  await expect(page.getByRole("tab", { name: /todo-handler/ })).toHaveAttribute("aria-selected", "true");

  await line.getByRole("button", { name: "Stop Following" }).click();
  await expect(followSwitch(page)).toHaveAttribute("aria-pressed", "false");
  await expect(line).toHaveCount(0);
  await works(page, second, [[STORE, STORE_NEW]]);
  await page.waitForTimeout(500);
  await expect(page.getByRole("tab", { name: /todo-store/ })).toHaveCount(0);
});
