import { expect, stubDesktop, test } from "./fixtures";

const REQUEST_TEXT = ["### List orders", "GET https://{{host}}/orders", "Authorization: Bearer {{token}}", ""].join(
  "\n",
);

const REQUEST_BLOCKS = [
  {
    index: 0,
    name: "List orders",
    method: "GET",
    url: "https://{{host}}/orders",
    line: 1,
    startLine: 0,
    endLine: 3,
    kind: "request",
  },
];

const SOURCES = [
  {
    dir: "/data/scratches/requests/orders",
    label: "requests/orders/http-client.env.json",
    environments: ["dev", "orders-local"],
    error: null,
  },
  {
    dir: "/data/scratches/requests",
    label: "requests/http-client.env.json",
    environments: ["dev", "shared-prod"],
    error: null,
  },
];

test("the environment menu offers files only with several of them, and drives Run, Run All and Copy as cURL per file", async ({
  workbench: page,
}) => {
  await stubDesktop(page);
  await page.evaluate(
    async ({ text, blocks, sources }) => {
      const b = "/src/editor/core/backend.ts";
      const c = "/src/workbench/contributions.ts";
      const { docBackend } = await import(/* @vite-ignore */ b);
      const { editorService } = await import(/* @vite-ignore */ c);

      const state = {
        execCalls: [] as Array<{ path: string | null; env: string | null; envDir: string | null }>,
        curlCalls: [] as Array<{ path: string | null; env: string | null; envDir: string | null }>,
      };
      (window as unknown as { __httpEnvTest: typeof state }).__httpEnvTest = state;

      window.__ipc.handlers.http_requests = () => blocks;
      window.__ipc.handlers.http_environment_sources = ({ path }) => {
        if (path === "/data/scratches/single/one.http") return [sources[1]];
        return sources;
      };
      window.__ipc.handlers.http_history = () => [];
      window.__ipc.handlers.http_run = ({ run }) => {
        const { path, env, envDir } = run as { path: string | null; env: string | null; envDir: string | null };
        state.execCalls.push({ path, env, envDir });
        const info = { id: `r${state.execCalls.length}`, title: "", file: path, only: null, startedMs: 1, agent: null };
        return { run: { ...info, steps: [] }, results: [], passed: true, stopped: false, totalMs: 1 };
      };
      window.__ipc.handlers.http_curl = ({ path, env, envDir }) => {
        state.curlCalls.push({
          path: (path as string | null) ?? null,
          env: (env as string | null) ?? null,
          envDir: (envDir as string | null) ?? null,
        });
        return "curl https://shared.invalid/orders";
      };

      docBackend().files.set("/data/scratches/single/one.http", text);
      docBackend().files.set("/data/scratches/requests/orders/list.http", text);
      docBackend().files.set("/data/scratches/requests/orders/other.http", text);

      await editorService().openFile("/data/scratches/single/one.http", { focus: true });
    },
    { text: REQUEST_TEXT, blocks: REQUEST_BLOCKS, sources: SOURCES },
  );

  const menuItem = (name: string) => page.getByRole("menuitemcheckbox", { name, exact: true });
  const nearest = "requests/orders/http-client.env.json";
  const parent = "requests/http-client.env.json";

  // 1. Single source: its environments, and no choice of files.
  const singlePanel = page.getByRole("tabpanel", { name: "one.http" });
  await singlePanel.getByRole("button", { name: "Environment", exact: true }).click();
  await expect(menuItem("shared-prod")).toBeVisible();
  await expect(menuItem(parent)).toHaveCount(0);
  await page.keyboard.press("Escape");

  // 2. Multiple sources: the nearest is the default.
  await page.evaluate(async () => {
    const c = "/src/workbench/contributions.ts";
    const { editorService } = await import(/* @vite-ignore */ c);
    await editorService().openFile("/data/scratches/requests/orders/list.http", { focus: true });
  });
  const listPanel = page.getByRole("tabpanel", { name: "list.http" });
  const environment = listPanel.getByRole("button", { name: "Environment", exact: true });
  await listPanel.getByRole("radio", { name: "Source" }).click();
  await environment.click();
  await expect(menuItem(nearest)).toHaveAttribute("aria-checked", "true");
  await menuItem("orders-local").click();
  await expect(environment).toContainText("orders-local");
  const gutterRun = listPanel.locator(".cm-openidea-gutter-http button[title=\"Run 'List orders'\"]");
  await gutterRun.click();
  const calls = (of: "execCalls" | "curlCalls") =>
    page.evaluate(
      (key) => (window as unknown as { __httpEnvTest: Record<string, unknown[]> }).__httpEnvTest[key],
      of,
    );
  const list = "/data/scratches/requests/orders/list.http";
  await expect.poll(() => calls("execCalls")).toEqual([{ path: list, env: "orders-local", envDir: null }]);

  // Another file: `orders-local` is not in it, so no environment is chosen.
  await environment.click();
  await menuItem(parent).click();
  await environment.click();
  await expect(menuItem("orders-local")).toHaveCount(0);
  await expect(menuItem("No Environment")).toHaveAttribute("aria-checked", "true");
  await menuItem("dev").click();

  // Run, Run and Copy as cURL all pass the chosen file's folder.
  await gutterRun.click();
  await expect.poll(async () => (await calls("execCalls"))?.length).toBe(2);
  await listPanel.getByRole("button", { name: "Run", exact: true }).click();
  await listPanel.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Convert to cURL and Copy" }).click();
  const chosen = { path: list, env: "dev", envDir: "/data/scratches/requests" };
  await expect
    .poll(() => calls("execCalls"))
    .toEqual([{ path: list, env: "orders-local", envDir: null }, chosen, chosen]);
  await expect.poll(() => calls("curlCalls")).toEqual([chosen]);

  // 3. The choice is remembered per request file.
  await page.evaluate(async () => {
    const c = "/src/workbench/contributions.ts";
    const { editorService } = await import(/* @vite-ignore */ c);
    await editorService().openFile("/data/scratches/requests/orders/other.http", { focus: true });
  });
  await page
    .getByRole("tabpanel", { name: "other.http" })
    .getByRole("button", { name: "Environment", exact: true })
    .click();
  await expect(menuItem(nearest)).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  // 4. A second env file on disk shows up in an editor that is already open.
  await page.evaluate(async (sources) => {
    const c = "/src/workbench/contributions.ts";
    const ipc = "/src/platform/ipc.ts";
    const { editorService } = await import(/* @vite-ignore */ c);
    const { emitLocalIdeEvent } = await import(/* @vite-ignore */ ipc);
    await editorService().openFile("/data/scratches/single/one.http", { focus: true });
    window.__ipc.handlers.http_environment_sources = () => sources;
    emitLocalIdeEvent({
      type: "fsChanged",
      created: ["/data/scratches/single/http-client.env.json"],
      modified: [],
      removed: [],
    });
  }, SOURCES);
  await expect(async () => {
    await page.keyboard.press("Escape");
    await singlePanel.getByRole("button", { name: "Environment", exact: true }).click();
    await expect(menuItem(nearest)).toBeVisible({ timeout: 500 });
  }).toPass();
});
