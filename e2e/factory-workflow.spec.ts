/** Software Factory: how a task goes from asked to landed, in the setup head, on the Team page and in the limits. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string, width = 1440, height = 900) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width, height });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const fact = (page: Page) => page.locator('[data-fact="workflow"]');
const dialog = (page: Page) => page.getByRole("dialog", { name: "Workflow" });
const team = (page: Page) => page.locator("[data-page=team]");
const steps = (page: Page) => team(page).locator("[data-step] b");

for (const [scene, said] of [
  ["WorkflowQuick", "Workflow: Quick, you look, into main"],
  ["WorkflowPulls", "Workflow: With checks, by pull request to main"],
] as const)
  test(`${scene} says it in one fact`, async ({ page }) => {
    const done = await open(page, scene);
    await expect(fact(page)).toHaveAccessibleName(said);
    done();
  });

test("the dialog is reached, changed and left with the keyboard", async ({ page }) => {
  const done = await open(page, "WorkflowQuick");
  await fact(page).focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page).getByRole("radio", { name: "Quick" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog(page).getByRole("checkbox", { name: "Checks first" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(dialog(page).getByText("2 agents for a task")).toBeVisible();
  await expect(fact(page)).toHaveAccessibleName("Workflow: Your own steps, you look, into main");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(fact(page)).toBeFocused();
  done();
});

test("a quick task has no pull request, and says why", async ({ page }) => {
  const done = await open(page, "WorkflowOpen");
  await expect(dialog(page).getByRole("checkbox", { name: "You look" })).toBeDisabled();
  await dialog(page).getByRole("button", { name: "Where it lands" }).click();
  const pull = page.getByRole("option", { name: /^Pull request to main/ });
  await expect(pull.locator("[aria-disabled=true]")).toContainText("Each task needs a ticket there.");
  done();
});

test("with checks the person can let it land by itself", async ({ page }) => {
  const done = await open(page, "WorkflowOpenChecks");
  await expect(dialog(page).getByText("4 agents for a task")).toBeVisible();
  await dialog(page).getByRole("checkbox", { name: "You look" }).focus();
  await page.keyboard.press("Space");
  await expect(fact(page)).toHaveAccessibleName("Workflow: With checks, into main by itself");
  done();
});

test("where each task needs a ticket none is quick", async ({ page }) => {
  const done = await open(page, "WorkflowTicket");
  await expect(dialog(page).getByRole("radio", { name: "Quick" })).toBeDisabled();
  await expect(dialog(page).getByRole("radio", { name: "With Checks" })).toBeFocused();
  done();
});

test("the dialog fits a narrow window", async ({ page }) => {
  const done = await open(page, "WorkflowOpen", 420);
  const box = (await dialog(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(420);
  expect(await dialog(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  done();
});

const STEPS = ["You ask", "Checks first", "Build", "Clean commits", "Test", "You look", "Whole suite"];

for (const [scene, last, off, agents] of [
  ["WorkflowTeam", "Lands", ["Checks first", "Clean commits", "Test"], "1 agent for a task"],
  ["WorkflowTeamChecks", "Lands", [], "4 agents for a task"],
  ["WorkflowTeamPulls", "Pull request", [], "4 agents for a task"],
] as const)
  test(`${scene} tells the steps in their order`, async ({ page }) => {
    const done = await open(page, scene);
    await expect(steps(page)).toHaveText([...STEPS, last]);
    await expect(team(page).locator("[data-off] b")).toHaveText([...off]);
    await expect(team(page).getByText(agents)).toBeVisible();
    done();
  });

for (const scene of ["WorkflowTeam", "WorkflowTeamChecks", "WorkflowTeamPulls"])
  for (const width of [1440, 900])
    test(`Edit moves nothing in ${scene}, ${width}`, async ({ page }) => {
      const done = await open(page, scene, width);
      // Within the part and right below it: the head of the page may take a second line for its buttons.
      const places = () =>
        team(page).evaluate((root) => {
          const from = root.querySelector('section[aria-label="Workflow"]')!.getBoundingClientRect();
          return [...root.querySelectorAll("[data-step], [data-step] b, [role=columnheader]")].map((el) => {
            const { x, y } = el.getBoundingClientRect();
            const { height } = el.closest("[data-step]")?.getBoundingClientRect() ?? { height: 0 };
            return [x - from.x, y - from.y, height].map(Math.round);
          });
        });
      const before = await places();
      await team(page).getByRole("button", { name: "Edit", exact: true }).click();
      await expect(team(page).getByRole("radio", { name: "With Checks" })).toBeVisible();
      expect(await places()).toEqual(before);
      done();
    });

test("the Team page changes the workflow with its other fields", async ({ page }) => {
  const done = await open(page, "WorkflowTeamEdit");
  await team(page).getByRole("radio", { name: "With Checks" }).click();
  await expect(team(page).getByText("4 agents for a task")).toBeVisible();
  await team(page).getByRole("button", { name: "Save" }).click();
  await expect(team(page).getByRole("checkbox")).toHaveCount(0);
  await expect(team(page).locator("[data-off]")).toHaveCount(0);
  done();
});

test("the limits have what a quick task may take", async ({ page }) => {
  const done = await open(page, "WorkflowLimit");
  await expect(page.locator('[data-limit="quickTokens"]')).toContainText("150k tokens");
  done();
});

test("the limit of a quick task is changed with the others", async ({ page }) => {
  const done = await open(page, "WorkflowLimitEdit");
  const cap = page.getByRole("textbox", { name: "Tokens for a quick task, in thousands" });
  await cap.fill("5");
  await expect(page.getByRole("alert")).toContainText("Type 10 or more");
  await cap.fill("200");
  await cap.press("Enter");
  await expect(page.locator('[data-limit="quickTokens"]')).toContainText("200k tokens");
  await expect(page.getByText("The limits are changed.").first()).toBeVisible();
  done();
});
