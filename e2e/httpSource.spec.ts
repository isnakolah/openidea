import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

/** The text of a `.http` file with its results beside it, against the fake API of the unit tests. */
const PATH = "/p/http/flows/keep-an-order.http";
const TEXT = `# @flow Keep an order

### Create an order
# @name create
POST {{host}}/api/orders
Content-Type: application/json

{"ticket": "CRT-733"}

> {%
client.test("status", () => client.assert(response.status === 201));
client.global.set("orderId", response.body.id);
%}

### Read it back
GET {{host}}/api/orders/{{orderId}}

> {%
client.test("ticket", () => client.assert(response.body.ticket === "CRT-733"));
%}
`;

async function openSource(page: Page) {
  await page.evaluate(
    async ({ path, text }) => {
      const load = (file: string) => import(/* @vite-ignore */ `/src/${file}`);
      const project = await load("features/http-client/api/testProject.ts");
      const { docBackend } = await load("editor/core/backend.ts");
      const { openFlow } = await load("features/http-client/api/open.ts");
      const back = project.fakeBackend((s: { method: string }) =>
        s.method === "POST"
          ? {
              status: 201,
              statusText: "Created",
              body: { id: "a1", ticket: "CRT-733" },
              checks: [{ name: "status", passed: true, message: null }],
              saved: [{ name: "orderId", value: "a1", secret: false, from: null }],
            }
          : {
              state: "failed",
              body: { id: "a1", ticket: "CRT-734" },
              checks: [{ name: "ticket", passed: false, message: "assertion failed" }],
            },
      );
      back.files[path] = text;
      docBackend().files.set(path, text);
      project.openProject({ flows: [project.apiFile("http/flows/keep-an-order.http", text)] }, [
        project.endpoint("GET", "/api/orders"),
        project.endpoint("GET", "/api/orders/{id}"),
      ]);
      openFlow(path, { view: "source" });
    },
    { path: PATH, text: TEXT },
  );
  const tab = page.getByRole("tabpanel", { name: "keep-an-order.http" });
  await expect(tab.locator(".cm-content")).toBeVisible();
  return tab;
}

test("the whole file runs from its first line, and every line says what came back", async ({ workbench: page }) => {
  const tab = await openSource(page);
  const lefts = () => tab.locator(".cm-line").evaluateAll((all) => all.map((l) => l.getBoundingClientRect().top));
  const before = await lefts();
  await tab.getByTitle("Run 'Keep an order'").click();
  const ends = tab.locator("[data-http-result]");
  await expect(ends).toHaveText([
    /^201 Created, /,
    "passed",
    '= "a1"',
    /^200 OK, /,
    'was "CRT-734", expected "CRT-733"',
  ]);
  // Nothing moved to make room.
  expect(await lefts()).toEqual(before);
  await ends.nth(3).click();
  await expect(tab.getByRole("region", { name: "Answer" })).toContainText("CRT-734");
});

test("an edit marks the results of its request as old", async ({ workbench: page }) => {
  const tab = await openSource(page);
  await tab.getByTitle("Run 'Keep an order'").click();
  await expect(tab.locator("[data-http-result]")).toHaveCount(5);
  await tab.locator(".cm-line", { hasText: "GET {{host}}/api/orders/" }).click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("End");
  await page.keyboard.type("?full=1");
  await expect(tab.locator("[data-http-result][data-stale]")).toHaveCount(2);
  await expect(tab.locator("[data-http-result]:not([data-stale])")).toHaveCount(3);
});

for (const theme of ["light", "dark"])
  test(`the source cuts nothing off at 900 (${theme})`, async ({ workbench: page }) => {
    await page.setViewportSize({ width: 900, height: 700 });
    await page.evaluate(async (to) => {
      const { setTheme } = await import(/* @vite-ignore */ `/src/${"workbench/theme.ts"}`);
      await setTheme(to);
    }, theme);
    const tab = await openSource(page);
    await tab.getByTitle("Run 'Keep an order'").click();
    await expect(tab.locator("[data-http-result]")).toHaveCount(5);
    const cut = await tab.evaluate((root) => {
      const edge = root.getBoundingClientRect().right + 1;
      return [...root.querySelectorAll<HTMLElement>("button")]
        .filter((b) => b.offsetParent && !b.closest(".cm-scroller") && b.getBoundingClientRect().right > edge)
        .map((b) => b.innerText || b.getAttribute("aria-label"));
    });
    expect(cut).toEqual([]);
  });

test("one request runs from its own line", async ({ workbench: page }) => {
  const tab = await openSource(page);
  await tab.getByTitle("Run 'Create an order'").click();
  await expect(tab.locator("[data-http-result]")).toHaveText([/^201 Created, /, "passed", '= "a1"']);
});

test("the request at the caret stays chosen in Form, and a change there touches only its own text", async ({
  workbench: page,
}) => {
  const tab = await openSource(page);
  const source = () => tab.locator(".cm-content").first().locator(".cm-line").allInnerTexts();
  const before = await source();
  await tab.locator(".cm-line", { hasText: "GET {{host}}/api/orders/" }).click({ position: { x: 5, y: 5 } });
  await tab.getByRole("radio", { name: "Form" }).click();
  await expect(tab.locator("[data-step-row='1']")).toHaveAttribute("aria-expanded", "true");

  await tab.locator("[data-step-row='0']").click();
  const ticket = tab.getByRole("textbox", { name: /^ticket/ });
  await expect(ticket).toHaveValue("CRT-733");
  await ticket.fill("CRT-740");
  await tab.getByRole("radio", { name: "Source" }).click();
  await expect
    .poll(source)
    .toEqual(before.map((line) => line.replace('{"ticket": "CRT-733"}', '{"ticket": "CRT-740"}')));
});
