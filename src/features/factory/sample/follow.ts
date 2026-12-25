/**
 * The members' steps in the sample: CRT-733 from its first look to the review, and what the others are at. The
 * times go by the clock of the scene, whose present step always began a minute ago.
 */
import type { RequestId, Role } from "@/platform/ipc";
import type { FollowClient } from "../follow/client";
import type {
  FollowEvent,
  FollowTarget,
  StepBody,
  StepFile,
  StepPicture,
  StepRow,
  StepRowState,
  WorkStep,
} from "../follow/types";
import { now } from "../shared/format";
import { at } from "./people";

type Light = Omit<
  WorkStep,
  "id" | "task" | "startedMs" | "endedMs" | "end" | "member" | "role"
>;
interface Told
  extends Partial<Omit<Light, "kind" | "verb">>, Pick<Light, "kind" | "verb"> {
  by: string;
  time: string;
  /** How long it took, in seconds. */
  took?: number;
  failed?: boolean;
  shows?: Partial<StepBody>;
  /** What is different while it is the present step. */
  running?: Partial<Light> & { shows?: Partial<StepBody> };
  /** Over as soon as it is told, also as the last one. */
  over?: boolean;
  screen?: "order" | "menu";
}

/** A number of a task, or the Lead's own list. */
export type StoryOf = number | "lead";

const EMPTY: StepBody = {
  diff: null,
  files: [],
  output: null,
  earlierLines: 0,
  rows: [],
  notes: [],
  commits: [],
  left: [],
  hiddenLines: [],
};

const file = (path: string, over: Partial<StepFile> = {}): StepFile => ({
  path,
  lines: null,
  added: null,
  removed: null,
  ...over,
});
const row = (
  state: StepRowState,
  name: string,
  ms: number | null = null,
  message: string | null = null,
): StepRow => ({
  state,
  name,
  message,
  ms,
});

/** One hunk that begins at line `from`; each line has its mark in front. */
function patch(path: string, from: number, lines: readonly string[]): string {
  const count = (gone: string) =>
    lines.filter((l) => !l.startsWith(gone)).length;
  return [
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -${from},${count("+")} +${from},${count("-")} @@`,
    ...lines,
    "",
  ].join("\n");
}

/** An edit: what it changed is counted from its lines. */
function edit(
  path: string,
  from: number,
  lines: readonly string[],
): Omit<Told, "by" | "time"> {
  const added = lines.filter((l) => l.startsWith("+")).length;
  const removed = lines.filter((l) => l.startsWith("-")).length;
  const first = lines.findIndex((l) => l.startsWith("+") || l.startsWith("-"));
  return {
    kind: "edit",
    verb: "edit",
    object: path.split("/").at(-1)!,
    path,
    added,
    removed,
    lines: {
      from: from - 1 + first,
      to: from - 1 + first + Math.max(added, 1) - 1,
    },
    shows: { diff: patch(path, from, lines) },
  };
}

const SERVICE = "src/Orders/OrderService.cs";
const SHOULD = "tests/Orders/OrderServiceShould.cs";

const PLACE = [
  "     /// <summary>Places an order, or says why it cannot be placed.</summary>",
  "     public Result<Order> Place(NewOrder order)",
  "     {",
  "         var shop = shops.Get(order.ShopId);",
  "+        var now = clock.Now;",
  "+        if (now > shop.ClosesAt)",
  '+            return Refuse("Shop is closed");',
  "         if (shop.IsAway)",
  '             return Refuse("Shop is away");',
  " ",
  "-        return Accept(order, clock.Now);",
  "+        return Accept(order, now);",
  "     }",
];

const CRITERIA = [
  "An order at closing time exactly is refused",
  "An order after closing is refused",
  "Open shops still accept orders",
] as const;

/** #52, CRT-733. */
const LATE: readonly Told[] = [
  {
    by: "Builder-5",
    time: "14:21",
    kind: "read",
    verb: "read",
    count: 4,
    say: "The hours are only checked when the page loads. I look for the place where the order is made.",
    next: "try it at 22:30",
    shows: {
      files: [
        file(SERVICE),
        file("src/Shops/Shop.cs"),
        file("src/Orders/OrdersController.cs", { lines: { from: 19, to: 47 } }),
        file("flows/place-an-order.http"),
      ],
    },
  },
  {
    by: "Builder-5",
    time: "14:23",
    took: 3,
    kind: "run",
    verb: "run",
    object: "shop order --at 22:30",
    say: "The order goes through after closing. That is the bug.",
    next: "write a test that fails",
    exit: 0,
    hidden: true,
    running: { exit: null },
    shows: {
      output: [
        "info  Orders API on localhost:5002",
        "info  PAYMENTS_KEY=••••••••",
        "POST /orders   X-Test-Clock: 22:30",
        "201 Created",
        '{ "id": 4182, "state": "placed" }',
      ].join("\n"),
      earlierLines: 212,
      hiddenLines: [1],
    },
  },
  {
    by: "Builder-5",
    time: "14:25",
    say: "Two tests first: half an hour after closing, and at closing time.",
    next: "run them",
    ...edit(SHOULD, 88, [
      "     }",
      " ",
      "+    [Fact]",
      "+    public void Refuses_an_order_after_closing()",
      "+    {",
      "+        clock.Now = new TimeOnly(22, 30);",
      "+        var result = service.Place(AnOrder());",
      '+        Assert.Equal("Shop is closed", result.Reason);',
      "+    }",
      "+",
      "+    [Fact]",
      "+    public void Refuses_an_order_at_closing_time()",
      "+    {",
      "+        clock.Now = new TimeOnly(22, 0);",
      "+        var result = service.Place(AnOrder());",
      '+        Assert.Equal("Shop is closed", result.Reason);',
      "+    }",
      " }",
    ]),
  },
  {
    by: "Builder-5",
    time: "14:27",
    took: 8,
    kind: "tests",
    verb: "test",
    object: "dotnet test",
    tests: { passed: 61, failed: 2, total: 63 },
    failed: true,
    exit: 1,
    say: "Both new tests fail, as they should.",
    next: "refuse the order in OrderService.cs",
    shows: {
      rows: [
        row(
          "failed",
          "Refuses_an_order_after_closing",
          14,
          'Expected "Shop is closed", got nothing',
        ),
        row(
          "failed",
          "Refuses_an_order_at_closing_time",
          2,
          'Expected "Shop is closed", got nothing',
        ),
        row("passed", "61 other tests", 7_600),
      ],
    },
  },
  {
    by: "Builder-5",
    time: "14:29",
    took: 40,
    joined: 3,
    say: "The hours belong where the order is placed, so no page can get around them.",
    next: "build it, then run the tests",
    ...edit(SERVICE, 53, PLACE),
  },
  {
    by: "Builder-5",
    time: "14:30",
    took: 9,
    kind: "build",
    verb: "build",
    object: "Orders API",
    say: "It has to build before the tests can say anything.",
    next: "run the tests",
    exit: 0,
    running: {
      exit: null,
      shows: {
        output:
          "Shop.Domain       up to date\nShop.Orders       1.8 s\nOrders API        compiling 41 files",
      },
    },
    shows: {
      output:
        "Shop.Domain       up to date\nShop.Orders       1.8 s\nOrders API        6.9 s",
    },
  },
  {
    by: "Builder-5",
    time: "14:31",
    took: 8,
    kind: "tests",
    verb: "test",
    object: "dotnet test",
    tests: { passed: 63, failed: 0, total: 63 },
    exit: 0,
    say: "The refusal is in. I run everything once before I hand it over.",
    next: "hand over to the Committer",
    running: {
      exit: null,
      tests: { passed: 41, failed: 0, total: 63 },
      shows: {
        rows: [
          row("passed", "Refuses_an_order_after_closing", 11),
          row("passed", "Refuses_an_order_at_closing_time", 2),
          row("running", "Accepts_an_order_while_open"),
          row("passed", "39 other tests", 4_900),
        ],
      },
    },
    shows: {
      rows: [
        row("passed", "Refuses_an_order_after_closing", 11),
        row("passed", "Refuses_an_order_at_closing_time", 2),
        row("passed", "Accepts_an_order_while_open", 6),
        row("passed", "60 other tests", 7_500),
      ],
    },
  },
  {
    by: "Committer",
    time: "14:32",
    kind: "commits",
    verb: "sort",
    count: 2,
    of: { done: 3, all: 6 },
    over: true,
    say: "Three files belong to the task. The other three do not, and stay where they are.",
    next: "hand over to the Tester",
    shows: {
      commits: [
        {
          subject: "Refuse orders once the shop has closed",
          files: [
            file(SERVICE, { added: 4, removed: 1 }),
            file(SHOULD, { added: 15, removed: 0 }),
          ],
        },
        {
          subject: "Try closing time in the order flow",
          files: [file("flows/place-an-order.http", { added: 8, removed: 1 })],
        },
      ],
      left: [
        {
          path: "src/Orders/OrderMapper.cs",
          reason: "onlySpaces",
          why: "Only reformatted",
        },
        { path: ".env.test", reason: "secret", why: "Holds a key" },
        {
          path: "web/dist/app.js",
          reason: "generated",
          why: "Build output, 1.4 MB",
        },
      ],
    },
  },
  {
    by: "Tester-2",
    time: "14:33",
    took: 4,
    kind: "run",
    verb: "run",
    object: "flow place-an-order",
    say: "First the flow as a guest’s phone would send it.",
    next: "order at closing time in the browser",
    exit: 0,
    running: {
      exit: null,
      shows: {
        output: [
          "1  Read the shop                 200   31 ms",
          "2  While the shop is open        201   44 ms",
          "3  After closing                 409   12 ms",
          "4  At closing time               …",
        ].join("\n"),
      },
    },
    shows: {
      output: [
        "1  Read the shop                 200   31 ms",
        "2  While the shop is open        201   44 ms",
        "3  After closing                 409   12 ms",
        "4  At closing time               201   40 ms",
        "5  Before opening                409   11 ms",
        "6  Read the order                200   18 ms",
      ].join("\n"),
    },
  },
  {
    by: "Tester-2",
    time: "14:34",
    kind: "page",
    verb: "open",
    object: "localhost:5174/checkout",
    of: { done: 1, all: 3 },
    picture: true,
    screen: "order",
    say: "The clock stands at 22:00:00. The page should say that the shop is closed.",
    next: "compare with the second criterion",
  },
  {
    by: "Tester-2",
    time: "14:35",
    took: 41,
    kind: "criteria",
    verb: "check",
    tests: { passed: 2, failed: 1, total: 3 },
    of: { done: 3, all: 3 },
    failed: true,
    over: true,
    say: "At 22:00 on the dot the order still goes through. The task goes back to the Builder.",
    next: "hand it back to the Builder",
    shows: {
      rows: [
        row("failed", CRITERIA[0], null, "Expected 409, got 201 Created"),
        row("passed", CRITERIA[1]),
        row("passed", CRITERIA[2]),
      ],
    },
  },
  {
    by: "Builder-5",
    time: "14:38",
    say: "Closing time itself counts as closed.",
    next: "run the tests",
    ...edit(SERVICE, 56, [
      "         var shop = shops.Get(order.ShopId);",
      "         var now = clock.Now;",
      "-        if (now > shop.ClosesAt)",
      "+        if (now >= shop.ClosesAt)",
      '             return Refuse("Shop is closed");',
    ]),
  },
  {
    by: "Tester-2",
    time: "14:51",
    took: 38,
    kind: "criteria",
    verb: "check",
    tests: { passed: 3, failed: 0, total: 3 },
    of: { done: 3, all: 3 },
    over: true,
    say: "All three hold now, in the flow and in the browser.",
    next: "hand over to the Reviewer",
    shows: { rows: CRITERIA.map((name) => row("passed", name)) },
  },
  {
    by: "Reviewer-1",
    time: "15:05",
    kind: "review",
    verb: "review",
    object: "OrderService.cs",
    path: SERVICE,
    count: 1,
    added: 4,
    removed: 1,
    of: { done: 1, all: 3 },
    say: "The check is in the right place. One note, and it does not block.",
    next: "read the tests, then open the pull request",
    shows: {
      diff: patch(
        SERVICE,
        53,
        PLACE.map((line) => line.replace("now > shop", "now >= shop")),
      ),
      notes: [
        {
          path: SERVICE,
          line: 58,
          text: "The text for a closed shop is written here and in the page. One place would keep them the same.",
        },
      ],
    },
  },
];

const STORY: ReadonlyMap<StoryOf, readonly Told[]> = new Map<
  StoryOf,
  readonly Told[]
>([
  [52, LATE],
  [
    49,
    [
      {
        by: "Builder-1",
        time: "14:52",
        say: "The queue keeps the order guests joined in.",
        next: "build it",
        ...edit("src/Tables/WaitingList.cs", 28, [
          "     public Guest? Next()",
          "     {",
          "+        var first = queue.OrderBy(g => g.JoinedAt).FirstOrDefault();",
          "+        return first;",
          "     }",
        ]),
      },
      {
        by: "Builder-1",
        time: "15:04",
        took: 6,
        kind: "build",
        verb: "build",
        object: "Orders API",
        count: 2,
        failed: true,
        exit: 1,
        say: "Two names changed on main. I follow them.",
        next: "fix both, then build again",
        shows: {
          rows: [
            row(
              "failed",
              "WaitingList.cs:31",
              null,
              "‘Queue’ has no member ‘First’",
            ),
            row(
              "failed",
              "WaitingListController.cs:18",
              null,
              "Cannot convert ‘Guest’ to ‘GuestId’",
            ),
          ],
        },
      },
      {
        by: "Builder-1",
        time: "15:05",
        say: "The queue has Peek now, not First.",
        next: "build again",
        ...edit("src/Tables/WaitingList.cs", 30, [
          "     {",
          "-        return queue.First;",
          "+        return queue.Peek();",
          "     }",
        ]),
      },
    ],
  ],
  [
    48,
    [
      {
        by: "Builder-4",
        time: "14:58",
        say: "The menu wraps instead of cutting off.",
        next: "run the tests",
        ...edit("web/Menu/menu.css", 12, [
          " .menu {",
          "-  white-space: nowrap;",
          "+  flex-wrap: wrap;",
          " }",
        ]),
      },
      {
        by: "Builder-4",
        time: "15:05",
        took: 9,
        kind: "tests",
        verb: "test",
        object: "dotnet test",
        tests: { passed: 61, failed: 0, total: 61 },
        exit: 0,
        say: "Both review comments are in.",
        next: "hand over to the Committer",
        running: { exit: null, tests: { passed: 14, failed: 0, total: 61 } },
        shows: {
          rows: [
            row("passed", "The_menu_wraps_at_320_px", 210),
            row("running", "Buttons_are_44_px_tall"),
            row("passed", "13 other tests", 2_400),
          ],
        },
      },
    ],
  ],
  [
    45,
    [
      {
        by: "Tester-1",
        time: "15:01",
        kind: "page",
        verb: "open",
        object: "localhost:5176/menu",
        of: { done: 3, all: 5 },
        picture: true,
        screen: "menu",
        say: "The first photos are there after 1.7 s. I scroll to the end.",
        next: "switch images off",
      },
    ],
  ],
  [
    44,
    [
      {
        by: "Builder-3",
        time: "15:05",
        kind: "build",
        verb: "build",
        object: "Shop Web",
        say: "The Pay button keeps its place at 200%.",
        next: "hand over to the Committer",
        shows: {
          output: "styles            0.4 s\npages             112 of 196",
        },
      },
    ],
  ],
  [
    50,
    [
      {
        by: "Builder-2",
        time: "14:59",
        kind: "read",
        verb: "read",
        count: 3,
        say: "The deposit is taken when the guest arrives.",
        next: "change when it is held",
        shows: {
          files: [
            file("src/Payments/PaymentRules.cs"),
            file("src/Tables/Booking.cs"),
            file("docs/decisions/0004-payments.md"),
          ],
        },
      },
      {
        by: "Builder-2",
        time: "15:04",
        say: "I have the change ready, and wait before I touch a payment rule.",
        next: "your answer",
        ...edit("src/Payments/PaymentRules.cs", 21, [
          "     public Deposit HoldFor(Booking booking)",
          "     {",
          "-        return Deposit.When(booking.Arrives);",
          "+        return Deposit.When(booking.Placed);",
          "     }",
        ]),
        kind: "talk",
        verb: "ask",
        object: null,
      },
    ],
  ],
  [
    43,
    [
      {
        by: "Reviewer-1",
        time: "14:57",
        say: "All four hold, and I have no notes left.",
        next: "open the pull request",
        ...edit("src/Tables/TablePlan.cs", 74, [
          "     public bool Overlaps(Table other)",
          "+        => Area.Intersects(other.Area) && other.Id != Id;",
        ]),
        kind: "talk",
        verb: "ask",
        object: null,
        of: { done: 9, all: 9 },
      },
    ],
  ],
  [
    "lead",
    [
      {
        by: "Lead",
        time: "15:05",
        kind: "plan",
        verb: "plan",
        object: "CRT-820",
        say: "CRT-820 needs four criteria before anybody can build it.",
        next: "give #53 to the next free Builder",
        shows: {
          rows: [
            row("passed", "Read CRT-820 and its 2 comments"),
            row("passed", "Found 3 files it touches"),
            row("running", "Write what must hold, 3 of 4"),
            row("waiting", "Put it after #53"),
          ],
        },
      },
    ],
  ],
]);

const ROLES: Record<string, Role> = {
  Lead: "lead",
  Builder: "builder",
  Committer: "committer",
  Tester: "tester",
  Reviewer: "reviewer",
};

/** The sample is told as if it were 15:06; the scene may stand at another moment. */
const TOLD_AT = "15:06";
const MINUTE = 60_000;

/** How far CRT-733's story is told on the boards that don't say. */
const LATE_TOLD = 5;
/** How far it was told when the scene began. */
let lateFrom = LATE_TOLD;

function stepsOf(
  of: StoryOf,
  length: number,
): { step: WorkStep; body: StepBody }[] {
  const story = (STORY.get(of) ?? []).slice(0, length);
  // CRT-733's present step is a minute old when the scene begins, however far its story is told.
  const begun = LATE[Math.max(lateFrom, 1) - 1] ?? LATE.at(-1)!;
  const moved =
    of === 52 ? now() - MINUTE - at(begun.time) : now() - at(TOLD_AT);
  return story.map((told, i) => {
    const {
      by,
      time,
      took = 20,
      failed = false,
      shows,
      running,
      over,
      screen: _,
      ...light
    } = told;
    const isNow = i === story.length - 1 && !over;
    const present: NonNullable<Told["running"]> =
      (isNow ? running : undefined) ?? {};
    const { shows: showsNow, ...lightNow } = present;
    // One that was told since then would lie ahead.
    const startedMs = Math.min(at(time) + moved, now());
    const body = { ...EMPTY, ...(showsNow ?? shows) };
    return {
      body,
      step: {
        repository: null,
        place: null,
        object: null,
        count: null,
        say: null,
        next: null,
        path: null,
        lines: null,
        added: null,
        removed: null,
        exit: null,
        tests: null,
        of: null,
        joined: 1,
        body: shows ? "kept" : "none",
        picture: false,
        hidden: false,
        texts: "shown",
        ...light,
        ...lightNow,
        id: i + 1,
        task: of === "lead" ? null : of,
        member: by,
        role: ROLES[by.replace(/-\d+$/, "")] ?? "builder",
        startedMs,
        endedMs: isNow ? null : startedMs + took * 1_000,
        end: isNow ? null : failed ? "failed" : "done",
      },
    };
  });
}

// ---------------------------------------------------------------------------
// The host

interface Follower {
  target: FollowTarget;
  tell: (event: FollowEvent) => void;
  end: () => void;
}

/** How far each story is told. */
const lengths = new Map<StoryOf, number>();
const followers = new Map<RequestId, Follower>();

const lengthOf = (of: StoryOf) =>
  lengths.get(of) ?? (of === 52 ? LATE_TOLD : Infinity);
const listOf = (of: StoryOf) => stepsOf(of, lengthOf(of));
const storyOf = (task: number | null): StoryOf => task ?? "lead";

/** The newest step of each story, as `Everyone` gets them. */
export const newestSteps = (): WorkStep[] =>
  [...STORY.keys()].flatMap((of) => listOf(of).at(-1)?.step ?? []);

/** Sets how many steps are told, by task; `0` for none. The others are told to their end. */
export function tellSteps(told: Partial<Record<StoryOf, number>>): void {
  lengths.clear();
  for (const [of, length] of Object.entries(told))
    lengths.set(of === "lead" ? of : Number(of), length ?? 0);
  lateFrom = told[52] ?? LATE_TOLD;
}

/** The member does its next step: whoever follows sees it. `false` at the end of the story. */
export function tellNext(of: StoryOf = 52): boolean {
  const before = listOf(of).length;
  if (before >= (STORY.get(of)?.length ?? 0)) return false;
  lengths.set(of, before + 1);
  const steps = listOf(of);
  for (const { target, tell } of followers.values()) {
    if (target.type === "everyone") tell({ type: "now", steps: newestSteps() });
    else if (of === (target.type === "task" ? target.task : "lead"))
      for (const { step } of steps.slice(-2)) tell({ type: "step", step });
  }
  return true;
}

const PAGE = 200;

function first(target: FollowTarget): FollowEvent {
  if (target.type === "everyone") return { type: "now", steps: newestSteps() };
  const all = listOf(target.type === "task" ? target.task : "lead");
  return {
    type: "steps",
    page: {
      steps: all.slice(-PAGE).map((s) => s.step),
      total: all.length,
      more: all.length > PAGE,
    },
    body: all.at(-1)?.body ?? null,
  };
}

const text = (x: number, y: number, size: number, fill: string, said: string) =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}">${said}</text>`;

/** What the Tester's browser showed, drawn. */
const SCREENS: Record<NonNullable<Told["screen"]>, string> = {
  order: [
    text(16, 76, 15, "#1b1d20", "Your order is placed"),
    text(16, 100, 13, "#5a5e66", "Order 4183, ready at 22:25"),
    text(16, 136, 13, "#1b1d20", "Tagliatelle al rag&#249;"),
    text(430, 136, 13, "#1b1d20", "&#8364; 14.50"),
    text(16, 162, 13, "#1b1d20", "Insalata mista"),
    text(430, 162, 13, "#1b1d20", "&#8364; 6.00"),
    text(16, 196, 13, "#1b1d20", "Paid"),
    text(430, 196, 13, "#1b1d20", "&#8364; 20.50"),
  ].join(""),
  menu: [
    "Bruschetta",
    "Tagliatelle al rag&#249;",
    "Insalata mista",
    "Tiramis&#249;",
  ]
    .map((dish, i) => {
      const x = 16 + (i % 2) * 250;
      const y = 56 + Math.floor(i / 2) * 82;
      const fill = ["#c9683f", "#b98a4a", "#7d9a55", "#8a6a52"][i]!;
      return `<rect x="${x}" y="${y}" width="238" height="56" rx="6" fill="${fill}"/>${text(x, y + 72, 13, "#1b1d20", dish)}`;
    })
    .join(""),
};

const picture = (screen: string): StepPicture => ({
  mime: "image/svg+xml",
  base64: btoa(
    `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="224" viewBox="0 0 520 224" font-family="sans-serif">` +
      `<rect width="520" height="224" fill="#ffffff"/><rect width="520" height="40" fill="#7a2e2e"/>` +
      `${text(16, 25, 13, "#ffffff", "Trattoria Nove")}${text(410, 25, 12, "#ffffff", "Closes at 22:00")}${screen}</svg>`,
  ),
});

export const sampleFollow: FollowClient = {
  follow: (target, request, tell) =>
    new Promise((end) => {
      followers.set(request, { target, tell, end });
      tell(first(target));
    }),
  cancel: (request) => {
    followers.get(request)?.end();
    followers.delete(request);
  },
  steps: async (task, before, limit) => {
    const all = listOf(storyOf(task)).map((s) => s.step);
    const earlier = before === null ? all : all.filter((s) => s.id < before);
    const steps = earlier.slice(-limit);
    return { steps, total: all.length, more: earlier.length > steps.length };
  },
  step: async (task, step) => {
    const found = listOf(storyOf(task))[step - 1];
    if (!found) throw new Error(`The sample has no step ${step}`);
    return found.body;
  },
  picture: async (task, step) => {
    const screen = STORY.get(storyOf(task))?.[step - 1]?.screen;
    return screen ? picture(SCREENS[screen]) : null;
  },
};
