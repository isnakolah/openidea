/** The sample design book of Table for Two, and what a change does to it. */
import type {
  DesignBook,
  DesignComment,
  DesignEntry,
  DesignFrame,
  DesignKind,
  DesignPage,
  DesignVersion,
  FactoryAction,
} from "@/platform/ipc";
import * as pages from "./designPages";
import { at } from "./people";
import { message } from "./table";

/** What the kept versions looked like, by digest. */
export const designTexts: Record<string, string> = {
  "checkout-6": pages.checkout("covered"),
  "checkout-5": pages.checkout("declined"),
  "email-1": pages.email("Table 7", "mu"),
};

const version = (number: number, atMs: number, by: string, note: string, digest = `v${number}`): DesignVersion => ({
  number,
  atMs,
  by,
  note,
  digest,
});

const entry = (id: string, kind: DesignKind, name: string, over: Partial<DesignEntry> = {}): DesignEntry => ({
  id,
  kind,
  name,
  state: "inUse",
  version: 1,
  value: null,
  frame: null,
  uses: [],
  width: null,
  comments: 0,
  versions: [version(1, at("09:12", -4), "Factory", "", `${id}-1`)],
  path: null,
  ...over,
});

export const frame = (
  id: string,
  page: string,
  title: string,
  box: [number, number, number, number],
  html: string,
  over: Partial<DesignFrame> = {},
): DesignFrame => ({
  id,
  page,
  title,
  note: null,
  x: box[0],
  y: box[1],
  width: box[2],
  height: box[3],
  html,
  holder: null,
  option: null,
  entry: null,
  revision: 1,
  ...over,
});

export const page = (id: string, title: string, over: Partial<DesignPage> = {}): DesignPage => ({
  id,
  title,
  task: null,
  inUse: false,
  choice: null,
  ...over,
});

const COLOURS: readonly [string, string][] = [
  ["Teal 700", "#1f4e55"],
  ["Teal 500", "#2f7f86"],
  ["Teal 50", "#e6f0f1"],
  ["Sand 100", "#f3f1ec"],
  ["Ink", "#1c1c1c"],
  ["Grey 600", "#666666"],
  ["Paper", "#ffffff"],
  ["Rose 50", "#fdecec"],
  ["Rose 800", "#8d2323"],
];
const TYPE: readonly [string, string][] = [
  ["Large heading", "600 19px/24px Inter"],
  ["Heading", "600 15px/20px Inter"],
  ["Body text", "400 12px/17px Inter"],
  ["Small text", "400 11px/15px Inter"],
];
const slug = (name: string) => name.toLowerCase().replaceAll(" ", "-");
const colours = COLOURS.map(([name, value]) => entry(slug(name), "colour", name, { value }));
const type = TYPE.map(([name, value]) => entry(slug(name), "type", name, { value }));
const spacing = [4, 8, 12, 16, 24, 32].map((n) => entry(`space-${n}`, "spacing", `${n} px`, { value: `${n}px` }));

/** Parts and pictures are drawn by frames of a page of their own. */
const drawn = (
  kind: DesignKind,
  name: string,
  width: number,
  height: number,
  html: string,
  over: Partial<DesignEntry> = {},
) => ({
  entry: entry(slug(name), kind, name, { frame: `f-${slug(name)}`, ...over }),
  frame: frame(`f-${slug(name)}`, "parts", name, [0, 0, width, height], html, { entry: slug(name) }),
});
const BASE = ["teal-700", "sand-100", "ink", "paper", "heading", "body-text"];
const screen = (id: string, name: string, frameId: string, over: Partial<DesignEntry>) =>
  entry(id, "screen", name, { frame: frameId, width: 375, uses: BASE, ...over });
const upTo = (number: number, last: DesignVersion) => ({
  version: number,
  versions: [version(1, at("09:12", -4), "Factory", "", `${last.digest}-first`), last],
});

/** 14:00 on 22 December, with the email being drawn and the staff view waiting for a choice. */
export function tableDesign(over: Partial<DesignBook> = {}): DesignBook {
  const parts = [
    drawn("component", "Order summary", 274, 105, pages.parts.order, { uses: ["paper", "ink"] }),
    drawn("component", "Card fields", 274, 68, pages.parts.card, { uses: ["paper", "body-text"] }),
    drawn("component", "Pay button", 274, 36, pages.parts.pay, { uses: ["teal-700", "paper"] }),
    drawn("component", "Footer", 274, 33, pages.parts.footer, { uses: ["sand-100"] }),
    drawn("component", "Error message", 274, 48, pages.parts.error, { uses: ["rose-50", "rose-800"] }),
    drawn("component", "Booking summary", 300, 76, pages.parts.summary, { uses: ["paper", "ink"] }),
    drawn("component", "Text field", 224, 30, pages.parts.field, { uses: ["paper"] }),
    drawn("asset", "Table for Two", 224, 21, pages.parts.logo),
    ...["Room", "River", "Trout", "Map"].map((name) => drawn("asset", name, 69, 56, pages.photo(name))),
  ];
  const entries = [
    ...colours,
    ...type,
    ...spacing,
    ...parts.map((p) => p.entry),
    screen("checkout", "Checkout", "f-checkout", {
      uses: ["order-summary", "card-fields", "pay-button", "footer", ...BASE],
      version: 7,
      comments: 2,
      versions: [
        version(
          5,
          at("16:20", -1),
          "Designer",
          "Says that the table is still held when a card is declined",
          "checkout-5",
        ),
        version(6, at("09:58"), "Designer", "Card fields moved over the footer", "checkout-6"),
        version(7, at("10:04"), "Designer", "Pay sits under the summary. The footer scrolls", "checkout-7"),
      ],
    }),
    screen(
      "booking-form",
      "Booking form",
      "f-booking",
      upTo(6, version(6, at("14:20", -2), "Designer", "", "booking-6")),
    ),
    screen(
      "menu-page",
      "Menu page",
      "f-menu",
      upTo(5, version(5, at("11:02", -3), "Designer", "Teal 700 for the button", "menu-5")),
    ),
    screen("home-page", "Home page", "f-home", upTo(4, version(4, at("15:40", -3), "Designer", "", "home-4"))),
    screen("email", "Email", "f-narrow", {
      state: "proposed",
      uses: ["booking-summary", ...BASE],
      width: null,
      value: "3 frames",
      comments: 2,
      version: 2,
      versions: [
        version(1, at("13:41"), "Designer", "", "email-1"),
        version(2, at("13:49"), "Designer", "The date is the largest text", "email-2"),
      ],
    }),
    screen("opening-hours", "Opening hours", "f-hours", {}),
  ];
  return {
    revision: 40,
    entries,
    pages: [
      page("p-email", "Email confirmation", { task: 47 }),
      page("p-staff", "Staff view", {
        task: 52,
        choice: {
          question: "How should staff see the evening?",
          options: [
            {
              letter: "A",
              title: "By time",
              tradeoff: "Shows who arrives next. Free tables are not shown.",
              pick: false,
            },
            {
              letter: "B",
              title: "By table",
              tradeoff: "Shows free tables at once. Harder to read on a phone.",
              pick: true,
            },
          ],
          state: "open",
          chosen: null,
          by: null,
          mix: null,
          atMs: null,
        },
      }),
      page("p-plan", "Table plan", { task: 43 }),
      page("p-checkout", "Checkout", {
        inUse: true,
        choice: {
          question: "Where does Pay go on a phone?",
          options: [
            {
              letter: "A",
              title: "Fixed footer",
              tradeoff: "The phone number is always there. It can cover Pay.",
              pick: false,
            },
            {
              letter: "B",
              title: "Pay under the summary",
              tradeoff: "Nothing covers Pay. The footer scrolls.",
              pick: true,
            },
          ],
          state: "chosen",
          chosen: "B",
          by: "You",
          mix: null,
          atMs: at("10:02"),
        },
      }),
      page("p-booking", "Booking form", { inUse: true }),
    ],
    frames: [
      ...parts.map((p) => p.frame),
      frame("f-narrow", "p-email", "Narrow, 375", [32, 52, 248, 212], pages.email(), {
        note: "Being built by #47",
        entry: "email",
      }),
      frame("f-wide", "p-email", "Wide, 600", [340, 52, 330, 195], pages.email(), { note: "Being built by #47" }),
      frame("f-no-table", "p-email", "No table number yet", [32, 328, 248, 212], pages.email("To be confirmed"), {
        note: "Drawing now",
        holder: "Designer-2",
      }),
      frame("f-header", "p-email", "Email header", [340, 328, 300, 38], pages.parts.header, {
        note: "New part",
        holder: "Designer",
      }),
      frame("f-summary", "p-email", "Booking summary", [340, 420, 300, 76], pages.parts.summary, {
        note: "From the book, used as it is",
        entry: "booking-summary",
      }),
      frame("f-by-time", "p-staff", "By time", [0, 0, 500, 404], pages.byTime, { option: "A" }),
      frame("f-by-table", "p-staff", "By table", [560, 0, 500, 404], pages.byTable, { option: "B" }),
      frame("f-checkout-a", "p-checkout", "Checkout", [0, 0, 300, 344], pages.checkout("covered"), { option: "A" }),
      frame("f-checkout", "p-checkout", "Checkout", [32, 54, 300, 344], pages.checkout(), {
        option: "B",
        entry: "checkout",
      }),
      frame("f-booking", "p-booking", "Booking form", [32, 54, 248, 308], pages.booking, { entry: "booking-form" }),
      frame("f-menu", "screens", "Menu page", [0, 0, 248, 328], pages.menu, { entry: "menu-page" }),
      frame("f-home", "screens", "Home page", [0, 0, 248, 336], pages.home, { entry: "home-page" }),
      frame("f-hours", "screens", "Opening hours", [0, 0, 248, 262], pages.hours, { entry: "opening-hours" }),
    ],
    comments: [
      comment("c2", "p-email", "f-no-table", 2, [0.935, 0.68], "drawing", [
        ["Builder-2", "13:52", "What does the email show when the booking has no table number?"],
        ["Designer", "13:55", "“To be confirmed”. It gets a frame of its own."],
        ["Designer-2", "13:57", "On it. The Tester will get this frame as a check too."],
      ]),
      comment("c1", "p-email", "f-narrow", 1, [0.734, 0.33], "changed", [
        ["You", "13:46", "Make the date bigger. It is what people look for."],
        ["Designer", "13:49", "The date is now the largest text. Wide changed with it. Builder 2 has the new version."],
      ]),
      comment("c3", "p-email", "f-wide", 3, [0.957, 0.88], "resolved", [
        ["Tester-2", "13:44", "The grey text was too pale to read. Fixed by Designer, 13:47."],
      ]),
      comment("c4", "p-staff", "f-by-table", 1, [0.948, 0.56], "open", [
        ["Tester-1", "13:30", "Is a free table after 22 still shown?"],
      ]),
      comment("c5", "p-checkout", "f-checkout", 1, [0.9, 0.62], "resolved", [
        ["Tester-1", "10:06", "Pay is visible at 375 px with the keyboard open."],
      ]),
    ],
    present: [
      { member: "Designer", page: "p-email", frame: "f-header", x: 0.6, y: 0.42 },
      { member: "Designer-2", page: "p-email", frame: "f-no-table", x: 0.66, y: 0.66 },
      { member: "Builder-2", page: "p-email", frame: null, x: -400, y: -400 },
    ],
    history: [
      { text: "Designer 2 drew No table number yet", task: 47, message: null, atMs: at("13:57") },
      { text: "Designer saved version 2 of Email", task: 47, message: null, atMs: at("13:49") },
      { text: "Designer asked: How should staff see the evening?", task: 52, message: null, atMs: at("13:28") },
      {
        text: "You chose B, Pay under the summary, for Checkout. It goes into #42",
        task: 42,
        message: null,
        atMs: at("10:02"),
      },
      { text: "Designer saved version 5 of Checkout", task: 42, message: null, atMs: at("16:20", -1) },
      { text: "The project's own files gave 24 designs", task: null, message: null, atMs: at("09:12", -4) },
    ],
    savedMs: at("13:57"),
    ...over,
  };
}

export function comment(
  id: string,
  pageId: string,
  frameId: string | null,
  number: number,
  [x, y]: [number, number],
  state: DesignComment["state"],
  said: readonly [string, string, string][],
): DesignComment {
  return {
    id,
    page: pageId,
    frame: frameId,
    number,
    x,
    y,
    state,
    messages: said.map(([author, time, text], i) => message(`${id}-${i}`, author, at(time), text)),
  };
}

/** Day one: what the project already had, with the Designer's three questions on it. */
export function firstDesign(): DesignBook {
  const items = [
    drawn("component", "Button", 224, 36, pages.parts.button),
    drawn("component", "Text field", 224, 30, pages.parts.field),
    drawn("component", "Card", 224, 56, pages.parts.box),
    drawn("screen", "Home page", 248, 361, pages.home),
    drawn("screen", "Menu page", 248, 361, pages.menu),
    drawn("screen", "Opening hours", 248, 361, pages.hours),
    drawn("screen", "Contact", 248, 361, pages.contact),
    drawn("asset", "Table for Two", 224, 21, pages.parts.logo),
    ...["Room", "River", "Trout"].map((name) => drawn("asset", name, 69, 56, pages.photo(name))),
  ];
  const entries = [...colours, ...type, ...items.map((i) => i.entry)];
  return {
    revision: 3,
    entries,
    pages: [],
    frames: items.map((i) => i.frame),
    comments: [
      comment("q1", "book", "teal-500", 1, [0.81, 1], "open", [
        [
          "Designer",
          "09:14",
          "The Menu page uses this teal for its button. Every other page uses Teal 700. I made Teal 700 the button colour.",
        ],
      ]),
      comment("q2", "book", "menu-page", 2, [0.91, 0.046], "open", [
        ["Designer", "09:15", "Home and Menu page both say “Menu” at the top. I kept it as the link to the menu."],
      ]),
      comment("q3", "book", "trout", 3, [0.98, 0.05], "open", [
        ["Designer", "09:15", "No page uses these three photos. I kept them for the Menu page."],
      ]),
    ],
    present: [{ member: "Designer", page: "book", frame: "gone", x: 0, y: 0 }],
    history: [{ text: "The project's own files gave 24 designs", task: null, message: null, atMs: at("09:12") }],
    savedMs: at("09:15"),
  };
}

let made = 0;

/** What the factory does with a design action, near enough to try the tab in a browser. */
export function applyDesign(book: DesignBook, action: FactoryAction): { book: DesignBook; made: string | null } {
  const now = Date.now();
  const next = (over: Partial<DesignBook>, id: string | null = null) => ({
    book: { ...book, revision: book.revision + 1, savedMs: now, ...over },
    made: id,
  });
  const frames = (id: string, change: (f: DesignFrame) => DesignFrame) =>
    next({ frames: book.frames.map((f) => (f.id === id ? change(f) : f)) }, id);
  const comments = (id: string, change: (c: DesignComment) => DesignComment) =>
    next({ comments: book.comments.map((c) => (c.id === id ? change(c) : c)) }, id);
  const added = (on: string, frameId: string | null, place: [number, number], text: string): DesignComment => {
    const id = `new-${++made}`;
    const number = Math.max(0, ...book.comments.filter((c) => c.page === on).map((c) => c.number)) + 1;
    return {
      ...comment(id, on, frameId, number, place, "open", []),
      messages: [message(`${id}-0`, "You", now, text)],
    };
  };
  switch (action.type) {
    case "designFrameSave": {
      const others = book.frames.filter((f) => f.id !== action.frame.id);
      return next(
        { frames: [...others, { ...action.frame, revision: action.frame.revision + 1, holder: "You" }] },
        action.frame.id,
      );
    }
    case "designFrameMove":
      return frames(action.frame, (f) => ({ ...f, x: action.x, y: action.y }));
    case "designFrameRemove":
      return next({ frames: book.frames.filter((f) => f.id !== action.frame) });
    case "designHold":
      return frames(action.frame, (f) => ({ ...f, holder: action.hold ? "You" : null }));
    case "designComment": {
      const written = added(action.page, action.frame, [action.x, action.y], action.text);
      return next({ comments: [...book.comments, written] }, written.id);
    }
    case "designReply":
      return comments(action.comment, (c) => ({
        ...c,
        state: c.state === "changed" || c.state === "resolved" ? "open" : c.state,
        messages: [...c.messages, message(`${c.id}-${c.messages.length}`, "You", now, action.text)],
      }));
    case "designResolve":
      return comments(action.comment, (c) => ({ ...c, state: "resolved" }));
    case "designAccept":
      return next({
        pages: book.pages.map((p) =>
          p.id !== action.page
            ? p
            : {
                ...p,
                built: {
                  ...(p.built ?? { picture: null, checked: null, differences: [], by: "You", atMs: now }),
                  candidate: action.candidate,
                  accepted: true,
                },
              },
        ),
      });
    case "designChoose":
    case "designMix": {
      const words = action.type === "designChoose" ? action.note : null;
      const chosen = book.frames.find(
        (f) => action.type === "designChoose" && f.page === action.page && f.option === action.option,
      );
      const noted = words ? added(action.page, chosen?.id ?? null, [0.92, 0.08], words) : null;
      return next({
        ...(noted && { comments: [...book.comments, noted] }),
        pages: book.pages.map((p) =>
          p.id !== action.page || !p.choice
            ? p
            : {
                ...p,
                choice:
                  action.type === "designChoose"
                    ? { ...p.choice, state: "chosen", chosen: action.option, by: "You", mix: null, atMs: now }
                    : { ...p.choice, state: "open", chosen: null, by: null, mix: action.text, atMs: now },
              },
        ),
      });
    }
    case "designEntrySave":
      return next({ entries: book.entries.map((e) => (e.id === action.entry.id ? action.entry : e)) }, action.entry.id);
    default:
      return { book, made: null };
  }
}
