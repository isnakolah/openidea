/** A task's activity: read like a ticket and answered from the keyboard; nothing is posted outside unasked. */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const SCREENS =
  "Comments CommentsReply CommentsSent CommentsWrite CommentsResolved ActivityFailed ActivityPermission ActivityHandover";

/** Designed in Islands Light; the others open dark. */
const LIGHT = new Set(["Comments", "CommentsSent"]);

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  await expect(activity(page)).toBeVisible();
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const activity = (page: Page) => page.getByRole("region", { name: "Activity", exact: true });
const card = (page: Page, who: string) => activity(page).getByRole("article", { name: `Comment by ${who}` });
const form = (page: Page) => page.getByRole("form", { name: "Write a Comment" });
const box = (page: Page) => form(page).getByRole("textbox", { name: /^(Leave a comment|Comment on)/ });
const press = (what: Locator, key = "Enter") => what.press(key);

/** Nothing lies over it: what is under each corner of `what` is `what` or in it. */
const isClear = (what: Locator) =>
  what.evaluate((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    const inside = [
      [left + 3, top + 3],
      [right - 3, top + 3],
      [left + 3, bottom - 3],
      [right - 3, bottom - 3],
    ] as const;
    return inside.every(([x, y]) => {
      const at = document.elementFromPoint(x, y);
      return at !== null && (el.contains(at) || at.contains(el));
    });
  });

for (const screen of SCREENS.split(" ").flatMap((s) => [s, `${s}${LIGHT.has(s) ? "Dark" : "Light"}`]))
  test(`${screen} opens`, async ({ page }) => (await open(page, screen))());

test("the activity is read from its last change of state, and opens at what waits", async ({ page }) => {
  const done = await open(page, "Comments");
  await expect(activity(page).getByRole("button", { name: "Add It" })).toBeInViewport();
  await expect(activity(page).getByText("It starts when a Builder is free.")).toHaveCount(0);
  await press(activity(page).getByRole("button", { name: "Show 12 earlier" }));
  await expect(activity(page).getByText("It starts when a Builder is free.")).toHaveCount(1);
  await expect(activity(page).locator("[data-diff=A]")).toContainText('return Refuse("Shop is closed");');
  const built = activity(page).getByRole("article", { name: "Builder, 14:31" });
  await expect(built).toContainText("Tester picked up, 14:32");
  done();
});

test("a failed check shows what was expected and who has it next", async ({ page }) => {
  const done = await open(page, "ActivityFailed");
  const run = activity(page).locator("[data-run]");
  await expect(run).toContainText("409 Conflict");
  await expect(run).toContainText("201 Created");
  await expect(activity(page)).toContainText("The Builder finishes a step on #49 first");
  await expect(activity(page).locator("[data-typing]")).toContainText("Tester is writing down what step 4 answered");
  done();
});

test("a permission is given in the activity and stays there", async ({ page }) => {
  const done = await open(page, "ActivityPermission");
  await press(activity(page).getByRole("button", { name: "Allow for #50 Only" }));
  const asked = activity(page).getByRole("article", { name: "Lead, 12:44" });
  await expect(asked).toContainText("You answered, 12:46");
  await expect(asked.getByRole("button", { name: "Decline" })).toHaveCount(0);
  done();
});

test("words the Lead passed on are the person's, and say where they come from", async ({ page }) => {
  const done = await open(page, "ActivityHandover");
  await expect(activity(page).getByRole("article", { name: "You, 15:07" })).toContainText("through the Lead, from #52");
  done();
});

test("a reply waits on its comment until it is posted", async ({ page }) => {
  const done = await open(page, "Comments");
  const noor = card(page, "Noor Bakr");
  await press(noor.getByRole("button", { name: "Reply on the Pull Request" }));
  await expect(noor.getByRole("textbox", { name: "Reply to Noor" })).toBeFocused();
  await page.keyboard.type("Good catch, we will add that case.");
  await page.keyboard.press("Enter");
  await expect(noor).toContainText("Reply waits for you");
  await expect(noor.locator("[data-draft]")).toContainText("not posted yet");
  await expect(noor.locator("[data-reply]")).toHaveCount(0);
  // The keyboard is where the decision is.
  await expect(noor.getByRole("button", { name: "Post on the Pull Request" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(noor.locator("[data-reply]")).toContainText("Good catch, we will add that case.");
  await expect(noor).toContainText("Answered");
  done();
});

test("Escape leaves a reply, and its words are there the next time", async ({ page }) => {
  const done = await open(page, "CommentsReply");
  const noor = card(page, "Noor Bakr");
  await noor.getByRole("textbox").press("Escape");
  await expect(noor.getByRole("textbox")).toHaveCount(0);
  const reply = noor.getByRole("button", { name: "Reply on the Pull Request" });
  await expect(reply).toBeFocused();
  await press(reply);
  await expect(noor.getByRole("textbox")).toHaveValue("Good catch, we will add that case.");
  done();
});

test("a comment goes to the team with a note", async ({ page }) => {
  const done = await open(page, "Comments");
  const noor = card(page, "Noor Bakr");
  await press(noor.getByRole("button", { name: "Send to the Team" }));
  await page.keyboard.type("01:00 is enough");
  await page.keyboard.press("Enter");
  await expect(noor).toContainText("Being worked on");
  await expect(noor).toContainText("Your note: 01:00 is enough");
  done();
});

test("a draft that promises too much says so, and can be changed or thrown away", async ({ page }) => {
  const done = await open(page, "CommentsSent");
  const ida = card(page, "Ida Holm");
  await expect(ida).toContainText("this promises something that is not decided yet");
  await press(ida.getByRole("button", { name: "Change", exact: true }));
  await expect(ida.getByRole("textbox")).toHaveValue("Yes, the message will say when the shop opens again.");
  await page.keyboard.press("Escape");
  await press(ida.getByRole("button", { name: "Discard" }));
  await expect(ida.locator("[data-draft]")).toHaveCount(0);
  await expect(ida).toContainText("Waits for you");
  await press(card(page, "Noor Bakr").getByRole("button", { name: "Post and Resolve" }));
  await expect(card(page, "Noor Bakr").getByRole("button", { name: "Reopen" })).toBeVisible();
  done();
});

test("a thread is resolved, reopened and set from its menu", async ({ page }) => {
  const done = await open(page, "Comments");
  const noor = card(page, "Noor Bakr");
  await press(noor.getByRole("button", { name: "Resolve", exact: true }));
  await press(noor.getByRole("button", { name: "Reopen", exact: true }));
  await expect(noor.getByRole("button", { name: "Resolve", exact: true })).toBeVisible();
  await press(noor.getByRole("button", { name: "More for This Comment" }));
  const menu = page.getByRole("menu", { name: "More for This Comment" });
  await expect(menu.getByRole("menuitemcheckbox", { name: "Active" })).toHaveAttribute("aria-checked", "true");
  for (const name of ["Like", "Open the Line in Changes", "Copy Link", "Open in Azure DevOps"])
    // oxlint-disable-next-line no-await-in-loop -- one menu
    await expect(menu.getByRole("menuitem", { name, exact: true })).toBeVisible();
  await menu.getByRole("menuitemcheckbox", { name: "Won't Fix" }).click();
  await expect(noor).toContainText("Won't Fix");
  await expect(noor.getByRole("button", { name: "Reopen", exact: true })).toBeVisible();
  done();
});

test("words for Jira are improved, taken back, and posted only once they are confirmed", async ({ page }) => {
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
        run: ({ arg }: { arg: { onAnswer: (answer: string) => void } }) => arg.onAnswer("Thanks, Ida. I answer today."),
      },
    ]);
  });
  await press(form(page).getByRole("button", { name: "Where this comment goes: Team" }));
  await page.getByRole("menuitemcheckbox", { name: "Jira, CRT-733" }).click();
  await box(page).fill("thx ida, will answer today");
  await press(form(page).getByRole("button", { name: "Improve With Claude" }));
  await expect(box(page)).toHaveValue("Thanks, Ida. I answer today.");
  await press(form(page).getByRole("button", { name: "Undo Improve" }));
  await expect(box(page)).toHaveValue("thx ida, will answer today");
  await expect(box(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveValue("");
  await expect(activity(page)).toContainText("for Jira");
  await expect(card(page, "You")).toHaveCount(0);
  await press(activity(page).getByRole("button", { name: "Post in Jira" }));
  await expect(card(page, "You")).toContainText("Posted in Jira");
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
  await expect(activity(page).getByRole("article", { name: "You, 15:07" })).toContainText("please @Tester look again?");
  done();
});

test("the filter narrows the activity and says so", async ({ page }) => {
  const done = await open(page, "Comments");
  const filter = activity(page).getByRole("button", { name: "Show in the Activity" });
  await press(filter);
  await page.getByRole("menuitemcheckbox", { name: "Only Jira and Pull Requests" }).click();
  await expect(activity(page).getByText("Only Jira and the pull request")).toBeVisible();
  await expect(activity(page).getByRole("article")).toHaveCount(2);
  await press(filter);
  await page.getByRole("menuitemcheckbox", { name: "Everything" }).click();
  await expect(card(page, "Reviewer")).toHaveCount(1);
  done();
});

for (const [width, height] of [
  [1440, 900],
  [1100, 600],
  [900, 900],
] as const)
  test(`the box stays in reach and covers nothing that is in use, ${width} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const done = await open(page, "CommentsWrite");
    await expect(box(page)).toBeInViewport();
    // What waits for the person is in view when the task opens, also over a box full of words.
    await expect.poll(() => isClear(activity(page).getByRole("button", { name: "Add It" }))).toBe(true);
    const noor = card(page, "Noor Bakr");
    await press(noor.getByRole("button", { name: "Reply on the Pull Request" }));
    await expect.poll(() => isClear(noor.locator("[data-box]"))).toBe(true);
    await page.keyboard.type("Good catch.");
    await page.keyboard.press("Enter");
    await expect.poll(() => isClear(noor.locator("[data-draft]"))).toBe(true);
    await press(noor.getByRole("button", { name: "Change", exact: true }));
    await expect.poll(() => isClear(noor.locator("[data-box]"))).toBe(true);
    await page.keyboard.press("Escape");
    // From one control to the next, back to the beginning of the activity and to its end.
    const focused = page.locator(":focus");
    for (const key of [...Array<string>(12).fill("Shift+Tab"), ...Array<string>(28).fill("Tab")]) {
      // oxlint-disable-next-line no-await-in-loop -- one keyboard
      await page.keyboard.press(key);
      // oxlint-disable-next-line no-await-in-loop -- as above
      await expect.poll(() => isClear(focused), { message: `after ${key}` }).toBe(true);
    }
    done();
  });

test("a message while a question waits goes to the team, and the end of the activity shows it", async ({ page }) => {
  const done = await open(page, "Comments");
  await expect(form(page)).toContainText("No @ goes to the Lead");
  await box(page).fill("Keep the message short.");
  await box(page).press("Enter");
  const mine = activity(page).getByRole("article", { name: "You, 15:07" });
  await expect(mine).toContainText("Keep the message short.");
  await expect(mine).toBeInViewport({ ratio: 1 });
  await expect(activity(page).getByRole("button", { name: "Add It" })).toBeEnabled();
  done();
});

test("a comment that is thrown away leaves the keyboard in the box, and Undo brings its words back", async ({
  page,
}) => {
  const done = await open(page, "CommentsWrite");
  const words = await box(page).inputValue();
  await box(page).press("Enter");
  await press(activity(page).getByRole("button", { name: "Discard" }));
  await expect(activity(page).getByRole("button", { name: "Discard" })).toHaveCount(0);
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveValue("");
  // The status bar says it; what can be done about it is in Notifications.
  await page.getByRole("button", { name: /^Open: The comment is discarded\./ }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(box(page)).toHaveValue(words);
  done();
});

test("a long text grows the box and shows its last line", async ({ page }) => {
  const done = await open(page, "Comments");
  const before = (await box(page).boundingBox())!.height;
  await box(page).fill(Array.from({ length: 4 }, (_, i) => `Line ${i + 1}`).join("\n"));
  await expect.poll(async () => (await box(page).boundingBox())!.height).toBeGreaterThan(before + 40);
  expect(await box(page).evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThan(2);
  done();
});

test("a narrow card keeps the whole name of who wrote it", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  const done = await open(page, "Comments");
  for (const who of ["Noor Bakr", "Reviewer", "Ida Holm"]) {
    const name = card(page, who).locator("header > strong");
    // oxlint-disable-next-line no-await-in-loop -- one page
    expect(await name.evaluate((el) => el.scrollWidth - el.clientWidth), who).toBeLessThanOrEqual(0);
  }
  done();
});

test("a move is one line, and what was built shows its lines in the activity", async ({ page }) => {
  const done = await open(page, "ActivityFailed");
  await expect(activity(page).getByText(/Testing$/)).toHaveCount(1);
  const diff = activity(page).locator("[data-diff=A]");
  await expect(diff).toContainText("OrderService.cs");
  await expect(diff).toContainText("+4−1");
  await press(diff.getByRole("button"));
  await expect(page.getByRole("button", { name: /^Changes/, pressed: true })).toBeVisible();
  done();
});
