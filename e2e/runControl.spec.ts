import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

type State = "idle" | "starting" | "running" | "stopping" | "failed";

/** The run control with `name` selected in `state`, and `others` more processes running. */
async function seed(page: Page, name: string, state: State, others = 0) {
  await page.evaluate(
    async ({ name, state, others }) => {
      const store = "/src/features/run/store.ts";
      const web = "/src/features/run/webApp.ts";
      const { useRun } = await import(/* @vite-ignore */ store);
      const { useWebApps } = await import(/* @vite-ignore */ web);
      const config = (id: string, name: string) => ({
        id,
        name,
        kind: "shell",
        command: "node",
        args: [],
        cwd: null,
        env: {},
        detected: false,
        isTest: false,
        debugAdapter: null,
      });
      const session = (c: ReturnType<typeof config>, status: string, startedAt: number) => ({
        id: `s:${c.id}`,
        runId: null,
        config: c,
        configName: c.name,
        status,
        exitCode: status === "failed" ? 134 : null,
        startedAt,
        endedAt: null,
      });
      const selected = config("selected", name);
      const rest = ["Integration tests", "storefront", "worker"].slice(0, others).map((n) => config(n, n));
      const now = Date.now();
      useRun.setState({
        loaded: true,
        configs: [selected, ...rest, config("docs", "Documentation site"), config("seed", "Seed database")],
        selectedId: selected.id,
        sessions: [
          ...(state === "idle" ? [] : [session(selected, state, now - 14 * 60_000)]),
          ...rest.map((c, i) => session(c, "running", now - (i + 2) * 60_000)),
        ],
      });
      useWebApps.setState({
        apps:
          state === "running"
            ? {
                "s:selected": {
                  sessionId: "s:selected",
                  configId: selected.id,
                  name,
                  startedAt: now,
                  url: "https://localhost:57293/",
                  answered: true,
                },
              }
            : {},
      });
    },
    { name, state, others },
  );
}

async function setTheme(page: Page, theme: "light" | "dark") {
  await page.evaluate(async (theme) => {
    const path = "/src/platform/project.ts";
    const { useProject } = await import(/* @vite-ignore */ path);
    const settings = useProject.getState().settings;
    useProject.setState({
      settings: { ...settings, appearance: { ...settings?.appearance, theme, syncWithOs: false } },
    });
  }, theme);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: the run control and its buttons never move, whatever the name and state`, async ({
    workbench: page,
  }, info) => {
    await setTheme(page, theme);
    const control = page.getByRole("group", { name: "Run", exact: true });
    // The capsule, Run and Debug: the slot and Stop come and go before them, taking room from the name.
    const layout = () =>
      control.evaluate((el) =>
        [el, ...[...el.querySelectorAll(":scope > button")].slice(-2)].map((node) => {
          const { left, width } = node.getBoundingClientRect();
          return [Math.round(left), Math.round(width)];
        }),
      );
    await seed(page, "api", "idle");
    await expect(control).toContainText("api");
    const expected = await layout();
    for (const state of ["idle", "starting", "running", "stopping", "failed"] as const)
      for (const [name, others] of [
        ["api", 0],
        ["VerticalSlice.Api: https with a very long launch profile name", 3],
      ] as const) {
        await seed(page, name, state, others);
        await expect(control).toContainText(name);
        expect(await layout(), `${state}, ${name}`).toEqual(expected);
        await info.attach(`${theme}-${state}-${others}`, {
          body: await page.locator("header").first().screenshot({ animations: "disabled" }),
          contentType: "image/png",
        });
      }
  });

  test(`${theme}: what starts comes to the top, and a pick in the list puts a running one back`, async ({
    workbench: page,
  }, info) => {
    await setTheme(page, theme);
    await seed(page, "api", "idle", 1);
    const control = page.getByRole("group", { name: "Run", exact: true });
    const width = async () => (await control.boundingBox())!.width;
    const idle = await width();
    expect(Math.abs(idle - 300)).toBeLessThanOrEqual(8);
    // Something starts elsewhere (the gutter, a test, an agent): it comes to the top, the selection stays.
    await page.evaluate(async () => {
      const path = "/src/features/run/store.ts";
      const { useRun } = await import(/* @vite-ignore */ path);
      const docs = useRun.getState().configs.find((c: { id: string }) => c.id === "docs");
      useRun.setState((s: { sessions: unknown[] }) => ({
        sessions: [
          ...s.sessions,
          { id: "s:docs", runId: null, config: docs, status: "starting", exitCode: null, startedAt: Date.now() },
        ],
      }));
    });
    await expect(control).toContainText("Documentation site");
    await expect(page.getByRole("button", { name: "Also running: Integration tests", exact: true })).toBeVisible();
    expect(await width()).toBe(idle);
    await info.attach(`${theme}-top`, {
      body: await page.locator("header").first().screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });
    await page.getByRole("button", { name: "Also running: Integration tests", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Run/Debug Configurations", exact: true });
    await dialog.getByRole("option", { name: /^Running Integration tests/ }).click();
    await expect(control).toContainText("Integration tests");
    await expect(page.getByRole("button", { name: "Also running: Documentation site", exact: true })).toBeVisible();
  });

  test(`${theme}: the list starts with the running processes and stops them`, async ({ workbench: page }, info) => {
    await setTheme(page, theme);
    await seed(page, "VerticalSlice.Api: https", "running", 2);
    await page.getByRole("button", { name: "Also running: storefront, Integration tests", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Run/Debug Configurations", exact: true });
    await expect(dialog.getByText("Running · 3", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Open localhost:57293", exact: true })).toBeVisible();
    await info.attach(`${theme}-panel`, {
      body: await page.screenshot({ animations: "disabled", clip: { x: 560, y: 0, width: 840, height: 420 } }),
      contentType: "image/png",
    });
    const bar = (await page.getByRole("group", { name: "Run", exact: true }).boundingBox())!;
    const box = (await dialog.boundingBox())!;
    expect(Math.abs(box.x + box.width - (bar.x + bar.width))).toBeLessThanOrEqual(2);
    await dialog.getByRole("button", { name: "Stop 'storefront'", exact: true }).click();
    await expect(dialog).toBeVisible();
  });
}
