/** Health in Work › Factory: the rules in effect, what the Lead proposes for them, and the box under the page. */
import type { Page } from "@playwright/test";
import { expect, runFromNews, test } from "./fixtures";

const SCENES = [
  "FactoryRules",
  "FactoryRulesLight",
  "FactoryManyRules",
  "FactoryAsk",
  "FactoryProposal",
  "FactoryProposalLight",
  "FactoryReword",
  "MotionHealthAsk",
] as const;
const GUEST = "Start with what the guest notices";
const PROPOSED = `New wording: ${GUEST}`;
const FREE = "Tell the Lead a rule, or ask why something keeps happening";

async function open(page: Page, screen: string, width = 1440, motion: "reduce" | "no-preference" = "reduce") {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.emulateMedia({ reducedMotion: motion });
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  await expect(part(page, "In effect")).toBeVisible();
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const part = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const rule = (page: Page, name: string) =>
  page.locator("li[data-rule]").filter({ has: page.getByRole("heading", { name, exact: true }) });
const proposal = (page: Page) => page.locator("li[data-row]").filter({ has: heading(page, PROPOSED) });
const box = (page: Page) => page.getByRole("textbox", { name: "Message the Lead about Health" });
const wording = (page: Page) => page.getByRole("textbox", { name: "Wording of the rule" });
const about = (page: Page) => page.getByRole("group", { name: "You ask about this" });

/** Chosen from the menu of a rule. */
async function choose(page: Page, name: string, item: string | RegExp) {
  await rule(page, name).hover();
  await page.getByRole("button", { name: `More: ${name}`, exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

/** What of the page is wider than its place. */
const wide = (page: Page) =>
  page.getByRole("heading", { name: "Health", level: 1 }).evaluate((h) => {
    const frame = h.closest("[data-mo-page]")!;
    const edge = frame.getBoundingClientRect().right;
    const clipped = (el: Element) => {
      for (let at = el.parentElement; at && at !== frame; at = at.parentElement)
        if (getComputedStyle(at).overflowX !== "visible") return true;
      return false;
    };
    return [...frame.querySelectorAll<HTMLElement>("*")]
      .filter((el) => el.getClientRects().length > 0 && !el.closest("[aria-hidden=true]") && !clipped(el))
      .filter((el) => el.getBoundingClientRect().right > edge + 1)
      .map((el) => `${el.tagName} ${el.className} ${el.textContent?.slice(0, 40)}`);
  });

for (const screen of SCENES)
  for (const width of [1440, 1100, 900])
    test(`${screen} fits ${width} pixels`, async ({ page }) => {
      const done = await open(page, screen, width);
      expect(await wide(page)).toEqual([]);
      // One box to the Lead: the page's own, or the one of the Lead's window.
      if (await page.locator("[data-toolwindow=agents]").isVisible()) await expect(box(page)).toHaveCount(0);
      else await expect(box(page)).toBeInViewport();
      done();
    });

test("the rules stand in groups, a line for each, and open in place", async ({ page }) => {
  const done = await open(page, "FactoryRules");
  for (const name of ["How the team works", "How it reports to you", "What it must not touch"])
    await expect(page.getByRole("list", { name, exact: true })).toBeVisible();
  await expect(page.getByLabel("Find a rule")).toHaveCount(0);
  await heading(page, GUEST).focus();
  await page.keyboard.press("Enter");
  await expect(heading(page, GUEST)).toHaveAttribute("aria-expanded", "true");
  await rule(page, GUEST).getByRole("button", { name: "Show Less" }).press("Enter");
  await expect(heading(page, GUEST)).toHaveAttribute("aria-expanded", "false");
  await expect(heading(page, GUEST)).toBeFocused();
  done();
});

test("many rules are found by their words", async ({ page }) => {
  const done = await open(page, "FactoryManyRules", 900);
  const find = page.getByLabel("Find a rule");
  await find.fill("tablet");
  await expect(rule(page, "Try it on the small tablet")).toBeVisible();
  await expect(rule(page, GUEST)).toHaveCount(0);
  await find.fill("bicycle");
  await expect(page.locator("li[data-rule]")).toHaveCount(0);
  await expect(page.getByText("No rule says that. Ask the Lead below, it can make one.")).toBeVisible();
  await find.press("Escape");
  await expect(rule(page, GUEST)).toBeVisible();
  done();
});

test("a rule is reworded from the keyboard and gets its old words back", async ({ page }) => {
  const done = await open(page, "FactoryRules");
  const words = "Start every finished task with what changes for the guest, in one sentence.";
  await choose(page, GUEST, "Change the Wording…");
  await expect(wording(page)).toBeFocused();
  const before = await wording(page).inputValue();
  await wording(page).fill(words);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(wording(page)).toHaveCount(0);
  await expect(rule(page, GUEST)).toContainText(words);
  await expect(rule(page, GUEST)).toContainText("You changed the wording just now.");
  await expect(page.getByRole("button", { name: `More: ${GUEST}`, exact: true })).toBeFocused();
  await runFromNews(page, "The new wording applies from the next task.", "Undo");
  await expect(rule(page, GUEST)).toContainText(before.slice(0, 60));
  await expect(rule(page, GUEST)).not.toContainText(words);
  done();
});

test("the wording that is being changed is left with Escape", async ({ page }) => {
  const done = await open(page, "FactoryReword", 900);
  await expect(wording(page)).toBeVisible();
  const words = await wording(page).inputValue();
  await wording(page).press("Escape");
  const asks = page.getByRole("dialog", { name: "Discard your changes?" });
  await expect(asks.getByRole("button", { name: "Keep Editing" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(asks).toHaveCount(0);
  await expect(wording(page)).toHaveValue(words);
  await wording(page).press("Escape");
  await asks.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(wording(page)).toHaveCount(0);
  done();
});

test("a rule is removed and put back", async ({ page }) => {
  const done = await open(page, "FactoryRules");
  await choose(page, GUEST, "Remove This Rule");
  await expect(rule(page, GUEST)).toHaveCount(0);
  await runFromNews(page, "Removed. It no longer applies to new tasks.", "Undo");
  await expect(rule(page, GUEST)).toBeVisible();
  done();
});

test("what is asked about stands in the box, and Backspace drops it", async ({ page }) => {
  const done = await open(page, "FactoryAsk");
  await expect(about(page)).toContainText(GUEST);
  await expect(box(page)).not.toHaveValue("");
  await box(page).fill("");
  await box(page).press("Backspace");
  await expect(about(page)).toHaveCount(0);
  await expect(box(page)).toHaveAttribute("placeholder", FREE);
  await rule(page, GUEST).hover();
  await page.getByRole("button", { name: `Ask the Lead About It: ${GUEST}`, exact: true }).click();
  await expect(about(page)).toContainText(GUEST);
  await expect(box(page)).toBeFocused();
  done();
});

test("beside the Lead's window there is one box, the Lead's, and what is asked about goes into it", async ({
  page,
}) => {
  const done = await open(page, "FactoryRules");
  await expect(box(page)).toHaveCount(0);
  await rule(page, GUEST).hover();
  await page.getByRole("button", { name: `Ask the Lead About It: ${GUEST}`, exact: true }).click();
  const lead = page.locator("[data-toolwindow=agents]");
  await expect(lead).toContainText(GUEST);
  await expect(box(page)).toHaveCount(0);
  done();
});

test("a proposal shows both wordings side by side, and one under the other where it is narrow", async ({ page }) => {
  const done = await open(page, "FactoryProposal");
  await expect(heading(page, PROPOSED)).toHaveAttribute("aria-expanded", "true");
  const [old, fresh] = [proposal(page).locator("del").first(), proposal(page).locator("ins").first()];
  await expect(old).toHaveCSS("text-decoration-line", "line-through");
  await expect(fresh).toHaveCSS("text-decoration-line", "underline");
  const sides = async () => {
    const [a, b] = [
      await proposal(page).getByText("Now", { exact: true }).boundingBox(),
      await proposal(page).getByText("New wording", { exact: true }).boundingBox(),
    ];
    return { beside: Math.abs(a!.y - b!.y) < 2, under: b!.y > a!.y + a!.height };
  };
  expect((await sides()).beside).toBe(true);
  await page.setViewportSize({ width: 700, height: 900 });
  await expect.poll(async () => (await sides()).under).toBe(true);
  done();
});

test("the new wording is taken, and taken back", async ({ page }) => {
  const done = await open(page, "FactoryProposalLight");
  await proposal(page).getByRole("button", { name: "Use the New Wording" }).last().click();
  await expect(proposal(page)).toHaveCount(0);
  await heading(page, GUEST).click();
  await expect(rule(page, GUEST)).toContainText("You changed the wording just now.");
  await runFromNews(page, "The new wording applies from the next task.", "Undo");
  await expect(proposal(page)).toBeVisible();
  done();
});

test("the old wording is kept", async ({ page }) => {
  const done = await open(page, "FactoryProposal");
  await proposal(page).getByRole("button", { name: "Keep the Old" }).click();
  await expect(proposal(page)).toHaveCount(0);
  await runFromNews(page, "The old wording stays. The Lead is told.", "Undo");
  await expect(proposal(page)).toBeVisible();
  done();
});

test("what is written leaves the box, and what the Lead makes of it opens in the list", async ({ page }) => {
  const done = await open(page, "MotionHealthAsk", 1440, "no-preference");
  await expect(about(page)).toContainText(GUEST);
  const words = await box(page).inputValue();
  await box(page).press("Enter");
  await expect(box(page)).toHaveValue("");
  await expect(about(page)).toHaveCount(0);
  // What leaves is drawn once more, over the page.
  await expect(page.getByText(`You: ${words}`).first()).toBeVisible();
  await expect(heading(page, PROPOSED)).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("Lead is reading it")).toHaveCount(0);
  await expect(proposal(page)).toBeInViewport();
  // Nothing on its way is left over the page.
  await expect(page.locator("[data-mo-layer] > *")).toHaveCount(0);
  done();
});
