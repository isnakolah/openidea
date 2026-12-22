/** Software Factory: every screen opens on its sample, and the owner's main steps work from the keyboard. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const SCREENS = {
  board:
    "Board BoardDark BoardEmpty BoardLong FirstBoard Briefing PlanTalk Morning TeamView Routing LeadOffline Decisions3 SessionCard Closed",
  task: "TaskPlanned TaskBuilding TaskTyping TaskHandoff TaskTesting TaskReturn TaskScope TaskGrant TaskPassed TaskHistory TaskDone TaskUnavailable TaskInterrupted TaskDark Handoffs Decision GrantDenied OwnerException Links",
  setup: "Welcome NewFactory Enable Rebuild Activation HostChoice QuipuLinked",
  manage:
    "Sources MissingRunner Cli Resources Memory ManualEdits Restore Resume Reconnect Retro GoalMet GrantLedger Delegation SkillsView SkillUpdate KindsTwo",
  design: "DesignStart DesignBook DesignChange DesignChoose",
  game: "CoinBoard CoinTask CoinReturn CoinPin CoinRound CoinRestore",
};

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

for (const [area, screens] of Object.entries(SCREENS))
  for (const screen of screens.split(" "))
    test(`${area}: ${screen} opens`, async ({ page }) => (await open(page, screen))());

test("the board's five columns fit a small window", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  const done = await open(page, "BoardSmall");
  const lanes = page.locator("[data-lane]");
  await expect(lanes).toHaveCount(5);
  for (const lane of await lanes.all()) await expect(lane).toBeInViewport({ ratio: 0.99 });
  done();
});

test("a board that lands by pull request keeps its six columns on one row", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  const done = await open(page, "PullRequests");
  const lanes = page.locator("[data-lane]");
  await expect(lanes).toHaveCount(6);
  const tops = await lanes.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  done();
});

test("Jira tickets stand in their columns, apart from the team's work, until they are handed over", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  const done = await open(page, "JiraTickets");
  const ticket = (key: string) => page.locator("[data-card]", { hasText: key });
  await expect(page.locator("[data-lane=planned] [data-mirror]")).toHaveCount(1);
  await expect(page.locator("[data-lane=review] [data-mirror]")).toHaveCount(2);
  await expect(page.locator("[data-lane=testing] [data-mirror]")).toHaveCount(1);
  await expect(ticket("CRT-819").getByText("Following")).toBeVisible();
  // The team's own planned work comes first.
  const planned = await page
    .locator("[data-lane=planned] [data-card]")
    .evaluateAll((els) => els.map((el) => el.hasAttribute("data-mirror")));
  expect(planned.at(-1)).toBe(true);
  expect(planned.indexOf(true)).toBe(planned.length - 1);
  await ticket("CRT-692").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Hand to Team" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Open in Jira" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Priority" })).toHaveCount(0);
  done();
});

test("back to the board, and a card opens its task from the keyboard", async ({ page }) => {
  const done = await open(page, "TaskTesting");
  await page.keyboard.press("Meta+[");
  const card = page.locator("[data-lane=testing]").getByRole("button", { name: /Finish mobile checkout/ });
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Check 2 failed on candidate A")).toBeVisible();
  await expect(page.getByText("Everyone on #42")).toBeVisible();
  done();
});

test("a decision is answered from the keyboard and the message box is next", async ({ page }) => {
  const done = await open(page, "Board");
  await expect(page.getByText("1 decision")).toBeVisible();
  await page.getByRole("button", { name: "Allow for #50 only" }).press("Enter");
  await expect(page.getByRole("button", { name: "Allow for #50 only" })).toHaveCount(0);
  await expect(page.getByText("1 decision")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Message to Lead" })).toBeFocused();
  done();
});

test("a design is chosen between A and B", async ({ page }) => {
  const done = await open(page, "DesignChoose");
  await page.getByRole("button", { name: "Choose A" }).press("Enter");
  await expect(page.getByRole("button", { name: "Choose A" })).toHaveCount(0);
  done();
});

test("a project another tool runs says what a move would bring and changes nothing", async ({ page }) => {
  await page.goto("/?factory=QuipuLinked");
  await expect(page.locator("html")).toHaveAttribute("data-factory-scene", "open");
  await expect(page.getByText("2 cards are not settled")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sync Now" })).toBeVisible();
  await page.getByRole("button", { name: "Plan a Move…" }).click();
  const plan = page.getByRole("dialog", { name: "Plan a Move" });
  await expect(plan.getByText("Print labels in batches")).toBeVisible();
  await expect(plan.getByText("Finish these there first")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(plan).toBeHidden();
  await expect(page.getByRole("button", { name: "Plan a Move…" })).toBeFocused();
});
