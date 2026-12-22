import type { Locator, Page } from "@playwright/test";
import type { AgentProvider, AgentTask } from "../src/bindings";
import { agentList, expect, ipcCalls, stubDesktop, test } from "./fixtures";

const svg = (color: string) =>
  `data:image/svg+xml;base64,${Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M8 1l7 7-7 7-7-7z" fill="${color}"/></svg>`,
  ).toString("base64")}`;
const LIGHT = svg("#7a3ff2");
const DARK = svg("#c4a5ff");

const agent = (over: Partial<AgentProvider>): AgentProvider => ({
  id: "kite",
  name: "Kite",
  command: "/opt/kite/kite acp",
  program: "/opt/kite/kite",
  args: ["acp"],
  defaultProgram: null,
  defaultArgs: [],
  loginHint: null,
  commandOverridden: false,
  commandEditable: false,
  commandReadOnlyReason: "customAgent",
  installed: true,
  env: {},
  config: [],
  commands: [],
  source: { kind: "custom" },
  ...over,
});
const files = { file: "/opt/kite/kite.svg", fileDark: "/opt/kite/kite-dark.svg", registryUrl: null };
const PROVIDERS = [
  agent({ icon: { ...files, url: LIGHT, urlDark: DARK } }),
  agent({ id: "plain", name: "Plain" }),
  agent({ id: "broken", name: "Broken", icon: { ...files, url: "data:image/svg+xml;base64,AAAA", urlDark: null } }),
];
const TASKS = PROVIDERS.map((p): AgentTask => ({
  id: `task-${p.id}`,
  title: `Task of ${p.name}`,
  provider: p.id,
  status: "ready",
  isolation: "local",
  model: null,
  cwd: "/dev/acme-api",
  branch: null,
  base: null,
  baseCommit: null,
  error: null,
  createdMs: 0,
  // Worked on today: older ones are folded into the finished line.
  updatedMs: Date.now(),
  config: [],
  commands: [],
  usage: null,
  queue: [],
}));

async function setUp(page: Page, theme: "light" | "dark") {
  await stubDesktop(page);
  await page.evaluate(
    async ({ theme, providers, tasks }) => {
      const themePath = "/src/workbench/theme.ts";
      const storePath = "/src/features/agents/store.ts";
      const contributionsPath = "/src/workbench/contributions.ts";
      (await import(/* @vite-ignore */ themePath)).previewTheme(theme);
      let list = providers;
      Object.assign(window.__ipc.handlers, {
        settings_get_global: () => ({}),
        agent_registry_list: () => ({ agents: [], warning: null }),
        agent_providers: () => list,
        agent_custom_set_icon: ({ id, icon }: { id: string; icon: string | null }) => {
          if (!icon) list = list.map((p) => (p.id === id ? { ...p, icon: null } : p));
          return null;
        },
      });
      const store = await import(/* @vite-ignore */ storePath);
      store.useAgents.setState({
        loaded: true,
        error: null,
        providers,
        tasks: new Map(tasks.map((t) => [t.id, t])),
        entries: new Map(tasks.map((t) => [t.id, []])),
        unread: new Set(),
        docked: null,
        homeOpen: false,
      });
      (await import(/* @vite-ignore */ contributionsPath)).toolWindowService().show("agents", true);
    },
    { theme, providers: PROVIDERS, tasks: TASKS },
  );
}

const shown = (root: Locator) => root.locator("img:visible");

for (const theme of ["light", "dark"] as const) {
  const image = theme === "light" ? LIGHT : DARK;

  test(`an agent's own icon shows for its tasks in ${theme}, and a broken one falls back`, async ({
    workbench: page,
  }) => {
    await setUp(page, theme);
    // The list marks how each stands; the agent is named above its conversation.
    const agentOf = async (name: string) => {
      await agentList(page).getByText(`Task of ${name}`, { exact: true }).click();
      const fact = page.getByTestId("session-header").filter({ visible: true }).getByTitle(name, { exact: true });
      await expect(fact).toBeVisible();
      return fact;
    };
    const plain = (await agentOf("Plain")).locator("svg").first();
    const drawn = await plain.innerHTML();
    const byDefault = (await plain.boundingBox())!;
    const broken = await agentOf("Broken");
    await expect(shown(broken)).toHaveCount(0);
    expect(await broken.locator("svg").first().innerHTML()).toBe(drawn);
    const kite = shown(await agentOf("Kite"));
    await expect(kite).toHaveAttribute("src", image);
    // The same size and place as the default icon, so nothing moves.
    const own = (await kite.boundingBox())!;
    expect([own.x, own.width, own.height]).toEqual([byDefault.x, byDefault.width, byDefault.height]);
  });

  test(`Settings shows an agent's icon files in ${theme} and clears them`, async ({ workbench: page }) => {
    await setUp(page, theme);
    const settingsPath = "/src/features/settings/model/staging.ts";
    await page.evaluate(
      async (path) => (await import(/* @vite-ignore */ path)).openSettings("agents.list"),
      settingsPath,
    );
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await expect(shown(settings.getByRole("option", { name: /Kite/ }))).toHaveAttribute("src", image);
    const kite = settings.getByRole("region", { name: "Kite" });
    await expect(shown(kite.locator("header"))).toHaveAttribute("src", image);
    const icon = kite.getByRole("textbox", { name: /^Icon:?$/ });
    await expect(icon).toHaveValue(files.file);
    await expect(kite.getByRole("textbox", { name: "Icon in dark themes" })).toHaveValue(files.fileDark);

    await kite.getByRole("button", { name: "Clear" }).first().click();
    await expect(icon).toHaveValue("");
    await settings.getByRole("button", { name: "Apply" }).click();
    await expect(shown(kite.locator("header"))).toHaveCount(0);
    expect(await ipcCalls(page, "agent_custom_set_icon")).toMatchObject([{ id: "kite", dark: false, icon: null }]);
  });
}
