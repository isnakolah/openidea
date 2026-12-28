/** The designs of a pickup shop: one that waits for a choice, chosen with notes, and beside what was built. */
import type {
  DesignBook,
  DesignBuilt,
  DesignComment,
  DesignFrame,
  DesignPage,
  FactorySnapshot,
  TaskCard,
  TaskDetail,
} from "@/platform/ipc";
import { orders } from "./board";
import { comment, frame, page } from "./design";
import * as pages from "./designPages";
import { at } from "./people";
import { detailOf } from "./task-parts";

/** How far the message of the closed shop is. */
export type ShopStage = "options" | "chosen" | "built" | "differs";

/** The Tester's screenshots, by digest. */
export const shopTexts: Record<string, string> = {
  "shop-built": pages.closedShot(),
  "shop-differs": pages.closedShot(140),
};

const NOTES: readonly DesignComment[] = [
  comment("n1", "closed", "closed/over-menu", 1, [1, 0.148], "open", [
    ["Designer", "15:10", "The banner uses the warning colour the app already has for sold-out dishes."],
  ]),
  comment("n2", "closed", "closed/over-menu", 2, [0, 0.912], "open", [
    ["You", "15:12", "Keep the button. Ordering for tomorrow is the point."],
  ]),
];

const matches: DesignBuilt = {
  candidate: "A",
  picture: "shop-built",
  checked: "Checked at 393 and 320 px wide, and with large text.",
  differences: [],
  frames: [],
  by: "Tester-1",
  atMs: at("22:30"),
  accepted: false,
};
const differs: DesignBuilt = {
  ...matches,
  picture: "shop-differs",
  differences: ["The button is narrower than the banner.", "The button is not as easy to hit with a thumb."],
};

const closed = (stage: ShopStage): DesignPage => {
  const chosen = stage !== "options";
  return page("closed", "Shop closed message", {
    task: { number: 52, title: "Say when the shop is closed" },
    choice: {
      question: "Which one do we build?",
      options: [
        {
          letter: "A",
          title: "A banner over the menu",
          tradeoff: "The guest can still read the menu and order for tomorrow.",
          pick: true,
        },
        { letter: "B", title: "A page of its own", tradeoff: "Clearer, but the menu is one tap away.", pick: false },
      ],
      state: chosen ? "chosen" : "open",
      chosen: chosen ? "A" : null,
      by: chosen ? "You" : null,
      note: null,
      mix: null,
      atMs: chosen ? at("15:09") : null,
    },
    built: stage === "built" ? matches : stage === "differs" ? differs : null,
  });
};

/** Each screen of the design draws its phones as large as they fit there. */
const PHONES: Record<ShopStage, readonly [number, number]> = {
  options: [248, 440],
  chosen: [280, 500],
  built: [224, 400],
  differs: [224, 400],
};

export function shopDesign(stage: ShopStage): DesignBook {
  const [width, height] = PHONES[stage];
  const drawn = (
    id: string,
    on: string,
    title: string,
    column: number,
    html: string,
    over: Partial<DesignFrame> = {},
  ) => frame(id, on, title, [column * 340, 0, width, height], html, over);
  return {
    groups: [],
    entries: [],
    pages: [
      closed(stage),
      page("photo-menu", "Photo menu", { task: { number: 45, title: "Photo menu" }, standing: "built" }),
      page("table-plan", "Table plan", { task: { number: 43, title: "Table plan" }, standing: "built" }),
      page("deposit", "Deposit at booking", { task: { number: 50, title: "Deposit at booking" } }),
    ],
    frames: [
      drawn("sketch", "closed", "The Lead’s sketch", 0, pages.closedSketch, {
        caption: "What the screen has to say, before anyone draws it.",
      }),
      drawn("over-menu", "closed", "Closed, over the menu", 1, pages.closedBanner, { option: "A" }),
      drawn("own-page", "closed", "Closed, on its own page", 2, pages.closedPage, { option: "B" }),
      drawn("menu", "photo-menu", "Menu", 0, pages.photoMenu),
      drawn("closed", "photo-menu", "Menu, closed", 1, pages.closedBanner),
      drawn("no-dishes", "photo-menu", "Menu, no dishes", 2, pages.closedPage),
      drawn("tonight", "table-plan", "Tonight", 0, pages.tablePlan),
      drawn("no-bookings", "table-plan", "No bookings", 1, pages.closedPage),
    ],
    comments: stage === "options" ? [] : [...NOTES],
    left: [],
    builtBy: "pictures",
    capture: null,
    screens: [],
    opening: { run: null, scheme: null, clock: null, fresh: false },
    samples: [],
    trouble: [],
    present: [],
    history: [],
  };
}

const now52: Record<ShopStage, Partial<TaskCard>> = {
  options: { waitsIn: "building", candidate: null, pullRequest: null, checksPassed: 0 },
  chosen: { waitsIn: "building", candidate: null, pullRequest: null, checksPassed: 0 },
  built: { state: "testing", candidate: "A", people: ["Tester-1"], line: "Candidate A is held beside its design" },
  differs: { state: "testing", candidate: "A", people: ["Tester-1"], line: "Candidate A is held beside its design" },
};

/** The board of the orders app, with #52 as far as its design. */
export function shopFactory(stage: ShopStage): FactorySnapshot {
  const board = orders({ designsWaiting: stage === "options" ? 1 : 0, healthWaiting: 3 });
  const asks = stage === "options" || stage === "chosen";
  return {
    ...board,
    cards: board.cards.map((c) => (c.id === 52 ? { ...c, ...now52[stage] } : c)),
    decisions: board.decisions.filter((d) => asks || d.task !== 52),
  };
}

export function shopTasks(stage: ShopStage): Record<number, TaskDetail> {
  const cards = shopFactory(stage).cards.filter((c) => [52, 50, 45, 43].includes(c.id));
  const says: Record<number, readonly string[]> = {
    52: [
      "The guest sees at once that the shop is closed.",
      "The next opening time is on the screen.",
      "The menu stays readable.",
    ],
    50: ["The guest sees what is held, and until when, before the card is asked for."],
  };
  return Object.fromEntries(
    cards.map((c) => [
      c.id,
      detailOf(c, {
        includes: [...(says[c.id] ?? [])],
        ticket: c.ticket ? { key: c.ticket, title: "Say when the shop is closed", kind: null, url: null } : null,
      }),
    ]),
  );
}
