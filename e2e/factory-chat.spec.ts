/** The chat under a task's page: where the words go, what is attached, and question and answer over the box. */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const QUESTION = "Can we do it without changing the API?";

async function open(page: Page, screen: string, width = 1440, height = 900) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  await expect(form(page)).toBeVisible();
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const form = (page: Page) => page.getByRole("form", { name: "Write a Comment" });
const box = (page: Page) => form(page).getByRole("textbox");
const pill = (page: Page, name: string) => form(page).getByRole("button", { name, exact: true });
const attached = (page: Page) => form(page).locator("[data-attached]");
const exchange = (page: Page) => page.getByRole("log", { name: "Your message and its answer" });
const activity = (page: Page) => page.getByRole("region", { name: "Activity", exact: true });
const lead = (page: Page) => page.locator("[data-toolwindow=agents]");
const fromIda = (page: Page) =>
  activity(page).locator("[data-type=comment]").filter({ hasText: "when the shop opens again" });

async function turnTo(page: Page, theme: "dark" | "light") {
  await page.evaluate(async (name) => {
    const path = "/src/workbench/theme.ts";
    await (await import(path)).setTheme(name);
  }, theme);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

/** Buttons and rows of the chat that reach over the box's edges, or over each other. */
const crowded = (page: Page) =>
  form(page).evaluate((el) => {
    const edge = el.getBoundingClientRect();
    const buttons = [...el.querySelectorAll("button")].map((b) => ({
      name: b.getAttribute("aria-label") ?? b.textContent,
      at: b.getBoundingClientRect(),
    }));
    const out = buttons.filter(({ at }) => at.left < edge.left || at.right > edge.right || at.bottom > edge.bottom);
    const over = buttons.filter((a, i) =>
      buttons
        .slice(i + 1)
        .some(
          (b) =>
            a.at.left < b.at.right - 1 &&
            b.at.left < a.at.right - 1 &&
            a.at.top < b.at.bottom - 1 &&
            b.at.top < a.at.bottom - 1,
        ),
    );
    return [...out, ...over].map((b) => b.name);
  });

/** Nothing lies over it: what is under each corner of `what` is `what` or in it. */
const isClear = (what: Locator) =>
  what.evaluate((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    const corners = [left + 3, right - 3].flatMap((x) => [top + 3, bottom - 3].map((y) => [x, y] as const));
    return corners.every(([x, y]) => {
      const at = document.elementFromPoint(x, y);
      return at !== null && (el.contains(at) || at.contains(el));
    });
  });

test.describe("at rest", () => {
  // A thing on its way is in the page twice.
  test.use({ reducedMotion: "reduce" });

  test("a comment is attached, and the box says where the words go", async ({ page }) => {
    const done = await open(page, "TaskChat");
    await expect(attached(page)).toContainText("Ida Holm");
    await expect(pill(page, "Team")).toHaveAttribute("aria-pressed", "true");
    await expect(form(page).getByRole("status")).toHaveText("To the Lead");
    await expect(form(page).getByRole("status")).toHaveAttribute("data-tooltip", "Goes to the Lead, with the comment");
    await expect(box(page)).toHaveValue(QUESTION);
    await pill(page, "Jira").press("Enter");
    await expect(form(page).getByRole("status")).toHaveText("To Ida Holm");
    await expect(box(page)).toHaveAttribute("placeholder", "Comment in CRT-733");
    done();
  });

  test("the chat is docked under the page, 780 px wide at most", async ({ page }) => {
    const done = await open(page, "TaskChat");
    const dock = (await form(page).boundingBox())!;
    const page52 = (await page.locator("[data-task-scroll]").boundingBox())!;
    expect(dock.width).toBeLessThanOrEqual(732);
    expect(dock.y).toBeGreaterThanOrEqual(page52.y + page52.height);
    done();
  });

  test("the words stand over the box while the Lead writes", async ({ page }) => {
    const done = await open(page, "TaskChatWriting");
    await expect(exchange(page)).toContainText(QUESTION);
    await expect(exchange(page)).toContainText("is writing");
    await expect(box(page)).toHaveValue("");
    await expect(box(page)).toBeEditable();
    // It is no row of the activity meanwhile.
    await expect(activity(page).getByText(QUESTION, { exact: true })).toHaveCount(0);
    done();
  });

  test("the answer stands under the question, with a reply to post", async ({ page }) => {
    const done = await open(page, "TaskChatAnswer");
    await expect(exchange(page)).toContainText("Reply drafted for Ida Holm, in CRT-733");
    expect((await exchange(page).boundingBox())!.height).toBeLessThanOrEqual(340);
    await exchange(page).getByRole("button", { name: "Post in CRT-733" }).press("Enter");
    await expect(exchange(page)).toContainText("Posted in CRT-733 as you");
    await expect(page.getByRole("status").filter({ hasText: "Posted in Jira as you." })).toBeVisible();
    await expect(box(page)).toBeFocused();
    done();
  });

  test("a drafted reply is changed in the box before it is posted", async ({ page }) => {
    const done = await open(page, "TaskChatAnswer");
    await exchange(page).getByRole("button", { name: "Edit First" }).press("Enter");
    await expect(box(page)).toBeFocused();
    await expect(box(page)).not.toHaveValue("");
    await expect(pill(page, "Jira")).toHaveAttribute("aria-pressed", "true");
    await expect(attached(page)).toContainText("Ida Holm");
    await page.keyboard.type(" More today.");
    await page.keyboard.press("Enter");
    await expect(box(page)).toHaveValue("");
    await expect(fromIda(page)).toContainText("More today.");
    // What was asked goes up into the activity.
    await expect(exchange(page)).toHaveCount(0);
    await expect(activity(page).getByText(QUESTION, { exact: true })).toBeVisible();
    done();
  });

  test("a reply that could not be posted loses neither its words nor the Lead's draft", async ({ page }) => {
    const done = await open(page, "TaskChatAnswer");
    await exchange(page).getByRole("button", { name: "Edit First" }).press("Enter");
    await box(page).fill("Good idea. It is being added, more today.");
    await page.evaluate(async () => {
      const path = "/src/features/factory/sample/client.ts";
      const { sampleClient } = await import(path);
      const act = sampleClient.act;
      sampleClient.act = (action: { type: string }) =>
        action.type === "commentPostNow"
          ? Promise.reject(new Error("Jira did not respond in time"))
          : act.call(sampleClient, action);
    });
    await box(page).press("Enter");
    await expect(page.getByText("Jira did not respond in time").first()).toBeVisible();
    await expect(box(page)).toHaveValue("Good idea. It is being added, more today.");
    await expect(attached(page)).toContainText("Ida Holm");
    await expect(exchange(page)).toContainText("Reply drafted for Ida Holm, in CRT-733");
    await expect(exchange(page).getByRole("button", { name: "Post in CRT-733" })).toBeEnabled();
    done();
  });

  test("closed, question and answer are rows of the activity", async ({ page }) => {
    const done = await open(page, "TaskChatAnswer");
    await exchange(page).getByRole("button", { name: "Close" }).press("Enter");
    await expect(exchange(page)).toHaveCount(0);
    await expect(activity(page).getByText(QUESTION, { exact: true })).toBeVisible();
    await expect(box(page)).toBeFocused();
    done();
  });

  test("a reply in Jira stands under its comment, and nothing over the box", async ({ page }) => {
    const done = await open(page, "TaskChatJira");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(fromIda(page)).toContainText("It is being added, more today.");
    await expect(exchange(page)).toHaveCount(0);
    done();
  });

  test("a reply in Jira is posted from the keyboard, and Undo takes it back", async ({ page }) => {
    const done = await open(page, "TaskChat");
    await pill(page, "Jira").press("Space");
    await box(page).fill("We are looking into it.");
    await box(page).press("Enter");
    await expect(box(page)).toHaveValue("");
    await expect(fromIda(page)).toContainText("We are looking into it.");
    await page
      .getByRole("status")
      .filter({ hasText: "Posted in Jira as you." })
      .getByRole("button", { name: "Undo" })
      .press("Enter");
    await expect(fromIda(page)).not.toContainText("We are looking into it.");
    // The words are in the box again, to be corrected.
    await expect(box(page)).toHaveValue("We are looking into it.");
    done();
  });

  test("a question is asked, answered and closed with the keyboard alone", async ({ page }) => {
    const done = await open(page, "MotionChat");
    await box(page).focus();
    await page.keyboard.press("Enter");
    await expect(box(page)).toHaveValue("");
    await expect(box(page)).toBeFocused();
    await expect(exchange(page)).toContainText(QUESTION);
    // The next words can be written while the answer comes.
    await page.keyboard.type("And");
    await expect(exchange(page)).not.toContainText("is writing");
    await expect(box(page)).toHaveValue("And");
    await exchange(page).getByRole("button", { name: "Close" }).focus();
    await page.keyboard.press("Space");
    await expect(exchange(page)).toHaveCount(0);
    await expect(box(page)).toBeFocused();
    done();
  });

  test("Escape drops what is attached, then leaves the box", async ({ page }) => {
    const done = await open(page, "MotionAttach");
    const ask = fromIda(page).getByRole("button", { name: "Reply or Ask About It" });
    await ask.focus();
    await page.keyboard.press("Enter");
    await expect(attached(page)).toContainText("Ida Holm");
    await expect(box(page)).toBeFocused();
    await expect(pill(page, "Jira")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(attached(page)).toHaveCount(0);
    await expect(box(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-task-scroll]")).toBeFocused();
    done();
  });

  test("someone on the team is named from the keyboard", async ({ page }) => {
    const done = await open(page, "Comments");
    await box(page).focus();
    await page.keyboard.type("please @t");
    await expect(page.getByRole("listbox", { name: "Mention someone" }).getByRole("option")).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(box(page)).toHaveValue("please @Tester-1 ");
    await page.keyboard.type("look again?");
    await page.keyboard.press("Enter");
    await expect(exchange(page)).toContainText("look again?");
    done();
  });

  test("words for Jira are improved and taken back before they are posted", async ({ page }) => {
    const done = await open(page, "Comments");
    await page.evaluate(async () => {
      // The module as the app imports it: a dev server that has seen edits serves it under a longer address.
      const importer = await (await fetch("/src/features/factory/shared/improve.ts")).text();
      const path = /"(\/src\/platform\/actions\.ts[^"]*)"/.exec(importer)![1]!;
      const { registerActions } = await import(path);
      registerActions([
        {
          id: "agents.askAside",
          title: "Ask",
          run: ({ arg }: { arg: { onAnswer: (answer: string) => void } }) =>
            arg.onAnswer("Thanks, Ida. I answer today."),
        },
      ]);
    });
    await pill(page, "Jira").press("Enter");
    await box(page).fill("thx ida, will answer today");
    await form(page).getByRole("button", { name: "Improve With Claude" }).press("Enter");
    await expect(box(page)).toHaveValue("Thanks, Ida. I answer today.");
    await form(page).getByRole("button", { name: "Undo Improve" }).press("Enter");
    await expect(box(page)).toHaveValue("thx ida, will answer today");
    await expect(box(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(box(page)).toHaveValue("");
    await expect(activity(page)).toContainText("thx ida, will answer today");
    done();
  });

  test("a long text grows the box and shows its last line", async ({ page }) => {
    const done = await open(page, "Comments");
    const low = (await box(page).boundingBox())!.height;
    await box(page).fill(Array.from({ length: 4 }, (_, i) => `Line ${i + 1}`).join("\n"));
    await expect.poll(async () => (await box(page).boundingBox())!.height).toBeGreaterThan(low + 40);
    expect(await box(page).evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThan(2);
    done();
  });

  for (const [width, height] of [
    [1440, 900],
    [1100, 600],
    [900, 900],
  ] as const)
    test(`the chat covers nothing that has the keyboard, ${width} wide`, async ({ page }) => {
      const done = await open(page, "TaskChatAnswer", width, height);
      await expect(box(page)).toBeInViewport({ ratio: 1 });
      await box(page).focus();
      const focused = page.locator(":focus");
      for (const key of [...Array<string>(28).fill("Shift+Tab"), ...Array<string>(28).fill("Tab")]) {
        // oxlint-disable-next-line no-await-in-loop -- one keyboard
        await page.keyboard.press(key);
        // oxlint-disable-next-line no-await-in-loop -- as above
        await expect.poll(() => isClear(focused), { message: `after ${key}` }).toBe(true);
      }
      done();
    });

  for (const screen of ["TaskChat", "TaskChatWriting", "TaskChatAnswer", "TaskChatJira"])
    for (const theme of ["dark", "light"] as const)
      test(`${screen} fits 900 px beside the Lead in ${theme}`, async ({ page }) => {
        const done = await open(page, screen, 900);
        await turnTo(page, theme);
        await expect(lead(page)).toBeVisible();
        expect(await crowded(page)).toEqual([]);
        await expect(form(page)).toBeInViewport({ ratio: 1 });
        const over = await form(page).evaluate((el) => {
          const dock = el.parentElement!;
          return dock.scrollWidth - dock.clientWidth;
        });
        expect(over).toBeLessThanOrEqual(0);
        done();
      });
});

test.describe("on the way", () => {
  test.use({ reducedMotion: "no-preference" });

  test("closed, both parts go up into their rows", async ({ page }) => {
    const done = await open(page, "MotionChat");
    await box(page).press("Enter");
    await expect(exchange(page).locator("[data-answer]")).toHaveCount(1);
    const parts = await exchange(page)
      .locator("[data-mo-to]")
      .evaluateAll((all) => all.map((el) => ({ ...(el as HTMLElement).dataset })));
    expect(parts).toHaveLength(2);
    await exchange(page).getByRole("button", { name: "Close" }).press("Enter");
    for (const { mo, moTo } of parts)
      // oxlint-disable-next-line no-await-in-loop -- one page
      await expect(activity(page).locator(`[data-mo="${moTo}"]`)).toHaveAttribute("data-mo-from", mo!);
    await expect(exchange(page)).toHaveCount(0);
    done();
  });

  test("the box is empty and has the keyboard while the words are on their way", async ({ page }) => {
    const done = await open(page, "MotionChat");
    await box(page).press("Enter");
    await expect(box(page)).toHaveValue("");
    await expect(box(page)).toBeFocused();
    await page.keyboard.type("Next");
    await expect(box(page)).toHaveValue("Next");
    await expect(exchange(page).getByText(QUESTION)).toBeVisible();
    done();
  });

  test("the box follows its text at once while the person types", async ({ page }) => {
    const done = await open(page, "MotionAttach");
    await box(page).focus();
    const low = (await box(page).boundingBox())!.height;
    await page.keyboard.type("one");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("two");
    expect((await box(page).boundingBox())!.height).toBeGreaterThan(low);
    const moving = await form(page).evaluate((el) => el.parentElement!.getAnimations().length);
    expect(moving).toBe(0);
    done();
  });
});
