/** The Lead's side window: one conversation on every page, and what waits for the person over its box. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string, reducedMotion: "reduce" | "no-preference" = "reduce") {
  // What leaves is still drawn for a moment; only the tests of the motion itself look at that.
  await page.emulateMedia({ reducedMotion });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const side = (page: Page) => page.locator("[data-toolwindow=agents]");
const dock = (page: Page) => side(page).getByRole("region", { name: "Needs you" });
/** The number the board and the status bar say too. */
const needs = (page: Page) => dock(page).getByRole("heading", { level: 4 });
const box = (page: Page) => side(page).getByRole("textbox", { name: "Message", exact: true });
const context = (page: Page) => side(page).getByRole("group", { name: "The Lead sees what is on your screen" });

/** What the sample was asked last. */
const asked = (page: Page) =>
  page.evaluate(async () => {
    const path = "/src/features/factory/sample/scene.ts";
    const { currentScene } = await import(path);
    const last = currentScene().factory.leadTalk.at(-1);
    return { text: last.text as string, about: last.about };
  });

for (const screen of ["Lead", "LeadLight", "LeadTask", "LeadWorktree", "LeadHandover", "LeadDown", "LeadList"])
  test(`${screen} opens with the same dock`, async ({ page }) => {
    const done = await open(page, screen);
    await expect(needs(page)).toHaveText("3 need you");
    // The comment is on a task the number has already: it is a row, not one more.
    await expect(dock(page).getByRole("listitem")).toHaveCount(4);
    await expect(dock(page)).not.toContainText("to see to");
    done();
  });

test("the board's window says who it is, where the plan stands and what waits in Health", async ({ page }) => {
  const done = await open(page, "Lead");
  await expect(side(page).getByRole("button", { name: /^Lead/ })).toContainText("the whole board");
  await expect(side(page).getByRole("button", { name: "3 suggestions wait in Health", exact: true })).toHaveCount(1);
  await expect(context(page)).toHaveCount(0);
  const plan = side(page).getByRole("button", { name: /^Plan.*stage 5 of 9/ });
  const goal = side(page).getByText("Guests order and pay on a phone without help.");
  await expect(goal).toHaveCount(0);
  await plan.press("Enter");
  await expect(plan).toHaveAttribute("aria-expanded", "true");
  await expect(goal).toBeVisible();
  await expect(side(page)).toContainText("Payment rules, publishing, changes to the API");
  await expect(side(page)).toContainText("$21 so far. No limit is set.");
  await expect(page.locator("[data-lane=planned]")).toBeVisible();
  await plan.press("Space");
  await expect(goal).toHaveCount(0);
  await expect(plan).toBeFocused();
  done();
});

test("questions are answered from the dock with the keyboard, one after the other", async ({ page }) => {
  const done = await open(page, "Lead");
  await dock(page).getByRole("button", { name: "Allow for #50 Only" }).press("Enter");
  const next = dock(page).getByRole("group", { name: "Add opensAt to the refusal?" });
  await expect(next).toBeVisible();
  await expect(next.getByRole("heading")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(next.getByRole("button", { name: "Add It" })).toBeFocused();
  await expect(needs(page)).toHaveText("2 need you");
  // Escape leaves the words, not the window.
  const other = next.getByRole("button", { name: "Other…" });
  await other.press("Enter");
  await page.keyboard.type("Only the hour");
  await page.keyboard.press("Escape");
  await expect(other).toBeFocused();
  await expect(dock(page)).toBeVisible();
  await other.press("Enter");
  await expect(next.getByRole("textbox")).toHaveValue("Only the hour");
  await page.keyboard.press("Enter");
  await expect(next).toHaveCount(0);
  await expect(needs(page)).toHaveText("1 needs you");
  done();
});

test("what does not block can wait, and is brought back from where it says so", async ({ page }) => {
  const done = await open(page, "Lead");
  await expect(dock(page).getByRole("button", { name: "Later" })).toHaveCount(0);
  const asks = dock(page).getByRole("button", { name: /Noor Bakr asks on the pull request/ });
  await asks.press("Enter");
  await dock(page).getByRole("button", { name: "Later" }).press("Enter");
  await expect(asks).toHaveCount(0);
  await expect(needs(page)).toHaveText("3 need you");
  await dock(page).getByRole("button", { name: "1 put off" }).press("Enter");
  await expect(dock(page).getByRole("group", { name: /Noor Bakr asks/ })).toBeVisible();
  await expect(dock(page)).not.toContainText("put off");
  done();
});

test("a message from a task says where it was written, and may be about another one", async ({ page }) => {
  const done = await open(page, "LeadTask");
  await expect(context(page)).toContainText("ORD-733 Refuse orders after closing");
  await expect(side(page)).toContainText("Ask the Lead about ORD-733");
  await box(page).fill("how is #50 going?");
  await box(page).press("Enter");
  await expect(side(page).getByRole("log")).toContainText("how is #50 going?");
  expect(await asked(page)).toMatchObject({ text: "how is #50 going?", about: { task: 52 } });
  await context(page).hover();
  await context(page).getByRole("button", { name: "Leave It Out" }).click();
  await expect(context(page)).toHaveCount(0);
  await expect(box(page)).toBeFocused();
  await box(page).fill("and the rest?");
  await box(page).press("Enter");
  await expect(side(page).getByRole("log")).toContainText("and the rest?");
  expect(await asked(page)).toMatchObject({ text: "and the rest?", about: null });
  done();
});

test("the newest message stays whole when the line over the box goes and comes back at once", async ({ page }) => {
  const done = await open(page, "LeadTask");
  await box(page).fill("how is #50 going?");
  await box(page).press("Enter");
  const talk = side(page).getByRole("log");
  await expect(talk).toContainText("how is #50 going?");
  const short = () => talk.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
  await expect.poll(short).toBeLessThan(2);
  const line = (await context(page).elementHandle())!;
  const moved = await talk.evaluate((el, line) => {
    const before = el.scrollTop;
    const { style } = line as HTMLElement;
    style.display = "none";
    // Laid out without the line: the browser moves the conversation.
    const without = el.scrollTop;
    style.display = "";
    return before - without;
  }, line);
  expect(moved).toBeGreaterThan(2);
  await expect.poll(short).toBeLessThan(2);
  await expect(side(page).getByRole("button", { name: "Jump to Latest" })).toHaveCount(0);
  done();
});

test("a page left out is named again after another one was looked at", async ({ page }) => {
  const done = await open(page, "LeadTask");
  const show = (task: number) =>
    page.evaluate(async (task) => {
      const path = "/src/platform/actions.ts";
      await (await import(path)).executeAction("factory.task.open", { task });
    }, task);
  await context(page).hover();
  await context(page).getByRole("button", { name: "Leave It Out" }).click();
  await expect(context(page)).toHaveCount(0);
  await show(50);
  await expect(context(page)).toContainText("#50 Card deposits");
  await show(52);
  await expect(context(page)).toContainText("ORD-733 Refuse orders after closing");
  done();
});

test("the conversations open with a click, and the arrows only move over them", async ({ page }) => {
  const done = await open(page, "Lead");
  await side(page).getByRole("button", { name: /^Lead/ }).click();
  const list = page.getByRole("tree", { name: "Conversations" });
  await expect(list).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(list).toBeVisible();
  await expect(page.locator("[data-lane=planned]")).toBeVisible();
  await list.getByText("#50 Card deposits").click();
  await expect(list).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Details", exact: true })).toBeVisible();
  done();
});

test("the header says all it has to say in a window of the usual width, in Chinese too", async ({ page }) => {
  const done = await open(page, "Lead");
  const words = side(page).locator("button[aria-expanded] small").first();
  const whole = () => words.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getClientRects().length === 1);
  expect(await whole()).toBe(true);
  await page.evaluate(async () => {
    const path = "/src/platform/i18n.ts";
    await (await import(path)).setLocale("zh");
  });
  await expect(words).toHaveText(/\p{Script=Han}/u);
  expect(await whole()).toBe(true);
  done();
});

test("what was handed to another task is said here, and opens there", async ({ page }) => {
  const done = await open(page, "LeadHandover");
  await page.evaluate(async () => {
    const path = "/src/platform/actions.ts";
    const { executeAction } = await import(path);
    await executeAction("factory.task.open", { task: 52 });
  });
  await expect(context(page)).toContainText("ORD-733 Refuse orders after closing");
  await side(page).getByRole("button", { name: "Your note is on #50, for the Builder" }).click();
  await expect(page.getByRole("heading", { name: /Card deposits/ })).toBeVisible();
  await expect(side(page).getByRole("log")).toContainText("tell its Builder that cash stays as it is");
  done();
});

test("a file in a task's worktree is named with the worktree", async ({ page }) => {
  const done = await open(page, "LeadWorktree");
  await expect(context(page)).toContainText("OrderService.cs, in worktree ORD-733");
  await expect(side(page)).toContainText("Message the Lead");
  const bar = page.getByRole("note").filter({ hasText: "fix/ORD-733-refuse-late-orders" });
  await expect(bar).toContainText("the worktree of ORD-733, read only until you choose Edit There");
  await bar.getByRole("button", { name: "Back to ORD-733" }).click();
  await expect(page.getByRole("complementary", { name: "Details", exact: true })).toBeVisible();
  done();
});

test("a file in a task's worktree takes no typing before Edit There, and does after", async ({ page }) => {
  const done = await open(page, "LeadWorktree");
  // The sample has no backend that opens projects: the window is told that it did.
  await page.evaluate(async () => {
    const paths = ["/src/platform/actions.ts", "/src/platform/project.ts"];
    const [{ registerActions }, { useProject }] = await Promise.all(paths.map((path) => import(path)));
    registerActions([
      {
        id: "file.openProjectPath",
        title: "Open Project Path",
        run: ({ arg }: { arg: { path: string } }) =>
          useProject.setState((s: { project: object }) => ({ project: { ...s.project, root: arg.path } })),
      },
    ]);
  });
  const text = page.locator(".cm-content").filter({ hasText: "class OrderService" });
  const line = text.locator(".cm-line").filter({ hasText: "var now = clock.Now;" });
  const readOnly = page.getByRole("note").filter({ hasText: "read only until you choose Edit There" });
  await expect(readOnly).toBeVisible();
  const before = await text.innerText();
  await line.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" // mine");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Backspace");
  expect(await text.innerText()).toBe(before);
  // The status bar's lock is no way around it.
  await expect(page.getByRole("button", { name: "Make file writable" })).toHaveCount(0);

  await readOnly.getByRole("button", { name: "Edit There" }).press("Enter");
  await expect(readOnly).toHaveCount(0);
  await expect(page.getByText("These are the files of ORD-733.")).toBeVisible();
  await expect(text).toBeFocused();
  // It goes on where the caret was.
  await page.keyboard.type(" // mine");
  await expect(line).toHaveText(/clock\.Now; \/\/ mine$/);

  await page.getByRole("button", { name: "Back to Your Files" }).click();
  await expect(page.getByText("These are the files of ORD-733.")).toHaveCount(0);
  done();
});

test("something taken to the Lead stands over the box and goes with the message", async ({ page }) => {
  const done = await open(page, "LeadTask");
  await page.evaluate(async () => {
    const path = "/src/features/factory/board/leadAsk.ts";
    const { askLeadAbout } = await import(path);
    askLeadAbout({ label: "A comment in ORD-733", text: "When do they open again?", task: 52 });
  });
  const quote = side(page).getByRole("group", { name: "You ask about this" });
  await expect(quote).toContainText("A comment in ORD-733");
  await expect(box(page)).toBeFocused();
  await page.keyboard.type("What do we answer?");
  await page.keyboard.press("Enter");
  await expect(quote).toHaveCount(0);
  expect(await asked(page)).toMatchObject({
    about: { quote: { label: "A comment in ORD-733", text: "When do they open again?", task: 52 } },
  });
  done();
});

test("a silent Lead is said on the board and in its window, and started again", async ({ page }) => {
  const done = await open(page, "LeadDown");
  await expect(side(page).getByRole("button", { name: /^Lead/ })).toContainText("not answering");
  await expect(side(page)).toContainText("Not delivered yet. It is sent when the Lead answers again");
  await expect(page.locator("[data-lane=planned]")).toBeVisible();
  const restart = page.getByRole("button", { name: "Restart the Lead on Opus 5.6" });
  await expect(restart).toHaveCount(1);
  await restart.press("Enter");
  await expect(restart).toHaveCount(0);
  await expect(page.locator("body")).not.toBeFocused();
  await expect(side(page).getByRole("button", { name: /^Lead/ })).toContainText("the whole board");
  done();
});

test("the window is hidden and comes back, and its button is lit only while it is there", async ({ page }) => {
  const done = await open(page, "MotionLead", "no-preference");
  const button = page.locator("[data-stripe-button=agents]");
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await side(page).hover();
  await side(page).getByRole("button", { name: "Hide", exact: true }).click();
  await expect(side(page)).toBeHidden();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await button.press("Enter");
  await expect(side(page)).toBeVisible();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  done();
});

test("what is sent joins the conversation, and is read and answered there", async ({ page }) => {
  const done = await open(page, "MotionAsk", "no-preference");
  const talk = side(page).getByRole("log");
  await box(page).fill("Which task is closest to done?");
  await box(page).press("Enter");
  await expect(talk.getByText("Which task is closest to done?")).toHaveCount(1);
  await expect(box(page)).not.toContainText("Which task is closest to done?");
  await expect(box(page)).toBeFocused();
  done();
});

test("beside Health the window names it, and what is asked goes with it", async ({ page }) => {
  const done = await open(page, "FactoryAsk");
  if (!(await side(page).isVisible())) await page.locator("[data-stripe-button=agents]").click();
  await expect(context(page)).toContainText("Health");
  await box(page).fill("Why does the first one matter?");
  await box(page).press("Enter");
  await expect(side(page).getByRole("log")).toContainText("Why does the first one matter?");
  expect(await asked(page)).toMatchObject({ about: { label: "Health", place: "health" } });
  done();
});

test("a file that could go either way waits without holding anything up", async ({ page }) => {
  const done = await open(page, "CommitAsk");
  if (!(await side(page).isVisible())) await page.locator("[data-stripe-button=agents]").click();
  const row = dock(page).getByRole("button", { name: /Keep the fixed clock in the settings for everyone\?/ });
  if (await row.count()) await row.press("Enter");
  const question = dock(page).getByRole("group", { name: "Keep the fixed clock in the settings for everyone?" });
  await expect(question).toContainText("Not blocking");
  await expect(question).toContainText("ORD-733");
  for (const name of ["Leave It Out", "Include It", "Move to Its Own Task"])
    await expect(question.getByRole("button", { name, exact: true })).toBeVisible();
  await expect(question.getByRole("button", { name: "Later" })).toHaveCount(0);
  await expect(needs(page)).toHaveText(/^\d need you$/);
  done();
});

for (const width of [1440, 1100, 900])
  test(`nothing in the window is wider than it at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const done = await open(page, "Lead");
    if (!(await side(page).isVisible())) await page.locator("[data-stripe-button=agents]").click();
    await expect(dock(page)).toBeVisible();
    expect(await side(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    done();
  });

test("an answer of the Lead is stopped, and asked for again, from the keyboard", async ({ page }) => {
  const done = await open(page, "LeadReading");
  const answer = side(page).locator("[data-lead-answer]");
  await expect(answer).toContainText("The Lead is reading…");
  await answer.getByRole("button", { name: "Stop", exact: true }).press("Enter");
  await expect(answer).toContainText("Not answered");
  await expect(answer).toContainText("You stopped it");
  await answer.getByRole("button", { name: "Try Again", exact: true }).press("Enter");
  await expect(answer).not.toContainText("Not answered");
  await expect(answer.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  done();
});

test("an answer that failed says why and is asked for again", async ({ page }) => {
  const done = await open(page, "LeadFailed");
  const answer = side(page).locator("[data-lead-answer]");
  await expect(answer).toContainText("The usage limit is reached");
  await answer.getByRole("button", { name: "Try Again", exact: true }).click();
  await expect(answer).not.toContainText("The usage limit is reached");
  done();
});
