/** The Design page: the canvas, a feature of it, its approval, and the foundations in the Book. */
import type { Page } from "@playwright/test";
import { openScene } from "./registered.ts";
import { expect, FLOATING, USUAL, WINDOW, type Screen } from "./screen.ts";

const page = (id: string, title: string, open: Screen["open"], more: Partial<Screen> = {}): Screen => ({
  id: `factory-design/${id}`,
  group: "factory",
  page: "Design",
  title,
  size: WINDOW,
  part: "[data-toolwindow-frame]",
  open,
  states: [USUAL],
  ...more,
});

const list = (at: Page) => at.getByRole("tree", { name: "Designs" });
const row = (at: Page, name: RegExp) => list(at).getByRole("treeitem", { name }).first();
const canvas = (at: Page) => at.getByRole("region", { name: "Design canvas, the whole book", exact: true });
/** The band of a feature; what is built for the same people has the same name, further down. */
const guests = (at: Page) => canvas(at).getByRole("region", { name: "For guests", exact: true }).first();
/** Its line with the name, also while it is held at the top; the band itself has no height of its own. */
const guestsLine = (at: Page) => canvas(at).locator('[data-band="coming:guests"]');
/** The step beside a design's name. */
const stepOf = (at: Page, design: string, name: string) =>
  canvas(at).locator(`[data-name="${design}"]`).getByRole("button", { name, exact: true });
const approval = (at: Page) => at.getByRole("dialog", { name: "Approve", exact: true });

async function openTop(at: Page) {
  await openScene(at, "DesignNext");
  await canvas(at).focus();
  await at.keyboard.press("Shift+1");
  await at.keyboard.press("Home");
  await expect(guestsLine(at)).toBeVisible();
}

async function openFeature(at: Page) {
  await openScene(at, "DesignNext");
  await row(at, /^For guests/).click();
  await expect(guestsLine(at)).toBeVisible();
}

const STORY = "As a guest, I want to tip while I pay, so that nobody has to ask.";

async function sayStory(at: Page) {
  await guests(at).getByRole("button", { name: "Say who wants this and why" }).press("Enter");
  await at.getByRole("textbox", { name: "Story of For guests" }).fill(STORY);
  await at.keyboard.press("Enter");
  await expect(guests(at)).toContainText(STORY);
}

/** The feature with a story, two parts and 16 designs more, each drawn as Where Pay goes is. */
async function makeBig(at: Page) {
  await at.evaluate(async (story) => {
    const { useDesign } = await window.load("features/factory/design/state.ts");
    const { book } = useDesign.getState();
    const names = ["Cart", "Table", "Guests", "Allergens", "Voucher", "Card", "Receipt", "Thank you"];
    const parts = [
      { id: "phone", title: "On a phone" },
      { id: "tablet", title: "On a tablet" },
    ];
    const like = book.pages.find((one: { id: string }) => one.id === "email");
    const drawn = book.frames.filter((one: { page: string }) => one.page === like.id);
    const more = parts.flatMap((part) =>
      names.map((name, i) => ({
        ...like,
        id: `${part.id}-${i}`,
        title: name,
        part: part.id,
        place: 20 + i,
        standing: "drawn",
        task: null,
        approval: null,
      })),
    );
    const frames = more.flatMap((one) =>
      drawn.map((frame: { id: string }) => ({
        ...frame,
        id: frame.id.replace(`${like.id}/`, `${one.id}/`),
        page: one.id,
      })),
    );
    useDesign.setState({
      book: {
        ...book,
        groups: book.groups.map((one: { id: string }) => (one.id === "guests" ? { ...one, story, parts } : one)),
        pages: [...book.pages, ...more],
        frames: [...book.frames, ...frames],
      },
    });
  }, STORY);
  // With so many designs the feature is folded in the list.
  await expect(row(at, /^For guests, 19 designs/)).toBeVisible();
}

const openBox = async (at: Page) => {
  await guestsLine(at).getByRole("button", { name: "Approve", exact: true }).press("Enter");
  await expect(approval(at)).toBeVisible();
};
async function approve(at: Page) {
  await openBox(at);
  await approval(at).locator("button[type=submit]").press("Enter");
  await expect(approval(at)).toHaveCount(0);
  await expect(at.getByText(/ is on the board\.$/).first()).toBeVisible();
}
/** Over the frame of the first option, which is chosen when its design is gone to. */
const chooseA = (at: Page) =>
  at.getByRole("toolbar", { name: "This design" }).getByRole("button", { name: "Choose A", exact: true });
/** News leaves after a while, not while the pointer is on it. */
const rest = (at: Page, text: RegExp | string) => at.getByText(text).first().hover();

/** The Book at the tokens of `kind`; `left`: the book has none, and they were `read` or not. */
const tokens = (kind: "colour" | "type" | "spacing", left?: { read: boolean }) => async (at: Page) => {
  const isRead = () =>
    at.evaluate(async () => {
      const { useDesign } = await window.load("features/factory/design/state.ts");
      return useDesign.getState().book != null;
    });
  await expect.poll(isRead).toBe(true);
  await at.evaluate(
    async ({ kind, left }) => {
      const { openEntry, useDesign } = await window.load("features/factory/design/state.ts");
      const { book } = useDesign.getState();
      const entries = book.entries.filter((one: { kind: string }) => !["colour", "type", "spacing"].includes(one.kind));
      if (left) useDesign.setState({ book: { ...book, entries, foundationsRead: left.read } });
      openEntry(null, kind);
    },
    { kind, left },
  );
  const said = left && (left.read ? "This project has no typography tokens." : "Not read from the project yet.");
  if (said) await expect(at.getByText(said)).toBeVisible();
};

export const designScreens: Screen[] = [
  page("shelf", "The top of the canvas", openTop, {
    states: [
      USUAL,
      {
        id: "waits-for-you",
        title: "Only what waits for you",
        do: (at) =>
          at
            .getByRole("toolbar", { name: "Show only" })
            .getByRole("button", { name: /^Waits for you/ })
            .press("Enter"),
      },
    ],
  }),
  page("feature", "A feature", openFeature, {
    states: [
      USUAL,
      { id: "story", title: "With its story", do: sayStory },
      { id: "big", title: "With many designs", do: makeBig },
      { id: "approved", title: "Approved", do: approve },
    ],
  }),
  page(
    "approve",
    "Approve",
    async (at) => {
      await openFeature(at);
      await sayStory(at);
      await openBox(at);
    },
    { part: FLOATING, covers: ["file:src/features/factory/design/MakeTask.tsx"] },
  ),
  page(
    "approve-big",
    "Approve a big feature",
    async (at) => {
      await openFeature(at);
      await makeBig(at);
      await openBox(at);
    },
    {
      part: FLOATING,
      states: [
        USUAL,
        {
          id: "one-for-each",
          title: "One for each design",
          do: (at) => approval(at).getByRole("radio", { name: "One for Each Design" }).press("Space"),
        },
      ],
    },
  ),
  // The answers stand in the status bar, so the whole window is taken.
  page("answers", "What an approval answers", openFeature, {
    part: undefined,
    states: [
      {
        id: "usual",
        title: "On the board",
        pointer: true,
        async do(at) {
          await approve(at);
          await rest(at, / is on the board\.$/);
        },
      },
      {
        id: "taken-back",
        title: "Taken back",
        pointer: true,
        async do(at) {
          await approve(at);
          await row(at, /^Where Pay goes/).click();
          await stepOf(at, "pay-place", "Take Back the Approval").press("Enter");
          await rest(at, "The approval is taken back.");
        },
      },
      {
        id: "choose-first",
        title: "A choice is open",
        pointer: true,
        async do(at) {
          await row(at, /^Staff view/).click({ button: "right" });
          await at.getByRole("menuitem", { name: "Approve", exact: true }).click();
          await rest(at, "Choose an option first.");
        },
      },
    ],
  }),
  page(
    "chosen-without-factory",
    "A choice is made without a factory",
    async (at) => {
      await openScene(at, "DesignNext");
      await at.evaluate(async () => {
        await (await window.load("features/factory/sample/client.ts")).sampleClient.turnOff();
        await (await window.load("features/factory/store.ts")).refreshFactory();
      });
      await row(at, /^Staff view/).click();
      await expect(chooseA(at)).toBeVisible();
    },
    {
      states: [
        USUAL,
        {
          id: "chosen",
          title: "Option A is chosen",
          async do(at) {
            await chooseA(at).press("Enter");
            await expect(canvas(at).getByText("By time · Chosen", { exact: true })).toBeVisible();
          },
        },
      ],
    },
  ),
  page(
    "frame-menu",
    "The menu of a frame",
    async (at) => {
      await openScene(at, "DesignNext");
      await canvas(at).locator('[data-frame="checkout-tip/checkout/usual"]').click({ button: "right" });
      await expect(at.getByRole("menu")).toBeVisible();
    },
    { part: FLOATING, covers: ["file:src/features/factory/design/Canvas.tsx"] },
  ),
  page(
    "row-menu",
    "The menu of a design in the list",
    async (at) => {
      await openScene(at, "DesignNext");
      await row(at, /^Tip at checkout/).click({ button: "right" });
      await expect(at.getByRole("menu")).toBeVisible();
    },
    { part: FLOATING, covers: ["file:src/features/factory/design/PageTree.tsx"] },
  ),
  page("foundations", "Foundations in the Book", (at) => openScene(at, "DesignBookDark"), {
    states: [
      { id: "usual", title: "Typography", do: tokens("type") },
      { id: "colours", title: "Colours", do: tokens("colour") },
      { id: "spacing", title: "Spacing", do: tokens("spacing") },
      { id: "not-read", title: "Not read yet", do: tokens("type", { read: false }) },
      { id: "none", title: "The project has none", do: tokens("type", { read: true }) },
    ],
  }),
];
