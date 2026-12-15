import type { AgentEntry, AgentTask } from "../src/bindings";
import { expect, test } from "./fixtures";

const FILE = "/dev/acme-api/README.md";

const task: AgentTask = {
  id: "aside",
  title: "Retry sending orders",
  provider: "claude",
  status: "running",
  isolation: "local",
  model: null,
  cwd: "/dev/acme-api",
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
  capabilities: { sideQuestion: true },
};
const entries: AgentEntry[] = [
  { type: "user", text: "Retry sending orders.", attachments: [], steered: false },
  {
    type: "tool",
    id: "edit",
    title: "Edit README.md",
    kind: "edit",
    status: "completed",
    locations: [FILE],
    output: null,
    diffs: [],
  },
];

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: /btw is answered above the composer while the agent works, and files carry its logo`, async ({
    workbench: page,
  }, testInfo) => {
    await page.evaluate(
      async ({ task, entries, theme, file }) => {
        const load = (path: string) => import(/* @vite-ignore */ path);
        await (await load("/src/workbench/theme.ts")).setTheme(theme);
        const { commands } = await load("/src/platform/ipc.ts");
        const sent: string[] = [];
        Object.assign(window, { sent });
        commands.agentSideQuestion = (_task: string, question: string) => {
          sent.push(`aside: ${question}`);
          return new Promise((resolve) =>
            document.addEventListener(
              "test:answer",
              () =>
                resolve({ status: "ok", data: "The broker drops at most **two** attempts, so a third gets through." }),
              { once: true },
            ),
          );
        };
        commands.agentPrompt = async (_task: string, prompt: { text: string }) => {
          sent.push(`chat: ${prompt.text}`);
          return { status: "ok", data: null };
        };
        await (await load("/src/workbench/contributions.ts")).editorService().openFile(file);
        const store = await load("/src/features/agents/store.ts");
        store.useAgents.setState({
          loaded: true,
          providers: [{ id: "claude", name: "Claude Code", installed: true, commands: [], config: [], source: {} }],
          tasks: new Map([[task.id, task]]),
          entries: new Map([[task.id, entries]]),
          sessionLocation: "toolWindow",
        });
        store.openTask(task.id);
      },
      { task, entries, theme, file: FILE },
    );
    const sent = () => page.evaluate(() => (window as unknown as { sent: string[] }).sent);

    // The agent's logo, not its name, after the file in the Project view and on its tab.
    const logo = page.getByRole("img", { name: "Changed by Claude Code" });
    const row = page.getByRole("treeitem", { name: /README\.md/ });
    await expect(row.getByRole("img", { name: "Changed by Claude Code" })).toBeVisible();
    await expect(row).not.toContainText("Claude Code");
    await expect(logo).toHaveCount(2);

    const box = page.getByRole("textbox", { name: "Message", exact: true });
    await box.click();
    await page.keyboard.type("/bt");
    await expect(page.getByRole("option", { name: /btw/ })).toBeVisible();
    await box.fill("/btw why three retries?");
    await page.keyboard.press("Enter");
    const card = page.getByRole("region", { name: "Side question" });
    await expect(card).toContainText("why three retries?");
    await expect(card).toContainText("Answering on the side…");
    await expect(box.locator(".cm-placeholder")).toBeVisible();
    await page.evaluate(() => document.dispatchEvent(new Event("test:answer")));
    await expect(card).toContainText("The broker drops at most two attempts, so a third gets through.");
    await page.screenshot({ path: testInfo.outputPath(`side-question-${theme}.png`), animations: "disabled" });
    expect(await sent()).toEqual(["aside: why three retries?"]);

    await card.getByRole("button", { name: "Ask in Chat" }).click();
    await expect(card).toHaveCount(0);
    expect(await sent()).toEqual(["aside: why three retries?", "chat: why three retries?"]);
  });
}
