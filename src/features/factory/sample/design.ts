/** The sample design book of Table for Two, and what a change does to it. */
import type {
  DesignBook,
  DesignCaptured,
  DesignComment,
  DesignDifferences,
  DesignDrawing,
  DesignDrawingOf,
  DesignDrawRequest,
  DesignEntry,
  DesignFrame,
  DesignFrameState,
  DesignKind,
  DesignOpening,
  DesignPage,
  DesignScreen,
  DesignStanding,
  DesignVersion,
  FactoryAction,
} from "@/platform/ipc";
import { useDesignCapture } from "@/workbench/contributions";
import { screenOf } from "../design/model";
import * as pages from "./designPages";
import { at } from "./people";

/** Every drawing of the sample by its digest, those of earlier versions too. */
export const designTexts: Record<string, string> = {
  "checkout-6": pages.checkout("covered"),
  "checkout-5": pages.checkout("declined"),
  "email-1": pages.email("Table 7", "mu"),
};

/** Keeps a drawing and gives its digest: the same text has the same one, as with the factory. */
export function keep(html: string): string {
  let hash = 5381;
  for (let i = 0; i < html.length; i++) hash = (Math.imul(hash, 33) ^ html.charCodeAt(i)) >>> 0;
  const digest = `d${hash.toString(16)}-${html.length}`;
  designTexts[digest] = html;
  return digest;
}

const version = (digest: string, atMs: number, by: string, note = ""): DesignVersion => ({ digest, atMs, by, note });

const entry = (id: string, kind: DesignKind, name: string, over: Partial<DesignEntry> = {}): DesignEntry => ({
  id,
  kind,
  name,
  state: "inUse",
  value: null,
  frame: null,
  uses: [],
  width: null,
  path: null,
  captured: false,
  versions: [version(`${id}-1`, at("09:12", -4), "Factory")],
  ...over,
});

export const state = (
  id: string,
  title: string,
  html: string | null,
  over: Partial<DesignFrameState> = {},
): DesignFrameState => ({
  id,
  title,
  width: null,
  height: null,
  from: null,
  movedOn: false,
  digest: html === null ? null : keep(html),
  bytes: html?.length ?? 0,
  problem: null,
  ...over,
});

/** A frame in its usual state; more of them come with `over`. Its id is that of its page and its own name. */
export const frame = (
  name: string,
  page: string,
  title: string,
  box: readonly [number, number, number, number],
  html: string | null,
  over: Partial<DesignFrame> = {},
): DesignFrame => ({
  id: `${page}/${name}`,
  page,
  title,
  caption: null,
  row: null,
  x: box[0],
  y: box[1],
  width: box[2],
  height: box[3],
  option: null,
  entry: null,
  becomes: null,
  states: [state("usual", "Usual", html)],
  holder: null,
  ...over,
});

export const standingNow = ({ shelf, choice, task, approval, standing }: DesignPage): DesignStanding | null => {
  if (shelf === "built") return null;
  if (choice?.state === "open") return "offered";
  if (task) return standing === "building" || standing === "built" ? standing : "task";
  // Kept until there is a factory to make its story.
  if (approval) return "task";
  return choice ? "chosen" : "drawn";
};

export const page = (id: string, title: string, over: Partial<DesignPage> = {}): DesignPage => {
  const made: DesignPage = {
    id,
    shelf: "next",
    title,
    group: null,
    place: 0,
    ownStyles: false,
    rows: [],
    choice: null,
    task: null,
    built: null,
    standing: null,
    copyOf: null,
    problem: null,
    ...over,
  };
  return { ...made, standing: standingNow(made) };
};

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
  entry: entry(slug(name), kind, name, { frame: `parts/${slug(name)}`, ...over }),
  frame: frame(slug(name), "parts", name, [0, 0, width, height], html, { entry: slug(name) }),
});
/** Laid out in columns, as the capture does it. */
const inColumns = (frames: readonly DesignFrame[]) =>
  frames.map((f, i) => ({ ...f, x: 32 + (i % 3) * 340, y: 54 + Math.floor(i / 3) * 170 }));
/** The checkout with a tip to pick, over the sum. */
const tipped = (how: "now" | "declined") =>
  pages
    .checkout(how)
    .replace(
      "</body>",
      '<div class="bb"><div class="bx"><div class="rw"><span>Tip</span><span>10 %</span></div></div></div></body>',
    );
export const TIP = "checkout-tip/checkout";
const BASE = ["teal-700", "sand-100", "ink", "paper", "heading", "body-text"];
const screen = (id: string, name: string, frameId: string, over: Partial<DesignEntry>) =>
  entry(id, "screen", name, { frame: frameId, width: 375, uses: BASE, ...over });
const upTo = (last: DesignVersion) => ({
  versions: [version(`${last.digest}-first`, at("09:12", -4), "Factory"), last],
});

const OPENING: DesignOpening = { run: null, scheme: "light", clock: null, fresh: false };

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
    screen("checkout", "Checkout", "booking/checkout", {
      uses: ["order-summary", "card-fields", "pay-button", "footer", ...BASE],
      captured: true,
      versions: [
        version("checkout-5", at("16:20", -1), "Designer", "Says that the table is still held when a card is declined"),
        version("checkout-6", at("09:58"), "Designer", "Card fields moved over the footer"),
        version("checkout-7", at("10:04"), "Designer", "Pay sits under the summary. The footer scrolls"),
      ],
    }),
    screen("booking-form", "Booking form", "booking/form", upTo(version("booking-6", at("14:20", -2), "Designer"))),
    screen(
      "menu-page",
      "Menu page",
      "site/menu",
      upTo(version("menu-5", at("11:02", -3), "Designer", "Teal 700 for the button")),
    ),
    screen("home-page", "Home page", "site/home", upTo(version("home-4", at("15:40", -3), "Designer"))),
    screen("email", "Email", "email/narrow", {
      state: "proposed",
      uses: ["booking-summary", ...BASE],
      width: null,
      value: "3 frames",
      versions: [
        version("email-1", at("13:41"), "Designer"),
        version("email-2", at("13:49"), "Designer", "The date is the largest text"),
      ],
    }),
    screen("opening-hours", "Opening hours", "site/hours", {}),
  ];
  return {
    groups: [
      { id: "guests", title: "For guests" },
      { id: "staff", title: "For staff" },
    ],
    entries,
    pages: [
      page("site", "Website", { shelf: "built", group: "guests" }),
      page("booking", "Booking", {
        shelf: "built",
        group: "guests",
        place: 1,
        rows: [{ id: "phone", title: "On a phone" }],
      }),
      page("parts", "Components", { shelf: "built" }),
      page("email", "Email confirmation", {
        group: "guests",
        task: { number: 47, title: "Send an email when a table is booked" },
        standing: "building",
      }),
      page("pay-place", "Where Pay goes", {
        group: "guests",
        place: 1,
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
          note: "Keep the phone number where it is.",
          mix: null,
          atMs: at("10:02"),
        },
      }),
      page("checkout-tip", "Tip at checkout", {
        group: "guests",
        place: 2,
        ownStyles: true,
        rows: [
          { id: "phone", title: "On a phone" },
          { id: "after", title: "After paying" },
        ],
      }),
      page("staff-view", "Staff view", {
        group: "staff",
        task: { number: 52, title: "Show staff the evening" },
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
          note: null,
          mix: null,
          atMs: null,
        },
      }),
      page("table-plan", "Table plan", {
        group: "staff",
        place: 1,
        task: { number: 43, title: "Draw the tables of tonight" },
        standing: "built",
      }),
    ],
    frames: [
      frame("home", "site", "Home page", [32, 54, 248, 336], pages.home, { entry: "home-page" }),
      frame("menu", "site", "Menu page", [340, 54, 248, 328], pages.menu, { entry: "menu-page" }),
      frame("hours", "site", "Opening hours", [648, 54, 248, 262], pages.hours, { entry: "opening-hours" }),
      frame("form", "booking", "Booking form", [32, 90, 248, 308], pages.booking, {
        row: "phone",
        entry: "booking-form",
      }),
      frame("checkout", "booking", "Checkout", [340, 90, 300, 344], pages.checkout(), {
        row: "phone",
        caption: "What is paid now, and what is paid at the table.",
        entry: "checkout",
        states: [
          state("usual", "Usual", pages.checkout()),
          state("declined", "Card declined", pages.checkout("declined")),
        ],
      }),
      ...inColumns(parts.map((p) => p.frame)),
      frame("narrow", "email", "Narrow, 375", [32, 52, 248, 212], pages.email(), { entry: "email" }),
      frame("wide", "email", "Wide, 600", [340, 52, 330, 195], pages.email()),
      frame("no-table", "email", "No table number yet", [32, 328, 248, 212], pages.email("To be confirmed"), {
        holder: "Designer-2",
      }),
      frame("header", "email", "Email header", [340, 328, 300, 38], pages.parts.header, { holder: "Designer" }),
      frame("summary", "email", "Booking summary", [340, 420, 300, 76], pages.parts.summary, {
        entry: "booking-summary",
      }),
      frame("checkout-a", "pay-place", "Checkout", [0, 0, 300, 344], pages.checkout("covered"), { option: "A" }),
      frame("checkout-b", "pay-place", "Checkout", [32, 54, 300, 344], pages.checkout(), {
        option: "B",
        becomes: "booking/checkout",
      }),
      frame("checkout", "checkout-tip", "Checkout", [32, 110, 300, 420], null, {
        row: "phone",
        caption: "The tip is picked before paying, and never picked for the guest.",
        becomes: "booking/checkout",
        states: [
          state("usual", "Usual", tipped("now"), { from: "booking/checkout/usual" }),
          state("declined", "Card declined", tipped("declined"), { from: "booking/checkout/declined", movedOn: true }),
        ],
      }),
      frame("form", "checkout-tip", "Booking form", [392, 110, 248, 308], pages.booking, {
        row: "phone",
        becomes: "booking/form",
      }),
      frame("thanks", "checkout-tip", "Thank you", [700, 110, 248, 212], null, { row: "after" }),
      frame("by-time", "staff-view", "By time", [0, 0, 500, 404], pages.byTime, { option: "A" }),
      frame("by-table", "staff-view", "By table", [560, 0, 500, 404], pages.byTable, { option: "B" }),
      frame("tonight", "table-plan", "Tonight", [32, 54, 280, 500], pages.tablePlan),
    ],
    comments: [
      comment("c2", "email", "email/no-table", 2, [0.935, 0.68], "drawing", [
        ["Builder-2", "13:52", "What does the email show when the booking has no table number?"],
        ["Designer", "13:55", "“To be confirmed”. It gets a frame of its own."],
        ["Designer-2", "13:57", "On it. The Tester will get this frame as a check too."],
      ]),
      comment("c1", "email", "email/narrow", 1, [0.734, 0.33], "changed", [
        ["You", "13:46", "Make the date bigger. It is what people look for."],
        ["Designer", "13:49", "The date is now the largest text. Wide changed with it. Builder 2 has the new version."],
      ]),
      comment("c3", "email", "email/wide", 3, [0.957, 0.88], "resolved", [
        ["Tester-2", "13:44", "The grey text was too pale to read. Fixed by Designer, 13:47."],
      ]),
      comment("c4", "staff-view", "staff-view/by-table", 1, [0.948, 0.56], "open", [
        ["Tester-1", "13:30", "Is a free table after 22 still shown?"],
      ]),
      comment("c5", "pay-place", "pay-place/checkout-b", 1, [0.9, 0.62], "resolved", [
        ["Tester-1", "10:06", "Pay is visible at 375 px with the keyboard open."],
      ]),
    ],
    left: [
      {
        page: "booking-start",
        title: "Book without an account",
        why: "built",
        became: ["booking/form"],
        task: "Let a guest book without an account",
        on: "2026-12-20",
      },
    ],
    builtBy: "command",
    capture: "pnpm capture --frames {frames}",
    screens: [],
    opening: OPENING,
    samples: [],
    trouble: [],
    present: [
      { member: "Designer", page: "email", frame: "email/header", state: "usual", doing: "draws", x: 0.6, y: 0.42 },
      {
        member: "Designer-2",
        page: "email",
        frame: "email/no-table",
        state: "usual",
        doing: "reads",
        x: 0.66,
        y: 0.66,
      },
      { member: "Builder-2", page: "email", frame: null, doing: "reads", x: -400, y: -400 },
    ],
    history: [
      { text: "The project's own files gave 24 designs", atMs: at("09:12", -4) },
      { text: "Designer drew Checkout again", atMs: at("16:20", -1) },
      { text: "You chose B, Pay under the summary, for Where Pay goes", atMs: at("10:02") },
      { text: "Designer asked: How should staff see the evening?", atMs: at("13:28") },
      { text: "Designer drew Email for #47", atMs: at("13:49") },
      { text: "Designer 2 drew No table number yet", atMs: at("13:57") },
    ],
    ...over,
  };
}

const listed = (id: string, title: string, on: string, address: string, more: readonly [string, string][] = []) =>
  ({
    id,
    title,
    page: on,
    group: "For guests",
    row: null,
    caption: null,
    place: null,
    address,
    width: 375,
    height: null,
    part: null,
    states: [["usual", "Usual"] as const, ...more].map(([state, name]) => ({
      id: state,
      title: name,
      address: null,
      width: null,
      height: null,
      steps: [],
    })),
    problem: null,
  }) satisfies DesignScreen;

/** The screens of the booking site, as Find Screens lists them. */
const SCREENS: DesignScreen[] = [
  listed("site/home", "Home page", "Website", "/"),
  listed("site/menu", "Menu page", "Website", "/menu"),
  listed("site/hours", "Opening hours", "Website", "/hours"),
  listed("booking/form", "Booking form", "Booking", "/book"),
  listed("booking/checkout", "Checkout", "Booking", "/book/pay", [["declined", "Card declined"]]),
];

/** The same book in a project whose screens the browser draws. */
export const browserDesign = (over: Partial<DesignBook> = {}): DesignBook =>
  tableDesign({ builtBy: "browser", capture: null, screens: SCREENS, ...over });

/** Before the first capture: the browser has not drawn anything yet. */
export function uncapturedDesign(): DesignBook {
  const { pages: all, frames } = tableDesign();
  const next = all.filter((p) => p.shelf === "next");
  return browserDesign({
    opening: { ...OPENING, scheme: null },
    pages: next,
    frames: frames.filter((f) => next.some((p) => p.id === f.page)),
    left: [],
  });
}

export const captured = (over: Partial<DesignCaptured> = {}): DesignCaptured => ({
  new: [],
  changed: [],
  gone: [],
  same: 0,
  failed: [],
  refused: [],
  notes: [],
  ...over,
});

let jobs = 0;

/** A capture that finds every screen as it was, slowly enough to see it go on. */
export function captureSample({ screens = [] }: DesignBook, names: readonly string[]): number {
  const job = ++jobs;
  const wanted = screens.filter((s) => !names.length || names.includes(s.id));
  let done = 0;
  const step = () => {
    const screen = wanted[done];
    if (screen) {
      useDesignCapture.setState({ done: done++, screen: screen.id });
      setTimeout(step, 300);
    } else {
      const last = captured({ same: wanted.reduce((n, s) => n + s.states.length, 0) });
      useDesignCapture.setState({ job: null, done: 0, of: 0, screen: null, last });
    }
  };
  useDesignCapture.setState({ job, done: 0, of: wanted.length, screen: null });
  setTimeout(step, 300);
  return job;
}

/** What the tip changes in the checkout. */
export const tipChanges: Record<string, DesignDifferences> = {
  [`${TIP}/usual`]: {
    from: "booking/checkout/usual",
    movedOn: false,
    differences: [
      {
        kind: "added",
        at: "body > .bb:last-child",
        was: null,
        now: '<div class="bx"><div class="rw"><span>Tip</span><span>10 %</span></div></div>',
      },
      { kind: "text", at: ".tt > span", was: "To pay now", now: "To pay now, with the tip" },
      { kind: "rule", at: ".bx", was: "padding: 8px 10px;", now: "padding: 8px 10px; border-color: var(--accent);" },
    ],
    css: ".tip {\n  display: flex;\n  gap: 8px;\n}\n",
    tokens: [],
    sources: [],
  },
};

/** How the checkout with a tip was drawn before, newest first. */
export const tipVersions: Record<string, DesignVersion[]> = {
  [`${TIP}/usual`]: [
    version("checkout-6", at("11:40"), "Designer", "The tip stood over the card"),
    version("checkout-5", at("11:20"), "Designer"),
  ],
};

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
    frameState: null,
    number,
    x,
    y,
    state,
    messages: said.map(([by, time, text]) => ({ by, atMs: at(time), text })),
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
    groups: [],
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
    present: [{ member: "Designer", page: "book", frame: "gone", state: null, doing: "reads", x: 0, y: 0 }],
    left: [],
    builtBy: "browser",
    capture: null,
    screens: [],
    opening: OPENING,
    samples: [],
    trouble: [],
    history: [{ text: "The project's own files gave 24 designs", atMs: at("09:12") }],
  };
}

let made = 0;

const idFrom = (title: string) => `${slug(title).replace(/[^a-z0-9-]/g, "") || "page"}-${++made}`;
/** What the factory left as it was: `null` says that. */
const said = <T extends object>(over: T) =>
  Object.fromEntries(Object.entries(over).filter(([, v]) => v !== null)) as { [K in keyof T]?: NonNullable<T[K]> };

/** A frame that was removed, and what it takes to put it back. */
interface Removed {
  frame: DesignFrame;
  /** Its place among the frames of its page. */
  at: number;
  /** Those that overlapped it before. */
  over: string[];
  /** The state each comment on it was about. */
  comments: Map<string, string | null>;
  entries: string[];
}
const removed = new Map<string, Removed>();

const covers = (a: DesignFrame, b: DesignFrame) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function withoutFrame(book: DesignBook, frame: DesignFrame): Partial<DesignBook> {
  const { id } = frame;
  const beside = book.frames.filter((f) => f.page === frame.page);
  removed.set(id, {
    frame: { ...frame, holder: null },
    at: beside.indexOf(frame),
    over: beside.filter((f) => f !== frame && covers(f, frame)).map((f) => f.id),
    comments: new Map(book.comments.filter((c) => c.frame === id).map((c) => [c.id, c.frameState])),
    entries: book.entries.filter((e) => e.frame === id).map((e) => e.id),
  });
  return {
    frames: book.frames.filter((f) => f !== frame),
    comments: book.comments.map((c) => (c.frame === id ? { ...c, frame: null, frameState: null } : c)),
    entries: book.entries.map((e) => (e.frame === id ? { ...e, frame: null } : e)),
    present: book.present.map((p) => (p.frame === id ? { ...p, frame: null, state: null } : p)),
  };
}

/** Puts a removed frame back where it was, or refuses as the factory does (`design/removed.rs`, `design/sync.rs`). */
function withFrameBack(book: DesignBook, on: string, id: string): Partial<DesignBook> {
  const kept = removed.get(id);
  if (kept?.frame.states.some((s) => (s.digest === null ? s.bytes > 0 : !(s.digest in designTexts))))
    throw new Error(`A drawing of ${kept.frame.title} is not kept any more, so it can't be put back.`);
  const page = book.pages.find((p) => p.id === on);
  if (!page) throw new Error(`There is no page ${on}`);
  if (page.shelf === "built")
    throw new Error("Only the capture changes what is built. Copy the frame to Coming Next and change it there.");
  const there = book.frames.find((f) => f.id === id);
  if (there) throw new Error(`${there.title} has its place on the page now. Nothing was put back.`);
  if (kept?.frame.page !== on) throw new Error("This frame is not kept any more, so it can't be put back.");
  const { frame } = kept;
  const beside = book.frames.filter((f) => f.page === on);
  const inTheWay = beside.find((f) => !kept.over.includes(f.id) && covers(f, frame));
  if (inTheWay) throw new Error(`${inTheWay.title} stands where ${frame.title} was. Move it first.`);
  if (frame.row !== null && !page.rows.some((r) => r.id === frame.row))
    throw new Error(`The row ${frame.title} was in is gone. Nothing was put back.`);
  const isNext = (name: string) => book.pages.some((p) => p.id === name && p.shelf === "next" && p.copyOf === null);
  const same =
    frame.becomes !== null &&
    isNext(on) &&
    book.frames.find((f) => f.option === frame.option && screenOf(f) === frame.becomes && isNext(f.page));
  if (same) throw new Error(`${same.title} becomes ${frame.becomes} already`);

  removed.delete(id);
  const next = beside[kept.at];
  const last = beside.at(-1);
  const to = next ? book.frames.indexOf(next) : last ? book.frames.indexOf(last) + 1 : book.frames.length;
  return {
    frames: book.frames.toSpliced(to, 0, frame),
    // A comment that was put on another frame since stays there.
    comments: book.comments.map((c) =>
      c.page === on && c.frame === null && kept.comments.has(c.id)
        ? { ...c, frame: id, frameState: kept.comments.get(c.id) ?? null }
        : c,
    ),
    entries: book.entries.map((e) => (e.frame === null && kept.entries.includes(e.id) ? { ...e, frame: id } : e)),
  };
}

/** What the factory does with a design action, near enough to try the tab in a browser. */
export function applyDesign(book: DesignBook, action: FactoryAction): { book: DesignBook; made: string | null } {
  const now = Date.now();
  const next = (over: Partial<DesignBook>, id: string | null = null) => {
    const changed = { ...book, ...over };
    return { book: { ...changed, pages: changed.pages.map((p) => ({ ...p, standing: standingNow(p) })) }, made: id };
  };
  const onPage = (id: string, change: (p: DesignPage) => DesignPage) =>
    next({ pages: book.pages.map((p) => (p.id === id ? change(p) : p)) }, id);
  const onFrame = (id: string, change: (f: DesignFrame) => DesignFrame) =>
    next({ frames: book.frames.map((f) => (f.id === id ? change(f) : f)) }, id);
  const onComment = (id: string, change: (c: DesignComment) => DesignComment) =>
    next({ comments: book.comments.map((c) => (c.id === id ? change(c) : c)) }, id);
  const added = (
    on: string,
    frameId: string | null,
    place: [number, number],
    text: string,
    frameState: string | null = null,
  ): DesignComment => {
    const number = Math.max(0, ...book.comments.filter((c) => c.page === on).map((c) => c.number)) + 1;
    return {
      ...comment(`new-${++made}`, on, frameId, number, place, "open", []),
      frameState,
      messages: [{ by: "You", atMs: now, text }],
    };
  };
  switch (action.type) {
    case "designPageAdd": {
      const id = idFrom(action.title);
      const place = book.pages.filter((p) => p.group === action.group).length;
      return next({ pages: [...book.pages, page(id, action.title, { group: action.group, place })] }, id);
    }
    case "designPageChange": {
      const { copySettled, ...over } = action.change;
      return onPage(action.page, (p) => ({ ...p, ...said(over), ...(copySettled && { copyOf: null }) }));
    }
    case "designPageRemove":
      return next({
        pages: book.pages.filter((p) => p.id !== action.page),
        frames: book.frames.filter((f) => f.page !== action.page),
        comments: book.comments.filter((c) => c.page !== action.page),
      });
    case "designPagesOrder": {
      const named = new Map(book.pages.map((p) => [p.id, p]));
      const moved = action.pages.flatMap((id, place) => {
        const p = named.get(id);
        return p ? [{ ...p, group: action.group, place }] : [];
      });
      return next({ pages: [...book.pages.filter((p) => !action.pages.includes(p.id)), ...moved] });
    }
    case "designGroups":
      // What is sent without its sentence or its parts keeps them.
      return next({
        groups: action.groups.map((g) => {
          const old = book.groups.find((b) => b.id === g.id);
          return old ? { ...g, story: g.story ?? old.story, parts: g.parts ?? old.parts } : g;
        }),
      });
    case "designFramesMove": {
      const to = new Map(action.moves.map((m) => [m.frame, m]));
      return next({
        frames: book.frames.map((f) => {
          const place = to.get(f.id);
          return place ? { ...f, x: place.x, y: place.y } : f;
        }),
      });
    }
    case "designFrameChange": {
      const { states, ...over } = action.change;
      void states;
      return onFrame(action.frame, (f) => ({ ...f, ...said(over) }));
    }
    case "designFrameRemove": {
      if (action.state !== null)
        return onFrame(action.frame, (f) => ({ ...f, states: f.states.filter((s) => s.id !== action.state) }));
      const gone = book.frames.find((f) => f.id === action.frame);
      return next(gone ? withoutFrame(book, gone) : {});
    }
    case "designPutBack":
      return next(withFrameBack(book, action.page, action.frame), action.frame);
    case "designMakeTask":
      return onPage(action.page, (p) => ({
        ...p,
        task: { number: SAMPLE_TASK, title: p.title },
        standing: "task",
      }));
    case "designEntryFrom": {
      const id = idFrom(action.name);
      const from = book.frames.find((f) => f.id === action.frame);
      const [first] = from?.states ?? [];
      return next(
        {
          entries: [
            ...book.entries,
            entry(id, action.kind, action.name, {
              state: "proposed",
              frame: action.frame,
              versions: first?.digest ? [version(first.digest, now, "You")] : [],
            }),
          ],
        },
        id,
      );
    }
    case "designHold":
      return onFrame(action.frame, (f) => ({ ...f, holder: action.hold ? "You" : null }));
    case "designComment": {
      const written = added(action.page, action.frame, [action.x, action.y], action.text, action.frameState);
      return next({ comments: [...book.comments, written] }, written.id);
    }
    case "designReply":
      return onComment(action.comment, (c) => ({
        ...c,
        state: c.state === "changed" || c.state === "resolved" ? "open" : c.state,
        messages: [...c.messages, { by: "You", atMs: now, text: action.text }],
      }));
    case "designResolve":
      return onComment(action.comment, (c) => ({ ...c, state: "resolved" }));
    case "designAccept":
      return onPage(action.page, (p) => ({
        ...p,
        built: {
          ...(p.built ?? { picture: null, checked: null, differences: [], frames: [], by: "You", atMs: now }),
          candidate: action.candidate,
          accepted: true,
        },
      }));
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
                    ? {
                        ...p.choice,
                        state: "chosen",
                        chosen: action.option,
                        by: "You",
                        note: words ?? null,
                        mix: null,
                        atMs: now,
                      }
                    : { ...p.choice, state: "open", chosen: null, by: null, mix: action.text, atMs: now },
              },
        ),
      });
    }
    case "designBuiltBySet":
      return next({ builtBy: action.by, capture: action.by === "command" ? action.capture : null });
    case "designSampleAdd":
      return next({ samples: [...book.samples, "made-up"] });
    case "designEntrySave":
      return next({ entries: book.entries.map((e) => (e.id === action.entry.id ? action.entry : e)) }, action.entry.id);
    default:
      return { book, made: null };
  }
}

/** The task the sample opens for a design that is made one. */
export const SAMPLE_TASK = 47;

const stateAt = (book: DesignBook, spot: string) => {
  const [on, name, id] = spot.split("/");
  const at = book.frames.find((f) => f.id === `${on}/${name}`);
  return at && (at.states.find((s) => s.id === id) ?? at.states[0]);
};

/** A drawing of the sample; what it does not have is told as the factory tells it. */
export function drawingOf(book: DesignBook | undefined, of: DesignDrawingOf): DesignDrawing {
  const digest = "digest" in of ? of.digest : digestAt(book, of);
  const document = digest === null ? null : (designTexts[digest] ?? null);
  return { document, problem: document === null ? "This drawing is not kept here." : null };
}

function digestAt(book: DesignBook | undefined, of: { type: "state" | "from"; spot: string }): string | null {
  const on = book && stateAt(book, of.spot);
  if (of.type === "state") return on?.digest ?? null;
  return (book && on?.from && stateAt(book, on.from)?.digest) ?? null;
}

/** Copies and restores, near enough to try them in a browser. */
export function applyDraw(book: DesignBook, request: DesignDrawRequest): { book: DesignBook; made: string | null } {
  if (request.type === "restore" || request.type === "state") {
    const [on, name, id] = request.spot.split("/");
    const change = (f: DesignFrame): DesignFrame => {
      const from = f.states.find((s) => s.id === id) ?? f.states[0];
      if (!from) return f;
      return request.type === "restore"
        ? { ...f, states: f.states.map((s) => (s === from ? { ...s, digest: request.digest } : s)) }
        : { ...f, states: [...f.states, { ...from, id: idFrom(request.title), title: request.title }] };
    };
    const target = `${on}/${name}`;
    return { book: { ...book, frames: book.frames.map((f) => (f.id === target ? change(f) : f)) }, made: target };
  }
  const [on, name, id] = request.from.split("/");
  const source = book.frames.find((f) => f.id === `${on}/${name}`);
  if (!source) throw new Error(`The sample has no ${request.from}.`);
  const copies = source.states
    .filter((s) => request.allStates || s.id === (id ?? source.states[0]?.id))
    .map((s): DesignFrameState => ({ ...s, from: `${source.id}/${s.id}`, movedOn: false }));
  // Copied again: another state of the frame that is there.
  const there = book.frames.find((f) => f.page === request.page && (f.becomes ?? f.id) === source.id);
  if (there && !request.allStates) {
    const more = copies.map((s) => ({ ...s, id: idFrom(s.title), title: request.title ?? s.title }));
    return {
      book: { ...book, frames: book.frames.map((f) => (f === there ? { ...f, states: [...f.states, ...more] } : f)) },
      made: there.id,
    };
  }
  const title = request.title ?? source.title;
  const added = request.page === null ? page(idFrom(title), title) : null;
  const target = request.page ?? added!.id;
  const right = Math.max(-8, ...book.frames.filter((f) => f.page === target).map((f) => f.x + f.width));
  const copy: DesignFrame = {
    ...source,
    id: `${target}/${name}`,
    page: target,
    x: right + 40,
    y: 54,
    row: null,
    entry: null,
    becomes: source.id,
    states: copies,
  };
  return {
    book: { ...book, pages: added ? [...book.pages, added] : book.pages, frames: [...book.frames, copy] },
    made: copy.id,
  };
}
