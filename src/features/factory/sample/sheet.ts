/**
 * How the Committer sorted the first try of #52: the commits, what it left out, and the two files it asks about.
 * The key in these files is made up, and it stands here as the host shows it: masked.
 */
import type { CommitSheet, Decision, LeftFile, SecretFound, SheetFile } from "@/platform/ipc";
import { setInvokeRoute } from "@/platform/tauriCore";
import {
  FIRST,
  ORDER_FLOW,
  ORDER_SERVICE,
  ORDER_TESTS,
  orderFileAt,
  orderPatches,
  orderWorktree,
  patchOf,
} from "./changes";
import { at } from "./people";
import { decision } from "./table";
import { LATE_TREE, putFiles } from "./task-files";

const DOTS = "•".repeat(8);
/** The made-up key of the test shop, as every page shows it. */
export const MASKED_KEY = ["EXAMPLE", DOTS].join("-");

/** `line` as the host counts: from 0. */
export const keyAt = (line: number): SecretFound => ({
  line,
  masked: `${"EXAM"}${DOTS}`,
  kind: "token",
  print: `sample-print-${line}`,
});

const MAPPER = "src/Orders/OrderMapper.cs";
const SHOP = "src/Shops/Shop.cs";
const ENV = ".env.test";
const PICTURE = "test-results/refused-order.png";
const BUNDLE = "web/dist/app.js";
const SETTINGS = "src/Orders/appsettings.Development.json";
const API_TEST = "tests/Orders/OrderApiShould.cs";

// Every line as a patch marks it: " " in both, "-" before only, "+" after only.
const mapper = ` using Acme.Kitchen;
 using Acme.Shops;

 namespace Acme.Orders;

 /// <summary>Turns the orders the service keeps into what its answers hold.</summary>
 public static class OrderMapper
 {
     /// <summary>What a guest sees of an order.</summary>
     public static GuestOrder ToGuest(Order order)
     {
         return new GuestOrder(order.Id, order.State, order.ReadyAt);
     }

     /// <summary>What the shop sees of an order, in the list of the day.</summary>
     /// <remarks>
     /// The total is the one the guest paid.</remarks>
     public static OrderView ToView(Order order)
     {
-        return new OrderView(order.Id, order.Total, order.State);
-    }
+        return new OrderView( order.Id, order.Total, order.State);
+    }  

-    public  static Money Total(Order order)
+    public static Money Total(Order order)
     {
         return new Money(order.Lines.Sum(line => line.Price * line.Count));
     }

     /// <summary>What the kitchen sees of an order: the dishes, without the prices.</summary>
     public static KitchenTicket ToKitchen(Order order)
     {
         return new KitchenTicket
         {
             Number = order.Id,
             AcceptedAt = order.AcceptedAt,
             Dishes = order.Lines.Select(line => line.Dish).ToList(),
         };
     }

     /// <summary>The orders of a shop, oldest first.</summary>
     public static IReadOnlyList<OrderView> ToList(IEnumerable<Order> orders)
     {
         return orders
             .OrderBy(order => order.AcceptedAt)
             .Select(ToView)
             .ToList();
     }

     /// <summary>The word a guest reads for a state.</summary>
     public static string Word(OrderState state) => state switch
     {
         OrderState.Accepted => "In the kitchen",
         OrderState.Ready => "Ready",
         OrderState.Cancelled => "Cancelled",
         _ => "Unknown",
     };
 }`;

const shop = ` namespace Acme.Shops;

 /// <summary>One restaurant and when it takes orders.</summary>
 public sealed class Shop
 {
     public required ShopId Id { get; init; }

     public string Name { get; init; } = "";

     public string Phone { get; init; } = "";

     public string Street { get; init; } = "";

     public string City { get; init; } = "";

     /// <summary>What is taken off every order, from 0 to 1.</summary>
     public decimal Discount { get; init; }

     /// <summary>The most dishes in one order.</summary>
     public int MaxLines { get; init; } = 40;

     /// <summary>When the first order of the day is taken.</summary>
     public TimeOnly OpensAt { get; init; }

     /// <summary>When the last order of the day has to be in.</summary>
     /// <remarks>
     /// Bar Lumen closes after midnight.</remarks>
     public TimeOnly ClosesAt { get; init; }
+    // Holidays close later, ask Noor Bakr which shops.
+    public TimeOnly? HolidayClosesAt { get; init; }

     public bool IsAway { get; init; }

     /// <summary>How long the kitchen needs for an order.</summary>
     public TimeSpan KitchenDelay { get; init; } = TimeSpan.FromMinutes(20);

     /// <summary>The tables a guest can order at.</summary>
     public IReadOnlyList<TableId> Tables { get; init; } = [];

     public override string ToString() => Name;

     public bool Takes(NewOrder order) => order.Lines.Count <= MaxLines;
 }`;

const settings = ` {
   "Shops": {
     "Reload": true
-  }
+  },
+  "Clock": {
+    "FixedAt": "22:00"
+  }
 }`;

const env = ["SHOP_CLOCK=22:00", `PAYMENTS_KEY=${MASKED_KEY}`];

const apiTest = `public class OrderApiShould
{
    [Fact]
    public async Task Refuses_an_order_after_closing()
    {
        clock.Now = new TimeOnly(22, 30);

        // The test shop takes payments, so the refusal is tried for real.
        api.PaymentsKey = "${MASKED_KEY}";
        var answer = await api.Post("/orders", AnOrder());

        Assert.Equal(409, answer.Status);
    }
}`.split("\n");

const CHANGED: Record<string, string[]> = {
  [MAPPER]: mapper.split("\n"),
  [SHOP]: shop.split("\n"),
  [SETTINGS]: settings.split("\n"),
};
const ADDED: Record<string, string[]> = { [ENV]: env, [API_TEST]: apiTest };

/** A new file as Git writes it. */
const patchOfNew = (path: string, lines: readonly string[]) =>
  [
    `diff --git a/${path} b/${path}`,
    "new file mode 100644",
    "--- /dev/null",
    `+++ b/${path}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
  ].join("\n");

/** One side of a file that `lines` tell the change of. */
export const sideOf = (side: "before" | "after", lines: readonly string[]) =>
  `${lines
    .filter((l) => !l.startsWith(side === "before" ? "+" : "-"))
    .map((l) => l.slice(1))
    .join("\n")}\n`;

export const file = (
  path: string,
  added: number,
  removed: number,
  state: SheetFile["state"] = "modified",
): SheetFile => ({
  path,
  from: null,
  state,
  added,
  removed,
});
const service = file(ORDER_SERVICE, 4, 1);
const tests = file(ORDER_TESTS, 15, 0);
const flow = file(ORDER_FLOW, 8, 1);

export const leftFile = (
  of: SheetFile,
  reason: LeftFile["reason"],
  why: string,
  over: Partial<LeftFile> = {},
): LeftFile => ({
  file: of,
  reason,
  why,
  by: null,
  secrets: [],
  decision: null,
  canDiscard: true,
  movedTo: null,
  ...over,
});

const left = {
  mapper: leftFile(file(MAPPER, 3, 3), "notPartOfTask", "Only reformatted"),
  shop: leftFile(file(SHOP, 2, 0), "yours", "Your edit, 14:20", { by: "You", canDiscard: false }),
  env: leftFile(file(ENV, 2, 0, "added"), "secret", "Holds a key", { secrets: [keyAt(1)] }),
  picture: leftFile(file(PICTURE, 0, 0, "added"), "made", "Picture of a trial"),
  bundle: leftFile(file(BUNDLE, 0, 0, "added"), "generated", "Build output, 1.4 MB"),
  settings: leftFile(file(SETTINGS, 4, 1), "eitherWay", "Could go either way"),
  apiTest: leftFile(file(API_TEST, 14, 0, "added"), "secret", "Holds a key", { secrets: [keyAt(8)] }),
};

const SECOND_COMMIT = FIRST;
const FIRST_COMMIT = "1f6a0d2";

/** Which files the Committer has before it. */
export type SheetCase = "left" | "work" | "ask" | "secret" | "clean";

/** What it asks the person about one of the files. The work goes on without that one, so nothing is blocked. */
const settingsAsked = (): Decision =>
  decision("commit-52-A", "Keep the fixed clock in the settings for everyone?", at("14:34"), {
    kind: "choice",
    task: 52,
    by: "Committer",
    why: "`appsettings.Development.json` now stops the clock at 22:00. Handy for trying the refusal, but everyone who runs the shop gets it. No check needs it.",
    options: [
      { id: "leaveOut", label: "Leave It Out", detail: null, recommended: true },
      { id: "include", label: "Include It", detail: null, recommended: false },
      { id: "move", label: "Move to Its Own Task", detail: null, recommended: false },
    ],
  });

/** A key in a file that the task needs: the hand-over waits. */
const keyAsked = (): Decision =>
  decision("commit-52-A", "Move this key out of the code?", at("14:34"), {
    kind: "choice",
    task: 52,
    by: "Committer",
    why: "`OrderApiShould.cs` holds a payments key on line 9. It is in no commit. The test can read it from `.env.local`, which Git ignores.",
    options: [
      { id: "moveKey", label: "Move It to .env.local", detail: null, recommended: true },
      { id: "notSecret", label: "Not a Secret", detail: null, recommended: false },
    ],
    blocks: [52],
  });

export const askedAbout = (of: SheetCase): Decision | null =>
  of === "ask" ? settingsAsked() : of === "secret" ? keyAsked() : null;

const LEFT: Record<SheetCase, LeftFile[]> = {
  left: [left.mapper, left.shop, left.env, left.picture, left.bundle],
  work: [],
  ask: [left.settings, left.picture, left.bundle],
  secret: [left.apiTest, left.picture],
  clean: [],
};

const STATE: Record<SheetCase, CommitSheet["state"]> = {
  left: "ready",
  work: "sorting",
  ask: "asks",
  secret: "heldBack",
  clean: "ready",
};

export const sheetOf = (of: SheetCase): CommitSheet => ({
  state: STATE[of],
  candidate: "A",
  commits:
    of === "work"
      ? []
      : [
          {
            commit: FIRST_COMMIT,
            subject: "CRT-733 Refuse orders once the shop has closed",
            body: null,
            files: [service, tests],
            pushed: false,
          },
          {
            commit: SECOND_COMMIT,
            subject: "CRT-733 Try closing time in the order flow",
            body: null,
            files: [flow],
            pushed: false,
          },
        ],
  left: LEFT[of],
  sorting: of === "work" ? [service, tests, flow, ...LEFT.left.map((l) => l.file)] : [],
  adding: [],
  decision: askedAbout(of)?.id ?? null,
  note: null,
  undo: null,
  pushed: false,
  atMs: at("14:33"),
});

const filesOf = (patch: string) => patch.split(/^(?=diff --git )/m).map((p) => p.trimEnd());
const [servicePatch, testsPatch, flowPatch] = filesOf(orderPatches["52:A"]!);
/** A file of which the host sends no lines: a picture, or one that is too large. */
const wordless = (path: string, ...rest: string[]) =>
  [`diff --git a/${path} b/${path}`, "new file mode 100644", ...rest].join("\n");

/** The patches of the sheet as the host sends them. */
export const sheetTexts: Record<string, string> = {
  [`52:sheet:${FIRST_COMMIT}`]: `${servicePatch}\n${testsPatch}`,
  [`52:sheet:${SECOND_COMMIT}`]: flowPatch!,
  "52:sheet:left": [
    servicePatch,
    testsPatch,
    flowPatch,
    patchOf(CHANGED),
    ...Object.entries(ADDED).map(([path, lines]) => patchOfNew(path, lines)),
    wordless(PICTURE, `Binary files /dev/null and b/${PICTURE} differ`),
    wordless(BUNDLE),
  ].join("\n"),
};

/** The page of a shop that has closed, as the Builder took it while trying the refusal. */
function refusedOrder(): string {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [360, 240];
  const ctx = canvas.getContext("2d")!;
  const paint = (color: string, ...box: [number, number, number, number]) => {
    ctx.fillStyle = color;
    ctx.fillRect(...box);
  };
  paint("whitesmoke", 0, 0, 360, 240);
  paint("firebrick", 0, 0, 360, 44);
  paint("lightgray", 24, 128, 312, 16);
  paint("lightgray", 24, 156, 220, 16);
  ctx.fillStyle = "black";
  ctx.font = "20px sans-serif";
  ctx.fillText("The shop is closed", 24, 92);
  return canvas.toDataURL();
}

/** Answers what the diff viewer reads of the sheet's files; everything else goes on as before. */
export function serveSheet() {
  const worktree: Record<string, string> = {
    ...orderWorktree(FIRST),
    ...Object.fromEntries(Object.entries(CHANGED).map(([path, lines]) => [path, sideOf("after", lines)])),
    ...Object.fromEntries(Object.entries(ADDED).map(([path, lines]) => [path, `${lines.join("\n")}\n`])),
  };
  putFiles(worktree, LATE_TREE);
  const sizes = new Map(Object.entries(worktree).map(([path, text]) => [`${LATE_TREE}/${path}`, text.length]));
  setInvokeRoute((command, args) => {
    const { path = "", rev = "" } = (args ?? {}) as { path?: string; rev?: string };
    switch (command) {
      case "vcs_file_at": {
        const changed = Object.keys(CHANGED).find((name) => path.endsWith(`/${name}`));
        return Promise.resolve(changed ? sideOf("before", CHANGED[changed]!) : orderFileAt(path, rev));
      }
      case "fs_read_image":
        return path.endsWith(PICTURE) ? Promise.resolve(refusedOrder()) : null;
      case "fs_probe": {
        if (path.endsWith(PICTURE)) return Promise.resolve({ size: 48_000, binary: true, tooLarge: false });
        if (path.endsWith(BUNDLE)) return Promise.resolve({ size: 1_400_000, binary: false, tooLarge: false });
        const size = sizes.get(path);
        return size === undefined ? null : Promise.resolve({ size, binary: false, tooLarge: false });
      }
      default:
        return null;
    }
  });
}

/** The files that the scenes open at once. */
export const SHEET_FILES = { mapper: MAPPER, env: ENV };
