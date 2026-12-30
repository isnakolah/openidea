/** Books for the design canvas: one long enough to scroll through, and what each of its drawn states needs. */
import type {
  DesignBook,
  DesignDifferences,
  DesignFrame,
  DesignLeft,
  DesignPage,
  DesignPresence,
  FactorySnapshot,
  Message,
} from "@/platform/ipc";
import { designTexts, frame, keep, page, state, tableDesign, TIP, tipChanges } from "./design";
import * as pages from "./designPages";
import { at } from "./people";
import { PLACE, storyDesign, TIP_PAGE } from "./stories";
import { say } from "./task-parts";

const PHONE = [0, 0, 375, 480] as const;

/** Opening hours is a screen of the guests; what it becomes was drawn for the staff, who close the house. */
const HOLIDAY = "holiday-hours";
const BUILT_HOURS = "site/hours";

const more: readonly DesignPage[] = [
  page(HOLIDAY, "Closed on a holiday", { group: "staff", place: 2 }),
  page("reminder", "The day before", { group: "messages", part: "before" }),
  page("late", "Running late", { group: "messages", place: 1, part: "evening" }),
  page("cancelled", "Booking cancelled", { group: "messages", place: 2, part: "evening" }),
  page("find-us", "Find us", { shelf: "built", group: "guests", place: 2 }),
  page("evening", "The evening", { shelf: "built", group: "staff" }),
];
const moreFrames = (): DesignFrame[] => [
  frame("hours", HOLIDAY, "Opening hours", PHONE, null, {
    becomes: BUILT_HOURS,
    states: [
      state("usual", "Usual", pages.hours, { from: `${BUILT_HOURS}/usual` }),
      state("closed", "Closed today", pages.closedPage),
    ],
  }),
  frame("message", "reminder", "The day before", PHONE, null, {
    states: [
      state("usual", "Usual", pages.email("Table 7")),
      state("no-table", "No table number yet", pages.email("To be confirmed")),
    ],
  }),
  frame("message", "late", "Running late", PHONE, pages.contact),
  frame("message", "cancelled", "Booking cancelled", PHONE, pages.email("Cancelled")),
  frame("contact", "find-us", "Contact", PHONE, pages.contact),
  frame("tables", "evening", "Tables of tonight", [0, 0, 700, 420], pages.tablePlan),
];

/** Three features, what is built for two of them, components and assets. */
export function wholeDesign(over: Partial<DesignBook> = {}): DesignBook {
  const book = tableDesign();
  return {
    ...book,
    groups: [
      ...book.groups,
      {
        id: "messages",
        title: "Messages to guests",
        story:
          "As a guest, I want to hear in time what changes about my table, so that I never stand before a closed door.",
        parts: [
          { id: "before", title: "Before the evening" },
          { id: "evening", title: "On the evening" },
        ],
      },
    ],
    pages: [...book.pages, ...more],
    frames: [...book.frames, ...moreFrames()],
    ...over,
  };
}

/** Nothing was drawn or captured yet. */
export const emptyDesign = (): DesignBook =>
  wholeDesign({
    groups: [],
    pages: [],
    frames: [],
    comments: [],
    present: [],
    left: [],
    entries: [],
    history: [],
    builtBy: "browser",
    capture: null,
  });

export const UNDRAWN = `${TIP_PAGE}/checkout/declined`;
/** One drawing that can't be shown, and one page whose file can't be read. */
export function troubledDesign(): DesignBook {
  const book = wholeDesign();
  const text = "Git left a conflict in this file.";
  return {
    ...book,
    pages: book.pages.map((p) => (p.id === "late" ? { ...p, problem: text } : p)),
    frames: book.frames
      .filter((f) => f.page !== "late")
      .map((f) =>
        f.id === `${TIP_PAGE}/checkout`
          ? {
              ...f,
              states: f.states.map((s) =>
                s.id === "declined" ? { ...s, digest: null, problem: "The drawing's file is missing." } : s,
              ),
            }
          : f,
      ),
    trouble: [{ path: ".openidea/design/next/late/page.json", page: "late", text }],
  };
}

/** Every screen of the tip is drawn, so that it can be approved. */
export function drawnDesign(): DesignBook {
  const book = wholeDesign();
  return { ...book, frames: book.frames.filter((f) => f.id !== `${TIP_PAGE}/thanks`) };
}

/** The task that built the tip. */
const BUILDS = 52;
/** The tip as a task built it: one state has two differences, the other one matches. */
export function builtDesign(): DesignBook {
  const book = drawnDesign();
  const digestOf = (id: string) => book.frames.find((f) => f.id === TIP)?.states.find((s) => s.id === id)?.digest ?? "";
  const usual = keep(
    designTexts[digestOf("usual")]!.replace("border-top:1px solid #ececec;padding-top:4px", "padding-top:4px").replace(
      ".pay{height:36px;",
      ".pay{height:36px;margin-top:8px;",
    ),
  );
  return {
    ...book,
    pages: book.pages.map((p) => {
      // The sample's other design of the same task.
      if (p.id === "staff-view") return { ...p, task: null };
      if (p.id !== TIP_PAGE) return p;
      return {
        ...p,
        task: { number: BUILDS, title: p.title },
        standing: "built",
        differences: 2,
        approval: {
          id: "approval-tip",
          story: BUILDS,
          kept: false,
          by: "You",
          atMs: at("11:50"),
          pickedUp: { by: "Builder-5", atMs: at("12:10") },
          canTakeBack: false,
        },
        built: {
          candidate: "A",
          picture: null,
          checked: "Checked at 393 and 320 px wide, and with large text.",
          differences: ["The sum has no line above it."],
          frames: [
            {
              frame: TIP,
              state: "usual",
              document: usual,
              differences: [{ kind: "style", at: ".pay", was: null, now: "margin-top: 8px;" }],
            },
            { frame: TIP, state: "declined", document: digestOf("declined"), differences: [] },
          ],
          by: "Tester-1",
          atMs: at("14:20"),
          accepted: false,
        },
      };
    }),
  };
}
/** The board while the Tester holds what was built from the tip beside it. */
export const builtFactory = (factory: FactorySnapshot): FactorySnapshot => ({
  ...factory,
  cards: factory.cards.map((c) =>
    c.id === BUILDS
      ? {
          ...c,
          title: "Tip at checkout",
          state: "testing",
          candidate: "A",
          people: ["Tester-1"],
          after: [],
          line: "Candidate A is held beside its design",
        }
      : c,
  ),
});

/** The tip changes more than fits beside it, in a screen that has changed itself since. */
export function longChanges(): Record<string, DesignDifferences> {
  const spot = `${TIP}/usual`;
  const tip = tipChanges[spot]!;
  return {
    [spot]: {
      ...tip,
      movedOn: true,
      differences: [
        { kind: "text", at: ".rw:nth-child(2) > span", was: "Window table", now: "Window table, by the river" },
        {
          kind: "text",
          at: ".mu",
          was: "You can cancel until noon",
          now: "You can cancel until noon. The tip comes back too",
        },
        { kind: "text", at: ".pay", was: "Pay $20.00", now: "Pay $22.00" },
        ...tip.differences,
      ],
    },
  };
}

/** Names as long as people and translations make them. */
export function longNamesDesign(): DesignBook {
  const book = wholeDesign();
  const titles: Record<string, string> = {
    [PLACE]: "Where the button to pay the deposit goes while the keyboard of the phone is open",
    [TIP_PAGE]: "A tip for the kitchen and the service, picked before the card is asked for",
  };
  return {
    ...book,
    groups: book.groups.map((g) =>
      g.id === "guests" ? { ...g, title: "For guests who book, pay and come back without an account of their own" } : g,
    ),
    pages: book.pages.map((p) => ({ ...p, title: titles[p.id] ?? p.title })),
    frames: book.frames.map((f) =>
      f.page === TIP_PAGE
        ? {
            ...f,
            states: f.states.map((s) => ({ ...s, title: `${s.title}, with the largest text size of the phone` })),
          }
        : f,
    ),
  };
}

const TIP_LEFT: Omit<DesignLeft, "why" | "became"> = {
  page: TIP_PAGE,
  title: "Tip at checkout",
  task: "Pay and tip",
  on: "2026-12-22",
};
const without = (book: DesignBook, id: string, left: DesignLeft): DesignBook => ({
  ...book,
  pages: book.pages.filter((p) => p.id !== id),
  frames: book.frames.filter((f) => f.page !== id),
  comments: book.comments.filter((c) => c.page !== id),
  present: book.present.filter((p) => p.page !== id),
  left: [...book.left, left],
});
/** The tip was built since and is the checkout now. */
export const builtSince = (book: DesignBook = storyDesign("building")): DesignBook =>
  without(book, TIP_PAGE, { ...TIP_LEFT, why: "built", became: ["booking/checkout"] });
/** The tip was thrown away since. */
export const thrownAway = (book: DesignBook = storyDesign("building")): DesignBook =>
  without(book, TIP_PAGE, { ...TIP_LEFT, why: "dropped", task: null, became: [] });

/** The Designer on a frame: draws there, or reads. */
export const designerOn = (spot: string, doing: "draws" | "reads" = "draws"): DesignPresence => {
  const [on = "", name, drawn] = spot.split("/");
  return { member: "Designer", page: on, frame: `${on}/${name}`, state: drawn ?? null, doing, x: 0.6, y: 0.4 };
};

/** The same book with `spots` drawn anew: they are new to whoever looked before. */
export const drawnAgain = (book: DesignBook, spots: readonly string[], over: Partial<DesignBook> = {}): DesignBook => ({
  ...book,
  frames: book.frames.map((f) => ({
    ...f,
    states: f.states.map((s) => {
      const html = spots.includes(`${f.id}/${s.id}`) && s.digest !== null ? designTexts[s.digest] : undefined;
      return html === undefined ? s : { ...s, digest: keep(html.replace("<body>", '<body style="color:#1f4e55">')) };
    }),
  })),
  ...over,
});

/** Two designs of one feature that can both be approved, small enough to stand beside each other. */
export function payDesign(): DesignBook {
  const book = storyDesign();
  return {
    ...book,
    pages: book.pages.map((p) =>
      p.id === PLACE || p.id === TIP_PAGE
        ? page(p.id, p.title, { ...p, task: null, approval: null, standing: null })
        : p,
    ),
    frames: book.frames.filter((f) => f.id !== `${TIP_PAGE}/form`),
  };
}

/** The Designer drew the tip, in the activity of its story. */
export const drewTip = (): Message =>
  say("story-drew", "Designer", "14:40", "The tip stands over the sum now, and the button names both.", {
    design: { spot: `${TIP_PAGE}/checkout/usual`, shelf: "next" },
  });
/** The Lead asks which of the two staff views it is. */
export const asksStaffView = (): Message =>
  say(
    "lead-asks",
    "Lead",
    "15:06",
    "The staff view has two ways. By table shows the free ones at once, so I would take B. Which one is it?",
    { task: null, kind: "told", design: { spot: "staff-view/by-table/usual", shelf: "next" } },
  );

/** How many features, designs in each and states of a design a large book has: 1,500 states. */
const LARGE = { features: 15, designs: 20, states: 5 };

/** A book of 1,500 states, in features of twenty designs. */
export function largeDesign(): DesignBook {
  const book = tableDesign({ comments: [], present: [], left: [], trouble: [] });
  const drawings = [pages.home, pages.menu, pages.hours, pages.contact, pages.booking];
  const groups = Array.from({ length: LARGE.features }, (_, g) => ({
    id: `feature-${g + 1}`,
    title: `Feature ${g + 1}`,
  }));
  const designs = groups.flatMap((group) =>
    Array.from({ length: LARGE.designs }, (_, i) =>
      page(`${group.id}-${i + 1}`, `${group.title}, design ${i + 1}`, { group: group.id, place: i }),
    ),
  );
  return {
    ...book,
    entries: book.entries.filter((e) => ["colour", "type", "spacing"].includes(e.kind)),
    groups,
    pages: designs,
    frames: designs.map((p) =>
      frame("screen", p.id, p.title, PHONE, null, {
        states: drawings
          .slice(0, LARGE.states)
          // Each its own document, as in a real book.
          .map((html, i) => state(`state-${i + 1}`, `State ${i + 1}`, html.replace("Table for Two", p.title))),
      }),
    ),
  };
}
