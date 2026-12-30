/** The Design page: all of Coming Next, a feature, its approval, and the foundations in the Book. */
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

const row = (at: Page, name: RegExp) =>
  at.getByRole("tree", { name: "Designs" }).getByRole("treeitem", { name }).first();
const head = (at: Page) => at.locator("header").filter({ has: at.getByRole("heading", { level: 2 }) });
const approval = (at: Page) => at.getByRole("dialog", { name: "Approve", exact: true });

async function openShelf(at: Page) {
  await openScene(at, "DesignNext");
  await head(at).getByRole("button", { name: "Coming Next", exact: true }).press("Enter");
  await expect(at.getByRole("region", { name: "Design canvas, everything in Coming Next" })).toBeVisible();
}

async function openFeature(at: Page) {
  await openScene(at, "DesignNext");
  await row(at, /^For guests/).click();
  await expect(at.getByRole("region", { name: "Design canvas, For guests", exact: true })).toBeVisible();
}

const STORY = "As a guest, I want to tip while I pay, so that nobody has to ask.";

async function sayStory(at: Page) {
  await at.getByRole("button", { name: "Say who wants this and why" }).press("Enter");
  await at.getByRole("textbox", { name: "Story of For guests" }).fill(STORY);
  await at.keyboard.press("Enter");
  await expect(at.getByText(STORY)).toBeVisible();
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
  await expect(row(at, /^Voucher/)).toBeVisible();
}

const openBox = async (at: Page) => {
  await head(at).getByRole("button", { name: "Approve", exact: true }).press("Enter");
  await expect(approval(at)).toBeVisible();
};
async function approve(at: Page) {
  await openBox(at);
  await approval(at).getByRole("button", { name: "Approve", exact: true }).press("Enter");
  await expect(approval(at)).toHaveCount(0);
  await expect(at.getByText(/ is on the board\.$/).first()).toBeVisible();
}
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
  page("shelf", "All of Coming Next", openShelf, {
    covers: ["file:src/features/factory/design/Overview.tsx"],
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
          await head(at).getByRole("button", { name: "Take Back the Approval" }).press("Enter");
          await rest(at, "The approval is taken back.");
        },
      },
      {
        id: "choose-first",
        title: "A choice is open",
        pointer: true,
        async do(at) {
          await row(at, /^Staff view/).click();
          await head(at).getByRole("button", { name: "Approve This Design" }).press("Enter");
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
      await expect(at.getByRole("button", { name: "Choose A", exact: true })).toBeVisible();
    },
    {
      states: [
        USUAL,
        {
          id: "chosen",
          title: "Option A is chosen",
          async do(at) {
            await at.getByRole("button", { name: "Choose A", exact: true }).press("Enter");
            await expect(at.getByRole("region", { name: "Option A, By time" })).toContainText("Chosen");
          },
        },
      ],
    },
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
