import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

/**
 * The states of API testing people meet less often (nothing found, a plan, a possible bug, a stuck
 * turn), laid out in the real workbench in both themes. `SHOTS=<folder>` keeps a picture of each.
 */
const FLOW = `# @flow Keep a todo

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

### Read it back once it is deleted
GET {{host}}/api/todos/{{todoId}}

> {%
client.test("Status is 404", function () {
  client.assert(response.status === 404);
});
%}
`;

const PROPOSAL = {
  id: "p1",
  path: "/p/http/flows/keep.http",
  rel: "http/flows/keep.http",
  title: "Keep a todo",
  summary: "Creates one and reads it back.",
  text: FLOW,
  before: null,
  catches: ["A todo is never saved"],
  untested: ["Two people at once"],
  agent: "t",
  state: "ready",
  tries: 1,
  proof: { ranFromNothing: true, twice: true, noticed: [], rules: [], problems: [], apiBug: null, blocked: null },
  at: 1,
  without: [],
};
const WENT = [
  { state: "passed", status: 201, failed: [] },
  { state: "failed", status: 500, failed: ["Status is 404"] },
];

/** Opens the Endpoints window over the fake API, then puts the stores in a state. */
async function open(page: Page, { none = false, flows = false } = {}) {
  await page.evaluate(
    async ({ none, flows, text }) => {
      const load = (path: string) => import(/* @vite-ignore */ `/src/${path}`);
      const project = await load("features/http-client/api/testProject.ts");
      const { registerEndpointProvider, toolWindowService } = await load("workbench/contributions.ts");
      project.fakeBackend();
      const kept = project.apiFile("http/flows/keep.http", text);
      project.openProject({ flows: flows ? [kept] : [] }, none ? [] : project.TODOS);
      if (!none) registerEndpointProvider({ id: "api-testing:test", endpoints: async () => project.TODOS });
      toolWindowService().show("endpoints", true);
    },
    { none, flows, text: FLOW },
  );
  const region = page.getByRole("region", { name: "Endpoints" });
  await expect(region).toBeVisible();
  return region;
}

const set = (page: Page, module: string, store: string, state: unknown) =>
  page.evaluate(
    async ({ module, store, state }) => {
      const m = await import(/* @vite-ignore */ `/src/features/http-client/api/${module}.ts`);
      m[store].setState(state);
    },
    { module, store, state },
  );

/** A card as the chat shows it, at the width of a narrow chat. */
async function inChat(page: Page) {
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const [{ ChatItems }, React, dom] = await Promise.all([
      load("/src/features/http-client/api/ui/ChatItems.tsx"),
      load("/@id/react"),
      load("/@id/react-dom/client"),
    ]);
    const box = document.createElement("div");
    box.dataset.chat = "";
    box.style.cssText =
      "position:fixed;z-index:9;inset:80px auto auto 80px;width:340px;padding:16px;background:var(--bg-island)";
    document.body.append(box);
    const task = { id: "t", items: [], status: "idle" };
    (dom.default ?? dom).createRoot(box).render((React.default ?? React).createElement(ChatItems, { task }));
  });
  return page.locator("[data-chat]");
}

/** Every button is whole, and nothing scrolls sideways. */
async function whole(page: Page, at: string) {
  const bad = await page.locator(at).evaluate((root) => {
    const edge = root.getBoundingClientRect();
    return [...root.querySelectorAll<HTMLElement>("button, input, [role=option]")]
      .filter((e) => e.offsetParent)
      .filter((e) => {
        const box = e.getBoundingClientRect();
        const label = e.matches("button") && e.scrollWidth > e.clientWidth + 1 && e.innerText.length > 0;
        return box.right > edge.right + 1 || box.left < edge.left - 1 || label;
      })
      .map((e) => e.innerText || e.getAttribute("aria-label"));
  });
  expect(bad).toEqual([]);
}

const ENDPOINTS = 'section[aria-label="Endpoints"], [role=region][aria-label="Endpoints"]';

for (const theme of ["light", "dark"] as const)
  test.describe(theme, () => {
    test.beforeEach(({ workbench: page }) =>
      page.evaluate(async (to) => {
        const { setTheme } = await import(/* @vite-ignore */ `/src/${"workbench/theme.ts"}`);
        await setTheme(to);
      }, theme),
    );
    const shot = async (page: Page, name: string) => {
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${theme}.png` });
    };

    test("no endpoints", async ({ workbench: page }) => {
      const region = await open(page, { none: true });
      await expect(region.getByText("No endpoints found")).toBeVisible();
      await whole(page, ENDPOINTS);
      await shot(page, "none");
    });

    test("no flows, with what Claude can build", async ({ workbench: page }) => {
      const region = await open(page);
      await expect(region.getByRole("button", { name: "Build All" })).toBeVisible();
      await expect(region.getByRole("button", { name: "What Should I Test First?" })).toBeVisible();
      await whole(page, ENDPOINTS);
      await shot(page, "noflows");
    });

    test("a plan to look over", async ({ workbench: page }) => {
      const region = await open(page, { flows: true });
      const plan = {
        id: "plan:1",
        agent: "t",
        without: ["List todos"],
        flows: [
          { title: "Keep a todo and read it back", about: "POST and GET /api/todos/{id}, and the empty title" },
          { title: "List todos", about: "GET /api/todos" },
          { title: "Delete a todo", about: "DELETE /api/todos/{id}, then 404" },
        ],
      };
      await set(page, "plans", "usePlans", { list: [plan] });
      await expect(region.getByText("a plan to look over")).toBeVisible();
      await expect(region.getByRole("button", { name: "Build 2 Flows" })).toBeVisible();
      await whole(page, ENDPOINTS);
      await shot(page, "plan");
    });

    test("a body with a list of objects, as fields and as JSON", async ({ workbench: page }) => {
      const region = await open(page);
      const text = { type: "string" };
      const address = {
        type: "object",
        required: ["city", "postalCodeOrDistrict"],
        properties: {
          primary: { type: "boolean" },
          kind: { type: "string", enum: ["Office", "Home"] },
          city: { ...text, example: "Oslo" },
          postalCodeOrDistrict: { ...text, example: "0150" },
        },
      };
      const properties = {
        title: { ...text, example: "Write it" },
        addresses: { type: "array", items: address },
        owner: { type: "object", properties: { email: text } },
      };
      const schema = { type: "object", required: ["title", "addresses"], properties };
      const post = { requestBody: { content: { "application/json": { schema } } }, responses: {} };
      await set(page, "project", "useApi", { openapi: { openapi: "3.0.0", paths: { "/api/todos": { post } } } });
      await region.getByText("/api/todos", { exact: true }).nth(1).click();
      const form = region.locator("[data-api-form]");
      await form.getByRole("button", { name: "Add to addresses" }).click();
      const second = form.getByRole("group", { name: "Item 2" });
      await second.getByRole("textbox", { name: "city" }).fill("Bergen");
      await second.scrollIntoViewIfNeeded();
      await whole(page, "[data-api-form]");
      await shot(page, "nested");
      await form.getByRole("group", { name: "addresses" }).getByRole("button", { name: "Edit as JSON" }).click();
      await expect(form.getByText('"Bergen"')).toBeVisible();
      await shot(page, "nested-json");
      await form.getByRole("radio", { name: "JSON" }).click();
      await expect(form.getByRole("group", { name: "addresses" })).toHaveCount(0);
      await expect(form.getByText('"Bergen"')).toBeVisible();
      await whole(page, "[data-api-form]");
      await shot(page, "body-json");
    });

    test("flows being built", async ({ workbench: page }) => {
      const region = await open(page, { flows: true });
      const list = [
        PROPOSAL,
        { ...PROPOSAL, id: "p2", path: "/p/http/flows/b.http", title: "Edit a todo", state: "proving" },
        { ...PROPOSAL, id: "p3", path: "/p/http/flows/c.http", title: "Delete a todo twice", state: "fixing" },
      ];
      await set(page, "proposals", "useProposals", { building: ["List todos"], list });
      await expect(region.getByText("being fixed, try 2")).toBeVisible();
      // Five rows fit: nothing to scroll.
      const tree = region.getByRole("tree", { name: "Flows" });
      expect(await tree.evaluate((t) => t.scrollHeight - t.clientHeight)).toBe(0);
      await whole(page, ENDPOINTS);
      await shot(page, "building");
    });

    for (const [name, more, says] of [
      [
        "bug",
        { state: "bug", proof: { ...PROPOSAL.proof, apiBug: "Expected 404, got 500", went: WENT } },
        "The Docs Are Wrong",
      ],
      [
        "help",
        { state: "help", tries: 3, proof: { ...PROPOSAL.proof, blocked: "It waits out a 1 minute lock.", went: WENT } },
        "Leave It Out",
      ],
    ] as const)
      test(`a flow that isn't good yet (${name})`, async ({ workbench: page }) => {
        await open(page);
        await set(page, "proposals", "useProposals", { building: [], list: [{ ...PROPOSAL, ...more }] });
        await page.evaluate(async () => {
          const { executeAction } = await import(/* @vite-ignore */ `/src/${"platform/actions.ts"}`);
          await executeAction("http.reviewFlows");
        });
        await expect(page.getByRole("button", { name: says })).toBeVisible();
        await shot(page, name);
      });

    for (const [name, state, problem] of [
      ["fixing", "open", "Keep.cs(31,9): error CS0117: 'Routes' has no 'Keep'"],
      ["stuck", "stuck", "Keep.cs(31,9): error CS0117: 'Routes' has no 'Keep'"],
      ["blocked", "blocked", null],
    ] as const)
      test(`what a turn still owes (${name})`, async ({ workbench: page }) => {
        await open(page, { flows: true });
        const gate = {
          taskId: "t",
          rule: "test",
          state,
          tries: state === "stuck" ? 3 : 2,
          reason: state === "blocked" ? "the database is offline" : null,
          items: [
            {
              route: "POST /api/todos/{id}/archive",
              title: "Archive a todo",
              steps: 4,
              flow: true,
              flowPassed: state !== "blocked",
              test: "ArchiveTodoJourney.cs",
              testCompiles: false,
              testPassed: false,
              problem,
            },
          ],
        };
        await set(page, "upkeep", "useGates", { byTask: { t: gate } });
        const chat = await inChat(page);
        await expect(chat.getByRole("region", { name: "Flow and test" })).toBeVisible();
        await whole(page, "[data-chat]");
        await shot(page, `gate-${name}`);
      });
  });
