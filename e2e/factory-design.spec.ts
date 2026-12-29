/** Designs: what the person decides about one in the Work tab, and the shelves of the design book. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const step = (page: Page, name: string) =>
  page.getByRole("list", { name: "Steps of the design" }).getByRole("button", { name, exact: true });
const width = async (page: Page, name: string) =>
  (await page.getByRole("region", { name }).locator("iframe").boundingBox())!.width;

test("two options stand side by side and one is chosen with a note, from the keyboard", async ({ page }) => {
  const done = await open(page, "Design");
  await expect(step(page, "Options")).toHaveAttribute("aria-current", "step");
  await expect(page.getByText("Which one do we build?")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Designs" })).toContainText("ORD-733");
  await expect(page.locator("body")).not.toContainText("#ORD");
  expect(await width(page, "Option A, A banner over the menu")).toBeCloseTo(
    await width(page, "Option B, A page of its own"),
    0,
  );
  await page.getByRole("button", { name: "Add a Note" }).press("Enter");
  await expect(page.getByRole("textbox", { name: "What to change" })).toBeFocused();
  await page.keyboard.type("Keep the button.");
  await page.getByRole("button", { name: "Choose A", exact: true }).press("Enter");
  await expect(step(page, "Chosen")).toHaveAttribute("aria-current", "step");
  await expect(step(page, "Chosen")).toBeFocused();
  await expect(page.getByRole("list", { name: "Notes on the design" })).toContainText("Keep the button.");
  await expect(page.getByRole("navigation", { name: "Designs" })).toContainText("Option A chosen");
  done();
});

test("a later step waits for the choice", async ({ page }) => {
  const done = await open(page, "DesignLight");
  await step(page, "Built").click({ force: true });
  await expect(page.getByText("Choose A or B first.").first()).toBeVisible();
  await expect(step(page, "Options")).toHaveAttribute("aria-current", "step");
  await step(page, "Brief").click();
  await expect(page.getByText("From ORD-733", { exact: true })).toBeVisible();
  done();
});

test("a note lands where the chosen design was clicked", async ({ page }) => {
  const done = await open(page, "DesignChosen");
  await page.getByRole("button", { name: "Add a Note" }).click();
  const spot = page.getByRole("button", { name: "Place the note here" });
  const box = (await spot.boundingBox())!;
  await spot.click({ position: { x: box.width / 4, y: box.height / 2 } });
  const words = page.getByRole("textbox", { name: "Your note" });
  await words.fill("Say when it opens again");
  await words.press("Enter");
  await expect(page.getByRole("button", { name: "Add a Note" })).toBeFocused();
  const pin = (await page.getByRole("button", { name: "Note 3", exact: true }).boundingBox())!;
  expect(Math.abs(pin.x + pin.width / 2 - (box.x + box.width / 4))).toBeLessThan(3);
  done();
});

test("what was built stands beside its design and is sent back with a note", async ({ page }) => {
  const done = await open(page, "DesignDiffers");
  const shot = page.getByRole("img", { name: "Shop closed message, as it was built" });
  await expect(shot).toBeVisible();
  const design = (await page.getByTitle("Closed, over the menu").boundingBox())!;
  expect(Math.abs((await shot.boundingBox())!.width - design.width)).toBeLessThan(2);
  await expect(page.getByText("2 things differ")).toBeVisible();

  const back = page.getByRole("button", { name: "Send Back With a Note" });
  await back.press("Enter");
  const words = page.getByRole("textbox", { name: "What is not right" });
  await expect(words).toBeFocused();
  await words.press("Escape");
  await expect(back).toBeFocused();
  await back.press("Enter");
  await words.fill("Make the button as wide as the banner");
  await words.press("Enter");
  await expect(step(page, "Chosen")).toBeFocused();
  await expect(page.getByRole("navigation", { name: "Designs" })).toContainText("Sent back, being built again");
  done();
});

test("a note is answered in a box as wide as its card, and keeps the keyboard", async ({ page }) => {
  const done = await open(page, "DesignChosen");
  const note = page.getByRole("list", { name: "Notes on the design" }).getByRole("listitem").first();
  await expect(note).toContainText("Designer");
  await note.getByRole("button", { name: "Answer note 1" }).press("Enter");
  await note.getByRole("button", { name: "Reply" }).press("Enter");
  const words = page.getByRole("textbox", { name: "Reply to comment 1" });
  await expect(words).toBeFocused();
  const card = (await note.boundingBox())!;
  const empty = (await words.boundingBox())!;
  expect(empty.width).toBeGreaterThan(card.width - 50);
  await page.keyboard.type("The same colour as sold-out dishes is right, but say when the shop opens again as well.");
  expect((await words.boundingBox())!.height).toBeGreaterThan(empty.height * 1.9);
  await page.keyboard.press("Enter");
  await expect(note.getByRole("button", { name: "Reply" })).toBeFocused();
  await note.getByRole("button", { name: "Resolve" }).press("Enter");
  await expect(note.getByRole("button", { name: "Answer note 1" })).toBeFocused();
  done();
});

test("a note and its pin are marked together", async ({ page }) => {
  const done = await open(page, "DesignChosen");
  const note = page.getByRole("list", { name: "Notes on the design" }).getByRole("listitem").nth(1);
  const pin = page.getByRole("button", { name: "Note 2", exact: true });
  await expect(pin).toHaveCSS("box-shadow", "none");
  await note.hover();
  await expect(pin).not.toHaveCSS("box-shadow", "none");
  await page.getByRole("heading", { name: "Shop closed message" }).hover();
  await expect(note).not.toHaveAttribute("data-marked");
  await pin.focus();
  await expect(note).toHaveAttribute("data-marked");
  done();
});

test("a design that differs can still be right", async ({ page }) => {
  const done = await open(page, "DesignDiffers");
  await page.getByRole("button", { name: "Looks Right", exact: true }).press("Enter");
  await expect(page.getByText("You said it looks right")).toBeFocused();
  done();
});

test("the drawings are no Tab stops", async ({ page }) => {
  const done = await open(page, "Design");
  await page.getByRole("button", { name: "Add a Note" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Choose A", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Choose B", exact: true })).toBeFocused();
  done();
});

test("designs stay readable in a short window, and what is under them is a press away", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 600 });
  const done = await open(page, "Design");
  expect(await width(page, "Option A, A banner over the menu")).toBeGreaterThan(180);
  await page.getByRole("button", { name: "Which one do we build?" }).press("Enter");
  await expect(page.getByRole("button", { name: "Choose A", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: "Choose A", exact: true })).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByRole("button", { name: "Which one do we build?" })).toBeHidden();
  done();
});

for (const [scene, about, last] of [
  ["DesignChosen", "Notes on the design", "Add a Note"],
  ["DesignDiffers", "2 things differ", "Looks Right"],
] as const)
  test(`the words of ${scene} are a press away in a small window`, async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 600 });
    const done = await open(page, scene);
    // The zoom stays in one piece.
    const [out, into] = await Promise.all(
      ["Zoom Out", "Zoom In"].map((name) => page.getByRole("button", { name, exact: true }).boundingBox()),
    );
    expect(out!.y).toBe(into!.y);
    await page.getByRole("button", { name: about, exact: true }).press("Enter");
    await expect(page.getByRole("group", { name: about })).toBeFocused();
    await expect(page.getByRole("button", { name: last, exact: true })).toBeInViewport({ ratio: 0.99 });
    done();
  });

test("nothing is cut off beside a wide tool window", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 640 });
  const done = await open(page, "DesignLight");
  await expect(step(page, "Built")).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByRole("button", { name: "Add a Note" })).toBeInViewport({ ratio: 0.99 });
  await page.getByRole("button", { name: "Choose B", exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "Choose B", exact: true })).toBeInViewport();
  done();
});

const pages = (page: Page) => page.getByRole("tree", { name: "Designs" });
const row = (page: Page, name: RegExp) => pages(page).getByRole("treeitem", { name });
const canvasOf = (page: Page, name: string) => page.getByRole("region", { name: `Design canvas, page ${name}` });
/** All of Coming Next, or one feature of it. */
const overview = (page: Page, name: string) =>
  page.getByRole("region", { name: `Design canvas, ${name}`, exact: true });
const head = (page: Page) => page.locator("header").filter({ has: page.getByRole("heading", { level: 2 }) });
const approval = (page: Page) => page.getByRole("dialog", { name: "Approve", exact: true });

test("Built is only looked at, and a page of it is copied to Coming Next", async ({ page }) => {
  const done = await open(page, "DesignBuiltShelf");
  await expect(pages(page).getByRole("treeitem", { name: "Booking", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add Designs…" })).toHaveCount(0);
  await pages(page).getByRole("treeitem", { name: "Booking", exact: true }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Rename…" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Copy to Coming Next" }).click();
  await expect(page.getByRole("radio", { name: /^Coming Next/ })).toBeChecked();
  await expect(page.getByRole("button", { name: "State shown, Checkout" })).toBeVisible();
  done();
});

test("the list is walked, searched and left with the keyboard", async ({ page }) => {
  const done = await open(page, "DesignNext");
  const list = pages(page);
  await list.focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(canvasOf(page, "Where Pay goes")).toBeVisible();
  await list.focus();
  await page.keyboard.type("menu");
  await expect(page.getByRole("textbox", { name: "Find in Designs" })).toHaveValue("menu");
  await page.keyboard.press("Enter");
  await expect(canvasOf(page, "Website")).toBeVisible();
  await page.getByRole("textbox", { name: "Find in Designs" }).focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(canvasOf(page, "Website")).toBeFocused();
  done();
});

test("a page is renamed and moved from the keyboard", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await pages(page).focus();
  await page.keyboard.press("Alt+Shift+ArrowUp");
  await expect(pages(page).getByRole("treeitem").nth(2)).toHaveAccessibleName(/^Tip at checkout/);
  await page.keyboard.press("F2");
  await page.getByRole("textbox", { name: "Name of Tip at checkout" }).fill("Tips");
  await page.keyboard.press("Enter");
  await expect(pages(page).getByRole("treeitem", { name: /^Tips/ })).toBeVisible();
  await expect(pages(page)).toBeFocused();
  done();
});

test("a page is dragged into another group", async ({ page }) => {
  const done = await open(page, "DesignNext");
  const from = (await row(page, /^Tip at checkout/).boundingBox())!;
  const to = (await row(page, /^Table plan/).boundingBox())!;
  await page.mouse.move(from.x + 60, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 6 });
  await page.mouse.move(to.x + 60, to.y + to.height - 2, { steps: 3 });
  await page.mouse.up();
  await expect(pages(page).getByRole("treeitem").last()).toHaveAccessibleName(/^Tip at checkout/);
  done();
});

test("the state of a frame is switched beside its title, and with a key", async ({ page }) => {
  const done = await open(page, "DesignNext");
  const canvas = canvasOf(page, "Tip at checkout");
  await canvas.getByRole("button", { name: "Checkout", exact: true }).focus();
  await page.keyboard.press("Tab");
  const chip = page.getByRole("button", { name: "State shown, Checkout" });
  await expect(chip).toBeFocused();
  await canvas.getByRole("button", { name: "Checkout", exact: true }).press("Enter");
  await page.keyboard.press("Alt+.");
  await expect(chip).toHaveText(/Card declined/);
  await page.keyboard.press("Alt+,");
  await expect(chip).toHaveText(/Usual/);
  done();
});

test("a proposal stands beside the built screen at every width", async ({ page }) => {
  const done = await open(page, "DesignChanges");
  const over = page.getByRole("region", { name: /beside the built screen$/ });
  await expect(over.locator("iframe")).toHaveCount(2);
  await expect(over.getByRole("complementary", { name: "What Changed" })).toContainText("To pay now, with the tip");
  await page.setViewportSize({ width: 760, height: 700 });
  await expect(over.getByRole("complementary", { name: "What Changed" })).toBeInViewport();
  await over.focus();
  await page.keyboard.press("Escape");
  await expect(over).toHaveCount(0);
  done();
});

test("all of Coming Next, a feature and a design are on one way, and back is where it came from", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await expect(head(page).getByRole("heading", { level: 2 })).toHaveText("Tip at checkout");
  await head(page).getByRole("button", { name: "For guests", exact: true }).press("Enter");
  const feature = overview(page, "For guests");
  await expect(feature.getByRole("button", { name: "Open Tip at checkout" })).toBeFocused();
  await head(page).getByRole("button", { name: "Coming Next", exact: true }).press("Enter");
  const shelf = overview(page, "everything in Coming Next");
  await expect(shelf.getByRole("button", { name: "Open For guests" })).toBeFocused();
  await expect(head(page)).toContainText("2 features, 5 designs");
  // A picture opens its design with the pointer and with the keyboard.
  await shelf.getByRole("button", { name: "Where Pay goes", exact: true }).click();
  await expect(canvasOf(page, "Where Pay goes")).toBeVisible();
  await head(page).getByRole("button", { name: "Coming Next", exact: true }).click();
  await shelf.getByRole("button", { name: "Table plan", exact: true }).press("Enter");
  await expect(canvasOf(page, "Table plan")).toBeVisible();
  done();
});

test("panning over a picture moves the canvas and opens nothing", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await head(page).getByRole("button", { name: "Coming Next", exact: true }).click();
  const picture = overview(page, "everything in Coming Next").getByRole("button", {
    name: "Where Pay goes",
    exact: true,
  });
  const before = (await picture.boundingBox())!;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(before.x + before.width / 2 + 60, before.y + before.height / 2 + 20, { steps: 4 });
  await page.mouse.up({ button: "middle" });
  await expect.poll(async () => (await picture.boundingBox())!.x).toBeCloseTo(before.x + 60, 0);
  await expect(overview(page, "everything in Coming Next")).toBeVisible();
  done();
});

test("the list and the canvas show one kind of designs until it is pressed again", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await head(page).getByRole("button", { name: "Coming Next", exact: true }).click();
  const shelf = overview(page, "everything in Coming Next");
  const waits = page.getByRole("toolbar", { name: "Show only" }).getByRole("button", { name: /^Waits for you/ });
  await waits.press("Enter");
  await expect(waits).toHaveAttribute("aria-pressed", "true");
  await expect(pages(page).getByRole("treeitem")).toHaveCount(2);
  await expect(shelf.getByRole("button", { name: "Open For guests" })).toHaveCount(0);
  await waits.press("Enter");
  await expect(pages(page).getByRole("treeitem")).toHaveCount(7);
  await expect(shelf.getByRole("button", { name: "Open For guests" })).toBeVisible();
  done();
});

test("the story of a feature is said in its place", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await row(page, /^For guests/).click();
  await page.getByRole("button", { name: "Say who wants this and why" }).press("Enter");
  const field = page.getByRole("textbox", { name: "Story of For guests" });
  await expect(field).toBeFocused();
  await page.keyboard.type("As a guest, I want to tip while I pay, so that nobody has to ask.");
  await page.keyboard.press("Enter");
  await expect(field).toHaveCount(0);
  await expect(page.getByText("As a guest, I want to tip while I pay, so that nobody has to ask.")).toBeVisible();
  const change = page.getByRole("button", { name: "Change the Story" });
  await expect(change).toBeFocused();
  await page.keyboard.press("Enter");
  await field.fill("Something else");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Something else")).toHaveCount(0);
  await expect(change).toBeFocused();
  done();
});

test("the box of an approval gives the keyboard back", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await row(page, /^Where Pay goes/).click();
  const make = head(page).getByRole("button", { name: "Approve This Design" });
  await make.press("Enter");
  await expect(approval(page).getByRole("heading")).toHaveText("Where Pay goes");
  await expect(approval(page)).toContainText("One story on the board, to be picked up.");
  await expect(approval(page).getByRole("button", { name: "Approve", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(approval(page)).toHaveCount(0);
  await expect(make).toBeFocused();
  done();
});

test("Escape in the story of the box leaves the box open", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await row(page, /^For guests/).click();
  await head(page).getByRole("button", { name: "Approve", exact: true }).press("Enter");
  await approval(page).getByRole("textbox", { name: "Story of For guests" }).fill("Something else");
  await page.keyboard.press("Escape");
  await expect(approval(page)).toBeVisible();
  await expect(approval(page).getByRole("button", { name: "Approve", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(approval(page)).toHaveCount(0);
  done();
});

test("a design that waits for a choice says so instead of opening the box", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await row(page, /^Staff view/).click();
  await head(page).getByRole("button", { name: "Approve This Design" }).press("Enter");
  await expect(page.getByText("Choose an option first.").first()).toBeVisible();
  await expect(approval(page)).toHaveCount(0);
  done();
});

test("an option is chosen in a project without a factory", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ `/src/features/factory/${path}`);
    await (await load("sample/client.ts")).sampleClient.turnOff();
    await (await load("store.ts")).refreshFactory();
  });
  await row(page, /^Staff view/).click();
  await page.getByRole("button", { name: "Choose A", exact: true }).press("Enter");
  await expect(page.getByRole("region", { name: "Option A, By time" })).toContainText("Chosen");
  await expect(page.getByRole("region", { name: "Option B, By table" })).toContainText("Kept in history");
  await page.getByRole("button", { name: "Choose B Instead" }).press("Enter");
  await expect(page.getByRole("region", { name: "Option B, By table" })).toContainText("Chosen");
  await expect(page.getByText("The design book was not changed")).toHaveCount(0);
  done();
});

test("a feature is approved from the keyboard, taken back and approved again", async ({ page }) => {
  const done = await open(page, "DesignNext");
  await row(page, /^For guests/).click({ button: "right" });
  // Letters move in a menu.
  await expect(page.getByRole("menuitem", { name: "Approve", exact: true })).toBeVisible();
  await page.keyboard.press("a");
  await page.keyboard.press("Enter");
  // What can't be approved yet is named with the reason, and stays as it is.
  const left = approval(page).getByRole("region", { name: "Left out" });
  await expect(left.getByRole("listitem")).toHaveCount(2);
  await expect(left).toContainText("Has no drawing yet");
  await expect(approval(page).getByRole("checkbox")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(approval(page)).toHaveCount(0);
  await expect(page.getByText(/ is on the board\.$/).first()).toBeVisible();
  await expect(row(page, /^Where Pay goes, Approved: /)).toBeVisible();
  await expect(row(page, /^Tip at checkout, Not drawn yet/)).toBeVisible();
  await expect(pages(page)).toBeFocused();

  await row(page, /^Where Pay goes/).click();
  await expect(head(page).getByRole("button", { name: "Open the Story" })).toBeVisible();
  await head(page).getByRole("button", { name: "Take Back the Approval" }).press("Enter");
  await expect(page.getByText("The approval is taken back.").first()).toBeVisible();
  await expect(row(page, /^Where Pay goes, B is chosen/)).toBeVisible();
  await page.getByRole("button", { name: "Approve Again" }).first().click();
  await expect(row(page, /^Where Pay goes, Approved: /)).toBeVisible();
  await expect(approval(page)).toHaveCount(0);
  done();
});

test("a feature and its Approve stay in view in a narrow window", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 700 });
  const done = await open(page, "DesignNext");
  await row(page, /^For guests/).click();
  await expect(head(page).getByRole("heading", { level: 2 })).toBeInViewport({ ratio: 0.99 });
  await expect(head(page).getByRole("button", { name: "Approve", exact: true })).toBeInViewport({ ratio: 0.99 });
  done();
});

const bar = (page: Page) => page.getByRole("toolbar", { name: "Design book" });

test("a capture is asked for and followed without leaving its button", async ({ page }) => {
  const done = await open(page, "DesignLeftOut");
  const capture = bar(page).getByRole("button", { name: "Capture", exact: true });
  await capture.press("Enter");
  await expect(page.getByRole("progressbar", { name: "Capture" })).toBeVisible();
  await expect(capture).toBeFocused();
  await expect(page.getByText("6 the same")).toBeVisible({ timeout: 10_000 });
  await expect(capture).toBeFocused();
  done();
});

test("what looks private is accepted from the keyboard", async ({ page }) => {
  const done = await open(page, "DesignLeftOut");
  const left = page.getByRole("region", { name: "Left out" });
  await expect(left).toContainText("2 screens were left out");
  await left.getByRole("button", { name: "Accept as Sample" }).first().press("Enter");
  await expect(left).toContainText("1 screen was left out");
  await expect(left.getByRole("button", { name: "Accept as Sample" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bar(page).getByRole("button", { name: "Capture", exact: true })).toBeFocused();
  done();
});

test("a running capture says how far it is at every width", async ({ page }) => {
  const done = await open(page, "DesignCapturing");
  for (const width of [1400, 760]) {
    // oxlint-disable-next-line no-await-in-loop
    await page.setViewportSize({ width, height: 700 });
    // oxlint-disable-next-line no-await-in-loop
    await expect(page.getByText("3 of 5")).toBeInViewport({ ratio: 0.99 });
    // oxlint-disable-next-line no-await-in-loop
    await expect(bar(page).getByRole("button", { name: "Capture", exact: true })).toBeInViewport({ ratio: 0.99 });
  }
  done();
});

test("Built without a drawing offers to find the screens", async ({ page }) => {
  const done = await open(page, "DesignBuiltEmpty");
  await expect(page.getByText("Nothing is captured yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Find Screens" }).last()).toBeVisible();
  done();
});

test("how Built is filled is changed in a box that gives the keyboard back", async ({ page }) => {
  const done = await open(page, "DesignPictures");
  await expect(bar(page).getByText("Pictures come from the Tester")).toBeVisible();
  const more = bar(page).getByRole("button", { name: "More", exact: true });
  await more.press("Enter");
  await page.getByRole("menuitem", { name: "How Built Is Filled…" }).press("Enter");
  const box = page.getByRole("dialog", { name: "How Built Is Filled" });
  await expect(box).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await more.press("Enter");
  await page.getByRole("menuitem", { name: "How Built Is Filled…" }).press("Enter");
  await box.getByRole("radio", { name: "The browser" }).check();
  await box.getByRole("button", { name: "Save" }).press("Enter");
  await expect(box).toHaveCount(0);
  await expect(bar(page).getByRole("button", { name: "Capture", exact: true })).toBeVisible();
  done();
});
