/** The Work tab's board: what needs the person, what changed outside, Done, and the way through it by keys. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const card = (page: Page, id: number) => page.locator(`[data-card="${id}"]`);
/** The card itself: its name, which opens it. */
const named = (page: Page, id: number) => page.locator(`[data-card="${id}"] > button`);
const lane = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/** The counter over the board; the status bar says the same words. */
const needYou = (page: Page, count: number) =>
  page.locator("[data-work-tools]").getByRole("button", { name: `${count} need you`, exact: true });
/** A box ends on a fraction of a pixel. */
const WHOLE = 0.99;

test("a card that needs you opens its question, and the answer moves it on", async ({ page }) => {
  const done = await open(page, "Main");
  const needs = needYou(page, 3);
  await expect(needs).toBeVisible();
  await card(page, 50)
    .getByRole("button", { name: /Needs your/ })
    .click();
  const question = page.getByRole("dialog").filter({ hasText: "Allow a change to a payment rule?" });
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: "Allow for #50 Only" }).click();
  await expect(question).toBeHidden();
  await expect(card(page, 50).getByRole("button", { name: /Needs your/ })).toHaveCount(0);
  await expect(card(page, 50)).toContainText("You answered: Allow for #50 Only");
  await expect(needYou(page, 2)).toBeVisible();
  done();
});

test("the status bar opens the question that waits longest", async ({ page }) => {
  const done = await open(page, "Main");
  await page.getByRole("contentinfo").getByRole("button", { name: "3 need you" }).click();
  await expect(page.getByRole("dialog").filter({ hasText: "Open its pull request?" })).toBeVisible();
  done();
});

test("Done is a strip until it is opened, and the board then scrolls sideways", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  const done = await open(page, "Main");
  const rail = page.getByRole("button", { name: "Show Done, 7 tasks" });
  await expect(rail).toHaveAttribute("aria-expanded", "false");
  await rail.click();
  const column = lane(page, "Done");
  await expect(column.locator("[data-card]")).toHaveCount(7);
  await expect(column).toBeInViewport({ ratio: 0.99 });
  await expect(named(page, 46)).toBeFocused();
  const sideways = await column.evaluate((el) => el.parentElement!.scrollLeft);
  expect(sideways).toBeGreaterThan(0);
  await column.getByRole("button", { name: "Collapse Done" }).click();
  await expect(rail).toBeFocused();
  done();
});

test("only updates: the cards that changed outside, until they were looked at", async ({ page }) => {
  const done = await open(page, "Main");
  const updates = page.getByRole("button", { name: "3 updates" });
  await updates.click();
  await expect(updates).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-card]")).toHaveCount(3);
  await expect(card(page, 60).locator("[data-update=comment]")).toContainText("Noor Bakr Support gets about ten");
  await page.getByRole("button", { name: /^\d+ min ago$/ }).click();
  await page.getByRole("menuitem", { name: "Mark Everything as Seen" }).click();
  await expect(page.getByText("No card matches.")).toBeVisible();
  await page.getByRole("button", { name: "Show All Cards" }).click();
  await expect(card(page, 53)).toBeVisible();
  await expect(page.locator("[data-update]")).toHaveCount(0);
  done();
});

test("a search with no match says so and is cleared", async ({ page }) => {
  const done = await open(page, "Main");
  await named(page, 53).focus();
  await page.keyboard.press("Meta+f");
  const field = page.getByRole("textbox", { name: "Search cards" });
  await expect(field).toBeFocused();
  await field.fill("waiting");
  await expect(page.locator("[data-card]")).toHaveCount(1);
  await field.fill("loyalty");
  await expect(page.getByText("No card matches.")).toBeVisible();
  await page.getByRole("button", { name: "Show All Cards" }).click();
  await expect(field).toHaveCount(0);
  await expect(card(page, 49)).toBeVisible();
  done();
});

test("the arrows walk the cards, and the dots hold the rest", async ({ page }) => {
  const done = await open(page, "Main");
  await named(page, 53).focus();
  await page.keyboard.press("ArrowDown");
  await expect(named(page, 47)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(named(page, 49)).toBeFocused();
  await page.keyboard.press("End");
  await expect(named(page, 62)).toBeFocused();
  // The focused card shows a ring of its own.
  const ring = await card(page, 62).evaluate((el) => getComputedStyle(el).outlineWidth);
  expect(ring).toBe("2px");

  await card(page, 49).getByRole("button", { name: "More actions for Waiting list" }).click();
  await expect(page.getByRole("menuitem", { name: "Set Aside" })).toBeVisible();
  await page.keyboard.press("Escape");
  await named(page, 53).focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Move Down" }).click();
  await expect(lane(page, "Planned").locator("[data-card]").first()).toHaveAttribute("data-card", "47");
  done();
});

test("a paused factory says so and goes on", async ({ page }) => {
  const done = await open(page, "Paused");
  const line = page.locator("[data-toolwindow=agents] header").first();
  await expect(line.getByText("paused", { exact: true })).toBeVisible();
  await expect(page.getByText("Factory paused")).toBeVisible();
  await expect(page.locator("[data-paused-sign]")).toHaveCount(0);
  await line.getByRole("button", { name: "Resume the Factory" }).press("Enter");
  await expect(line.getByText("the whole board")).toBeVisible();
  await expect(line.getByRole("button", { name: "Pause the Factory" })).toBeFocused();
  done();
});

test("a paused factory says so over the page while the Lead's window is hidden", async ({ page }) => {
  const done = await open(page, "Paused");
  const lead = page.locator("[data-toolwindow=agents]");
  const sign = page.locator("[data-paused-sign]").filter({ visible: true });
  await lead.getByRole("button", { name: "Hide", exact: true }).click();
  await expect(sign.getByText("Paused", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "More Pages" }).click();
  await page.getByRole("menuitem", { name: "Plan", exact: true }).click();
  await expect(sign).toBeVisible();
  await sign.getByRole("button", { name: "Resume the Factory" }).click();
  await expect(sign).toHaveCount(0);
  await expect(page.getByText("Factory paused")).toHaveCount(0);
  done();
});

test("the first day and the first reading of Jira show the board they are for", async ({ page }) => {
  const first = await open(page, "Empty");
  await expect(lane(page, "Planned")).toContainText("Nothing planned. Ask the Lead for something.");
  first();
  const reading = await open(page, "Loading");
  await expect(page.getByText("Reading your Jira tickets. 14 of 31.")).toBeVisible();
  await expect(card(page, 49)).toBeVisible();
  await expect(page.locator("[aria-busy], [data-lane=testing]").first()).toBeVisible();
  reading();
});

for (const width of [1280, 1440])
  test(`all four columns and the Done strip are on screen beside the Lead at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const done = await open(page, "Main");
    await expect(page.locator("[data-toolwindow=agents]")).toBeVisible();
    for (const name of ["Planned", "Building", "Testing", "In review"])
      await expect(lane(page, name)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "Show Done, 7 tasks" })).toBeInViewport({ ratio: 1 });
    const board = await lane(page, "Planned").evaluate((el) => ({
      room: el.parentElement!.clientWidth,
      needs: el.parentElement!.scrollWidth,
    }));
    expect(board.needs).toBe(board.room);
    done();
  });

test("a project that merges its own work has no In review, and no card speaks of a pull request", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const done = await open(page, "BoardSmall");
  for (const name of ["Planned", "Building", "Testing"]) await expect(lane(page, name)).toBeInViewport({ ratio: 1 });
  await expect(lane(page, "In review")).toHaveCount(0);
  // The columns that are there share the whole width.
  const free = await lane(page, "Testing").evaluate((el) => {
    const rail = el.parentElement!.querySelector<HTMLElement>(":scope > button[data-lane=done]")!;
    return rail.getBoundingClientRect().left - el.getBoundingClientRect().right;
  });
  expect(Math.abs(free)).toBeLessThanOrEqual(2);
  await expect(
    page.locator("[data-card] [data-tooltip*='pull request'], [data-card] [data-tooltip*='Jira']"),
  ).toHaveCount(0);
  done();
});

test("in a small window the columns scroll, and the Done strip stays at the right edge", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  const done = await open(page, "Main");
  const rail = page.getByRole("button", { name: "Show Done, 7 tasks" });
  await expect(rail).toBeInViewport({ ratio: 1 });
  await lane(page, "In review").evaluate((el) => (el.parentElement!.scrollLeft = 9999));
  await expect(rail).toBeInViewport({ ratio: 1 });
  // Nothing of the last column is left under the strip.
  const last = (await lane(page, "In review").boundingBox())!;
  expect(last.x + last.width).toBeLessThanOrEqual((await rail.boundingBox())!.x + 1);
  done();
});

const views = (page: Page) => page.getByRole("navigation", { name: "Views" }).filter({ visible: true });

test("the same views are over every page of the Work tab, and Board is the board", async ({ page }) => {
  const done = await open(page, "Main");
  await page.getByRole("button", { name: "More Pages" }).click();
  await page.getByRole("menuitem", { name: "Plan", exact: true }).click();
  await expect(views(page).locator("[aria-current=page]")).toHaveText("Plan");
  await expect(page.getByRole("radiogroup", { name: "What to look at" }).filter({ visible: true })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Work" })).toBeVisible();
  await views(page).getByRole("button", { name: "Board" }).click();
  await expect(card(page, 53)).toBeVisible();
  await expect(views(page).locator("[aria-current=page]")).toHaveText("Board");
  done();
});

test("a view of the bar comes back on the page that was left there, and More Pages has the view itself", async ({
  page,
}) => {
  const done = await open(page, "DesignBook");
  const book = page.getByRole("toolbar", { name: "Design book" });
  const entry = page.getByRole("complementary", { name: "Checkout" });
  const current = views(page).locator("[aria-current=page]");
  await expect(entry).toBeVisible();
  await expect(current).toHaveText("Design");
  await views(page).getByRole("button", { name: "Board" }).click();
  await expect(current).toHaveText("Board");
  await expect(book).toBeHidden();
  await views(page).getByRole("button", { name: "Design" }).press("Enter");
  await expect(entry).toBeVisible();
  await expect(current).toHaveText("Design");
  await page.getByRole("button", { name: "More Pages" }).click();
  await page.getByRole("menuitem", { name: "Choose Designs" }).click();
  await expect(book).toBeHidden();
  await expect(current).toHaveText("Design");
  done();
});

test("views that find no room are under More Pages, and the Factory never is", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  const done = await open(page, "Main");
  await expect(views(page).getByRole("button", { name: "Browser" })).toBeHidden();
  await expect(views(page).getByRole("button", { name: /^Factory/ })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Filter Cards" })).toBeInViewport({ ratio: WHOLE });
  await page.getByRole("button", { name: "More Pages" }).click();
  await page.getByRole("menuitem", { name: "Browser", exact: true }).click();
  await expect(views(page).locator("[aria-current=page]")).toHaveText("Browser");
  await expect(views(page).locator("[aria-current=page]")).toBeInViewport({ ratio: 1 });
  done();
});

for (const screen of ["Main", "FactoryBoard", "CommitAsk"])
  test(`beside the Lead at 900 the counters of ${screen} are numbers on one line`, async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 800 });
    const done = await open(page, screen);
    await expect(page.locator("[data-toolwindow=agents]")).toBeVisible();
    const tools = page.locator("[data-work-tools]").filter({ visible: true });
    const needs = tools.getByRole("button", { name: /^\d+ needs? you$/ });
    // The words are its name; what is drawn is how many.
    expect(await needs.innerText()).toMatch(/^\s*\d+\s*$/);
    const sync = tools.locator("button[aria-haspopup=menu]").first();
    await expect(sync.locator("svg").first()).toBeVisible();
    expect((await sync.innerText()).trim()).toBe("");
    const middles = await tools.locator("button").evaluateAll((all) =>
      all.map((b) => {
        const { top, height } = b.getBoundingClientRect();
        return top + height / 2;
      }),
    );
    expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(1);
    await expect(tools.getByRole("button", { name: "Filter Cards" })).toBeInViewport({ ratio: WHOLE });
    const nav = (await views(page).boundingBox())!;
    expect(Math.abs(nav.y + nav.height / 2 - middles[0]!)).toBeLessThanOrEqual(2);
    await expect(page.locator("body")).not.toContainText("#ORD");
    done();
  });

test("a card is called by its ticket, and found by it", async ({ page }) => {
  const done = await open(page, "Main");
  await expect(card(page, 52)).toContainText("ORD-733");
  await expect(card(page, 52)).not.toContainText("#52");
  await expect(card(page, 49)).toContainText("#49");
  await named(page, 53).focus();
  await page.keyboard.type("ord-7");
  await expect(page.locator("[data-card] > button:focus")).toHaveCount(1);
  await expect(page.locator("[data-card]").filter({ has: page.locator("> button:focus") })).toContainText("ORD-7");
  await page.keyboard.press("Meta+f");
  await page.getByRole("textbox", { name: "Search cards" }).fill("ORD-733");
  await expect(page.locator("[data-card]")).toHaveCount(1);
  await expect(card(page, 52)).toBeVisible();
  await card(page, 52).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Ask the Lead About ORD-733" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Open ORD-733 in Jira" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("#ORD");
  done();
});

const withKey = (page: Page, key: string) =>
  page.locator("[data-card]").filter({ has: page.getByText(key, { exact: true }) });
const laneOf = (page: Page, key: string) =>
  withKey(page, key).evaluate((el) => el.closest<HTMLElement>("[data-lane]")!.dataset.lane);

test("a file that could go either way blocks nothing, and has its three answers", async ({ page }) => {
  const done = await open(page, "CommitAsk");
  await expect(needYou(page, 3)).toBeVisible();
  const badge = withKey(page, "ORD-733").getByRole("button", { name: "Needs your decision" });
  await badge.click();
  const question = page.getByRole("dialog").filter({ hasText: "ORD-733" });
  await expect(question.getByText("Not blocking")).toBeVisible();
  for (const name of ["Leave It Out", "Include It", "Move to Its Own Task"])
    await expect(question.getByRole("button", { name })).toBeVisible();
  await question.getByRole("button", { name: "Leave It Out" }).click();
  await expect(question).toBeHidden();
  await expect(badge).toHaveCount(0);
  await expect(needYou(page, 2)).toBeVisible();
  done();
});

for (const screen of ["Board", "BoardDark"])
  test(`a question of ${screen} says what its answer changes, and leads to the change`, async ({ page }) => {
    const done = await open(page, screen);
    await card(page, 50).getByRole("button", { name: "Needs your permission" }).click();
    const question = page.getByRole("dialog").filter({ hasText: "Allow the change to the payment rule?" });
    await expect(question.getByRole("listitem")).toHaveText([
      "Changes hold.ts: 8 lines added, 7 removed. Proposed, not applied.",
    ]);
    const size = await question.evaluate((el) => ({
      width: (el as HTMLElement).offsetWidth,
      room: el.clientWidth,
      needs: el.scrollWidth,
    }));
    expect(size.width).toBe(300);
    expect(size.needs).toBe(size.room);
    await question.getByRole("button", { name: "Show What It Changes" }).click();
    await expect(question).toHaveCount(0);
    done();
  });

test("an answered card goes on through the columns under the same name", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const done = await open(page, "MotionBoard");
  expect(await laneOf(page, "ORD-733")).toBe("review");
  await page.getByRole("button", { name: "Add It", exact: true }).first().click();
  // It goes through the last columns by itself, and Done is a strip.
  await expect(withKey(page, "ORD-733")).toHaveCount(0);
  await page.getByRole("button", { name: /^Show Done/ }).click();
  await expect.poll(() => laneOf(page, "ORD-733")).toBe("done");
  await expect(withKey(page, "ORD-733")).toHaveCount(1);
  done();
});

test("a ticket handed to the team becomes its card where it stands, and Undo takes it back", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const done = await open(page, "MotionHand");
  const ticket = withKey(page, "ORD-820");
  await expect(ticket).toHaveAttribute("data-mirror", "assigned");
  const lane = await laneOf(page, "ORD-820");
  await ticket.getByRole("button", { name: "Hand to Team" }).click();
  await expect(ticket).not.toHaveAttribute("data-mirror");
  expect(await laneOf(page, "ORD-820")).toBe(lane);
  const said = page.getByRole("status").filter({ hasText: "ORD-820 is handed to the team." });
  await expect(said).toBeVisible();
  await expect(said.getByRole("button", { name: "Undo" })).toHaveCount(1);
  await said.getByRole("button", { name: "Undo" }).click();
  await expect(ticket).toHaveAttribute("data-mirror", "assigned");
  await expect(ticket.locator("> button")).toBeFocused();
  done();
});

test("a card set aside gives the keyboard to the next one, and Undo brings it back", async ({ page }) => {
  const done = await open(page, "Main");
  await named(page, 49).focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Set Aside" }).click();
  await expect(card(page, 49)).toHaveCount(0);
  await expect(named(page, 62)).toBeFocused();
  await page.getByRole("status").filter({ hasText: "#49 is set aside." }).getByRole("button", { name: "Undo" }).click();
  await expect(card(page, 49)).toBeVisible();
  done();
});

test("a new task keeps its words when it is closed, and the search gives the keyboard back", async ({ page }) => {
  const done = await open(page, "Main");
  const add = page.getByRole("button", { name: "New Task" });
  await add.click();
  const title = page.getByRole("textbox", { name: "What do you want?" });
  await title.fill("Tips for the kitchen");
  await page.keyboard.press("Escape");
  await expect(title).toHaveCount(0);
  await expect(add).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(title).toHaveValue("Tips for the kitchen");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(add).toBeFocused();

  const search = page.getByRole("button", { name: "Search Cards" });
  await search.click();
  await expect(page.getByRole("textbox", { name: "Search cards" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
  done();
});

test("the board shows whole columns in a narrow window, and names the ones out of sight", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  const done = await open(page, "FactoryBoard");
  const away = page.getByRole("navigation", { name: "Columns out of view" });
  await expect(away.getByRole("button", { name: "Show In review" })).toBeVisible();
  const cut = () =>
    page.locator("[data-factory-board] section[data-lane]").evaluateAll((lanes) => {
      const box = lanes[0]!.parentElement!.getBoundingClientRect();
      const end = box.right - (box.width - lanes[0]!.parentElement!.clientWidth) - 40;
      return lanes.filter((l) => {
        const { left, right } = l.getBoundingClientRect();
        const seen = Math.min(right, end) - Math.max(left, box.left);
        return seen > 2 && seen < right - left - 2;
      }).length;
    });
  expect(await cut()).toBe(0);
  await away.getByRole("button", { name: "Show In review" }).press("Enter");
  await expect(page.locator("[data-lane=review]")).toBeInViewport({ ratio: 0.99 });
  await expect.poll(cut).toBe(0);
  done();
});

test("a paused board says what stopped, and its cards stay readable", async ({ page }) => {
  const done = await open(page, "Paused");
  const state = page.locator("[data-toolwindow=agents] header [data-paused-state]");
  await expect(state).toHaveAttribute("data-tooltip", /^The factory is paused\.[^]*Stopped: \d+ agents?\./);
  await expect(card(page, 49)).toContainText("Paused");
  await expect(card(page, 49)).toHaveCSS("opacity", "1");
  done();
});

test("⌘Z on the board takes back a card that was just set aside", async ({ page }) => {
  const done = await open(page, "FactoryBoard");
  await card(page, 53).getByRole("button").first().press("Shift+F10");
  await page.getByRole("menuitem", { name: "Set Aside" }).click();
  await expect(card(page, 53)).toHaveCount(0);
  // In a text field the stroke is about the words.
  await page.getByRole("button", { name: "Search Cards" }).press("Enter");
  await expect(page.getByRole("textbox", { name: "Search cards" })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(card(page, 53)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await card(page, 49).getByRole("button").first().focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(card(page, 53)).toBeVisible();
  done();
});
