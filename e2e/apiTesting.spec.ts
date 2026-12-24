import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

/**
 * API testing in the Endpoints window, in the real workbench against the fake API the unit
 * tests use (`api/testProject.ts`): what only shows up once everything is laid out and focused.
 */
type Saved = { path: string; text: string };

const KEEP: Saved = {
  path: "http/flows/keep-a-todo.http",
  text: `# @flow Keep a todo

### Create a todo
# @name create
POST {{host}}/api/todos
Content-Type: application/json

{"title": "Write it"}

> {%
client.test("Status is 201", function () {
  client.assert(response.status === 201);
});
client.global.set("todoId", response.body.id);
%}

### Read it back
GET {{host}}/api/todos/{{todoId}}

> {%
client.test("Status is 200", function () {
  client.assert(response.status === 200);
});
%}
`,
};

async function openApi(page: Page, { flows = [] as Saved[], none = false, failing = "" } = {}) {
  await page.evaluate(
    async ({ flows, none, failing }) => {
      const load = (path: string) => import(/* @vite-ignore */ `/src/${path}`);
      const project = await load("features/http-client/api/testProject.ts");
      const { registerEndpointProvider, toolWindowService } = await load("workbench/contributions.ts");
      const { docBackend } = await load("editor/core/backend.ts");
      const back = project.fakeBackend((s: { method: string }) =>
        s.method === failing
          ? { status: 500, statusText: "Internal Server Error", state: "failed", body: { title: "Broken" } }
          : s.method === "POST"
            ? { status: 201, statusText: "Created", body: { id: "a1", title: "Write it" } }
            : { body: { id: "a1", title: "Write it" } },
      );
      (window as unknown as { api: unknown }).api = back;
      const files = flows.map((f) => project.apiFile(f.path, f.text));
      // A flow opens in a file tab, which reads the editor's own backend.
      for (const f of files) {
        back.files[f.path] = f.text;
        docBackend().files.set(f.path, f.text);
      }
      project.openProject({ flows: files }, none ? [] : project.TODOS);
      // Opening the window scans again.
      if (!none) registerEndpointProvider({ id: "api-testing:test", endpoints: async () => project.TODOS });
      toolWindowService().show("endpoints", true);
    },
    { flows, none, failing },
  );
  const window_ = page.getByRole("region", { name: "Endpoints" });
  await expect(window_).toBeVisible();
  return window_;
}

const sent = (page: Page) =>
  page.evaluate(() => (window as unknown as { api: { sent: { request: { text: string } }[] } }).api.sent);

/** Nothing inside `name` is wider than it: no sideways scrolling, no cut off buttons. */
async function expectNoOverflow(page: Page, name: string) {
  const wide = await page.getByRole("region", { name }).evaluate((root) => {
    const edge = root.getBoundingClientRect().right + 1;
    const scrolls = [...root.querySelectorAll<HTMLElement>("*")]
      .filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1)
      .filter((e) => !e.matches("pre, .cm-scroller"))
      .map((e) => e.className);
    const cut = [...root.querySelectorAll<HTMLElement>("button, input")]
      .filter((e) => e.offsetParent && e.getBoundingClientRect().right > edge)
      .map((e) => e.innerText || e.getAttribute("aria-label"));
    return { scrolls, cut };
  });
  expect(wide).toEqual({ scrolls: [], cut: [] });
}

test("an endpoint is sent from its form with the keyboard, and answers in place", async ({ workbench: page }) => {
  const endpoints = await openApi(page);
  await endpoints.getByText("/api/todos", { exact: true }).nth(1).click();
  const title = endpoints.getByRole("textbox", { name: /^title/ });
  await title.fill("Buy milk");
  await title.press("Meta+Enter");
  await expect(endpoints.getByText("201 Created")).toBeInViewport();
  await expect(title).toBeFocused();
  expect((await sent(page))[0]!.request.text).toContain('"title": "Buy milk"');
  await expectNoOverflow(page, "Endpoints");
});

test("a flow runs from the panel and shows its steps and times", async ({ workbench: page }) => {
  const endpoints = await openApi(page, { flows: [KEEP] });
  await endpoints.getByRole("button", { name: "Run All Flows" }).click();
  await expect(endpoints.getByText("1 of 1 pass")).toBeVisible();
  await endpoints.getByText("Keep a todo").dblclick();
  await expect(page.locator("[data-api-flow]").getByRole("button", { name: "Run", exact: true })).toBeVisible();
  await expect(page.getByText("Read it back").first()).toBeVisible();
  await expectNoOverflow(page, "Endpoints");
});

test("a failing flow says at which step, and goes on from there", async ({ workbench: page }) => {
  const endpoints = await openApi(page, { flows: [KEEP], failing: "GET" });
  await endpoints.getByRole("button", { name: "Run All Flows" }).click();
  await expect(endpoints.getByText("failed at step 2")).toBeVisible();
  await endpoints.getByText("Keep a todo").dblclick();
  await page.locator("[data-api-flow]").getByRole("button", { name: "Rerun" }).click();
  await expect(page.locator("[data-api-flow]").getByText("Failed at Read it back")).toBeVisible();
  // It goes to the step that failed; its value comes from the one before.
  await expect(page.getByRole("region", { name: "Answer" }).getByText("500 Internal Server Error")).toBeVisible();
  const before = (await sent(page)).length;
  await page.locator("[data-step-row='1']").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rerun from Step 1" }).click();
  await expect.poll(async () => (await sent(page)).length).toBe(before + 1);
});

/** Opens a flow's tab from the Endpoints window. */
async function openFlow(page: Page, more: Parameters<typeof openApi>[1] = {}) {
  const endpoints = await openApi(page, { flows: [KEEP], ...more });
  await endpoints.getByText("Keep a todo").dblclick();
  const tab = page.locator("[data-api-flow]");
  await expect(tab.locator("[data-step-row='0']")).toBeVisible();
  return tab;
}

test("a value of the answer becomes a check, and undo takes it back", async ({ workbench: page }) => {
  const tab = await openFlow(page);
  await tab.getByRole("button", { name: "Run", exact: true }).click();
  await expect(tab.getByText(/^2 passed/)).toBeVisible();
  const answer = tab.getByRole("region", { name: "Answer" });
  await answer.getByRole("button", { name: '"Write it"' }).click();
  await answer.getByRole("button", { name: "Check This" }).click();
  await expect(tab.getByRole("group", { name: "Checks" })).toContainText("title");
  await answer.getByRole("button", { name: "Undo" }).click();
  await expect(tab.getByRole("group", { name: "Checks" })).not.toContainText("title");
});

test("the steps are walked, opened and closed from the keyboard", async ({ workbench: page }) => {
  const tab = await openFlow(page);
  const [first, second] = [tab.locator("[data-step-row='0']"), tab.locator("[data-step-row='1']")];
  await first.focus();
  await page.keyboard.press("ArrowDown");
  await expect(second).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(second).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await expect(second).toHaveAttribute("aria-expanded", "false");
  await expect(second).toBeFocused();
});

test("Form and Source show the same text, and the choice is kept", async ({ workbench: page }) => {
  const tab = await openFlow(page);
  await expect(tab.getByRole("radio", { name: "Split" })).toHaveCount(0);
  await tab.getByRole("textbox", { name: "Flow name" }).fill("Keep one todo");
  await tab.getByRole("radio", { name: "Source" }).click();
  await expect(tab.locator(".cm-content").first()).toContainText("# @flow Keep one todo");
  await expect(tab.locator("[data-step-row='0']")).toBeHidden();
});

test("the primary Enter runs the open step, and everything when none is open", async ({ workbench: page }) => {
  const tab = await openFlow(page);
  const first = tab.locator("[data-step-row='0']");
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await first.focus();
  await page.keyboard.press("Meta+Enter");
  await expect(tab.getByText("1 passed, 1 not run")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(first).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Meta+Enter");
  await expect(tab.getByText(/^2 passed/)).toBeVisible();
});

test("a flow left in the split view of an earlier version opens in Form", async ({ workbench: page }) => {
  await page.evaluate(() => localStorage.setItem("openidea.api.requestView.v1", "split"));
  const tab = await openFlow(page);
  await expect(tab.getByRole("radiogroup", { name: "View" }).getByRole("radio", { name: "Form" })).toBeChecked();
});

for (const theme of ["light", "dark"])
  for (const width of [900, 1400])
    test(`the editor of a flow cuts nothing off (${theme}, ${width})`, async ({ workbench: page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate(async (to) => {
        const { setTheme } = await import(/* @vite-ignore */ `/src/${"workbench/theme.ts"}`);
        await setTheme(to);
      }, theme);
      const tab = await openFlow(page);
      await tab.getByRole("button", { name: "Run", exact: true }).click();
      await expect(tab.getByText(/^2 passed/)).toBeVisible();
      const cut = await tab.evaluate((root) => {
        const edge = root.getBoundingClientRect().right + 1;
        return [...root.querySelectorAll<HTMLElement>("button, input")]
          .filter((e) => e.offsetParent && e.getBoundingClientRect().right > edge)
          .map((e) => e.innerText || e.getAttribute("aria-label"));
      });
      expect(cut).toEqual([]);
    });

test("a project without endpoints or flows offers what to do next", async ({ workbench: page }) => {
  const endpoints = await openApi(page, { none: true });
  for (const name of ["Ask Claude to List Them", "Use an OpenAPI Document", "Type a Request"])
    await expect(endpoints.getByRole("button", { name })).toBeVisible();
  await expectNoOverflow(page, "Endpoints");
});

for (const theme of ["light", "dark"])
  test(`a proposed flow is reviewed and kept (${theme})`, async ({ workbench: page }) => {
    await page.evaluate(async (to) => {
      const { setTheme } = await import(/* @vite-ignore */ `/src/${"workbench/theme.ts"}`);
      await setTheme(to);
    }, theme);
    await openApi(page);
    await page.evaluate(async (text) => {
      const load = (path: string) => import(/* @vite-ignore */ `/src/${path}`);
      const { useProposals } = await load("features/http-client/api/proposals.ts");
      const { executeAction } = await load("platform/actions.ts");
      useProposals.setState({
        building: [],
        list: [
          {
            id: "p1",
            path: "/p/http/flows/keep-a-todo.http",
            rel: "http/flows/keep-a-todo.http",
            title: "Keep a todo",
            summary: "Creates one and reads it back.",
            text,
            before: null,
            catches: ["A todo is never saved"],
            untested: ["Two people at once"],
            agent: "t",
            state: "ready",
            tries: 1,
            proof: {
              ranFromNothing: true,
              twice: true,
              noticed: [],
              rules: [],
              problems: [],
              apiBug: null,
              blocked: null,
            },
            at: 1,
            without: [],
          },
        ],
      });
      await executeAction("http.reviewFlows");
    }, KEEP.text);
    await expect(page.getByText("Runs on its own")).toBeVisible();
    await expect(page.getByTestId("proof").getByText("Two people at once")).toBeVisible();
    await page.getByRole("region", { name: "Editor" }).getByRole("button", { name: "Keep", exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as { api: { files: Record<string, string> } }).api.files[
              "/p/http/flows/keep-a-todo.http"
            ],
        ),
      )
      .toContain("# @flow Keep a todo");
  });
