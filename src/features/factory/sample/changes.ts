/** The change of #52, "Refuse orders after closing": its files, its patch and what was said about it. */
import type { FileCoverage, Role, TaskComment, TaskCommentReply, TaskDetail, TaskFlow } from "@/platform/ipc";
import { BASE, fromNoor, lateOrders, SERVICE } from "./activity";
import { comment } from "./comments";
import { at } from "./people";
import { LATE_TREE, ROOT } from "./task-files";

export const ORDER_SERVICE = SERVICE;
export const ORDER_TESTS = "tests/Orders/OrderServiceShould.cs";
export const ORDER_FLOW = "flows/place-an-order.http";

/** The first try, the second one, which is in review, and the third, which says when the shop opens again. */
export const FIRST = "2b90f3c";
const HANDED = "7c1e04d";
export const THIRD = "c40d9aa";

// Every line of a file as a patch marks it: " " in both, "-" before only, "+" after only.
const orderService = ` using Acme.Results;
 using Acme.Shops;
 using Acme.Time;

 namespace Acme.Orders;

 /// <summary>Takes the orders of the guests of one shop.</summary>
 public sealed class OrderService
 {
     private readonly IShops shops;
     private readonly IOrders orders;
     private readonly IClock clock;

     public OrderService(IShops shops, IOrders orders, IClock clock)
     {
         this.shops = shops;
         this.orders = orders;
         this.clock = clock;
     }

     /// <summary>The orders the kitchen still has to make, oldest first.</summary>
     public IReadOnlyList<Order> Waiting(ShopId shop)
     {
         return orders.Of(shop)
             .Where(order => order.State == OrderState.Accepted)
             .OrderBy(order => order.AcceptedAt)
             .ToList();
     }

     /// <summary>Takes an order back while the kitchen has not begun.</summary>
     public Result<Order> Cancel(OrderId id)
     {
         var order = orders.Get(id);
         if (order.State != OrderState.Accepted)
             return Refuse("The kitchen has begun");
         order.State = OrderState.Cancelled;
         orders.Save(order);
         return Result<Order>.Of(order);
     }

     /// <summary>Marks an order as ready to be fetched.</summary>
     public Result<Order> Ready(OrderId id)
     {
         var order = orders.Get(id);
         if (order.State != OrderState.Accepted)
             return Refuse("The order is not being made");
         order.State = OrderState.Ready;
         order.ReadyAt = clock.Now;
         orders.Save(order);
         return Result<Order>.Of(order);
     }

     /// <summary>Places an order, or says why it cannot be placed.</summary>
     public Result<Order> Place(NewOrder order)
     {
         var shop = shops.Get(order.ShopId);
+        var now = clock.Now;
+        if (now >= shop.ClosesAt)
+            return Refuse("Shop is closed");
         if (shop.IsAway)
             return Refuse("Shop is away");

-        return Accept(order, clock.Now);
+        return Accept(order, now);
     }

     /// <summary>What the order costs, with the shop's own discount.</summary>
     public Money Total(NewOrder order)
     {
         var shop = shops.Get(order.ShopId);
         var sum = order.Lines.Sum(line => line.Price * line.Count);
         return new Money(sum - sum * shop.Discount);
     }

     private Result<Order> Accept(NewOrder order, TimeOnly at)
     {
         var accepted = new Order(orders.NextId(), order, OrderState.Accepted, at);
         orders.Save(accepted);
         return Result<Order>.Of(accepted);
     }

     private static Result<Order> Refuse(string reason)
         => Result<Order>.Refused(reason);
 }`;

const orderTests = ` using Acme.Shops;
 using Xunit;

 namespace Acme.Orders.Tests;

 public class OrderServiceShould
 {
     private readonly FakeClock clock = new(new TimeOnly(12, 0));
     private readonly FakeShops shops = new();
     private readonly FakeOrders orders = new();
     private readonly OrderService service;

     public OrderServiceShould()
     {
         shops.Add(AShop());
         service = new OrderService(shops, orders, clock);
     }

     private static Shop AShop() => new()
     {
         Id = new ShopId(1),
         OpensAt = new TimeOnly(11, 0),
         ClosesAt = new TimeOnly(22, 0),
     };

     private static NewOrder AnOrder() => new()
     {
         ShopId = new ShopId(1),
         Lines = [new Line("Soup", 7.50m, 2)],
     };

     [Fact]
     public void Accepts_an_order_when_open()
     {
         var result = service.Place(AnOrder());
         Assert.Equal(OrderState.Accepted, result.Value.State);
     }

     [Fact]
     public void Refuses_an_order_when_away()
     {
         shops.Away(new ShopId(1));
         var result = service.Place(AnOrder());
         Assert.Equal("Shop is away", result.Reason);
     }

     [Fact]
     public void Keep_the_time_an_order_was_accepted()
     {
         clock.Now = new TimeOnly(13, 15);
         var result = service.Place(AnOrder());
         Assert.Equal(new TimeOnly(13, 15), result.Value.AcceptedAt);
     }

     [Fact]
     public void Take_back_an_order_before_it_is_made()
     {
         var order = service.Place(AnOrder()).Value;
         service.Cancel(order.Id);
         Assert.Equal(OrderState.Cancelled, orders.Get(order.Id).State);
     }

     [Fact]
     public void Leave_an_order_that_is_ready()
     {
         var order = service.Place(AnOrder()).Value;
         service.Ready(order.Id);
         Assert.False(service.Cancel(order.Id).Ok);
     }

     [Fact]
     public void List_the_oldest_order_first()
     {
         clock.Now = new TimeOnly(12, 5);
         var first = service.Place(AnOrder()).Value;
         clock.Now = new TimeOnly(12, 6);
         service.Place(AnOrder());
         Assert.Equal(first.Id, service.Waiting(new ShopId(1))[0].Id);
     }

     [Fact]
     public void Say_why_an_order_cannot_be_taken_back()
     {
         var order = service.Place(AnOrder()).Value;
         service.Ready(order.Id);
         var result = service.Cancel(order.Id);
         Assert.Equal("The kitchen has begun", result.Reason);
     }

+    [Fact]
+    public void Refuses_an_order_after_closing()
+    {
+        clock.Now = new TimeOnly(22, 30);
+        var result = service.Place(AnOrder());
+        Assert.Equal("Shop is closed", result.Reason);
+    }
+
+    [Fact]
+    public void Refuses_an_order_at_closing_time()
+    {
+        clock.Now = new TimeOnly(22, 0);
+        var result = service.Place(AnOrder());
+        Assert.Equal("Shop is closed", result.Reason);
+    }
 }`;

const orderFlow = ` ### 1. A guest orders
 POST {{host}}/orders
 X-Test-Clock: 12:30
 Content-Type: application/json

 { "shopId": 1, "lines": [{ "dish": "Soup", "count": 2 }] }

 > expect status 201
 > expect body.state "Accepted"
 > save body.id as orderId

 ### 2. The kitchen sees it
 GET {{host}}/shops/1/orders/waiting

 > expect status 200
 > expect body[0].id {{orderId}}

 # The shop closes at 22:00.
 # What comes later is refused, and the guest is told why.
 # The clock of the test server is set by a header.

 ### 3. After closing
 POST {{host}}/orders
-X-Test-Clock: 23:10
+X-Test-Clock: 22:30

+### 4. At closing time
+POST {{host}}/orders
+X-Test-Clock: 22:00
+
+> expect status 409
+> expect body.reason "Shop is closed"
+
 ### 5. The guest sees it
 GET {{host}}/orders/{{orderId}}

 > expect status 200
 > expect body.state "Accepted"

 ### 6. The guest takes it back
 DELETE {{host}}/orders/{{orderId}}

 > expect status 200`;

/** What the team also wrote down: read as a document, with what changed far from the top. */
const orderReadme = ` # Acme Orders

 Takes the orders of a restaurant's guests, passes them to the kitchen and tells the guest when the food
 is ready to be fetched.

 ## Getting started

 You need the .NET SDK and a database. The first start creates the tables and fills them with one shop.

 \`\`\`bash
 docker compose up --detach database
 dotnet run --project src/Orders
 dotnet test
 \`\`\`

 The service listens on port 5080. Open \`/health\` to see whether it found its database.

 ## What a guest can do

 - Look at the menu of a shop and at what is sold out today.
 - Place an order, for now or for a time later the same evening.
 - Follow the order until it is ready.
 - Take the order back while the kitchen has not begun.
 - Order the same again from an earlier visit.

 ## Settings

 Every setting can also be given as an environment variable, with \`ORDERS_\` before its name.

 | Setting | Default | What it does |
 | --- | --- | --- |
 | \`Database\` | \`localhost\` | Where the orders are kept |
 | \`Port\` | \`5080\` | The port of the service |
 | \`KitchenDelay\` | \`20 min\` | How long the kitchen needs for an order |
 | \`MaxLines\` | \`40\` | The most dishes in one order |

 ## Opening hours

 A shop has one opening and one closing time for each day of the week.

-Orders are taken at any time. The kitchen finds the late ones in the morning.
+An order is refused from closing time on, and the guest is told that the shop is closed. An order at
+exactly closing time is late too.

 The clock of the server decides, not the one of the guest's phone. A shop that is away for the day refuses
 every order.

 ## The states of an order

 1. **Accepted**: the kitchen has it.
 2. **Ready**: the guest can fetch it.
 3. **Fetched**: it is paid and gone.
 4. **Cancelled**: the guest took it back in time.

 An order never goes back to an earlier state. A mistake at the counter is a new order.

 ## Running the flows

 The flows in \`flows/\` call a running service as a guest would. They bring their own shop and remove it
 again afterwards.

 \`\`\`bash
 dotnet run --project src/Orders -- --test-clock
 flows/run.sh place-an-order
 \`\`\`

 With \`--test-clock\` a request can say what time it is, in the \`X-Test-Clock\` header.

 ## What is refused

 The answer is always status 409 with a reason that can be shown to the guest.

 | Reason | When | What the guest can do |
 | --- | --- | --- |
 | \`Shop is away\` | The shop closed for the day | Choose another shop |
-| \`Too many lines\` | More dishes than \`MaxLines\` | Call the shop |
+| \`Shop is closed\` | From closing time on | Order for tomorrow |
+| \`Too many lines\` | More dishes than \`MaxLines\` | Split the order, or call the shop |
 | \`Sold out\` | A dish ran out while the guest chose | Choose another dish |

 ## Help

 Ask in the kitchen channel, or open a ticket with the number of the order.`;

export const ORDER_README = "README.md";

const marked: Record<string, string[]> = Object.fromEntries(
  Object.entries({ [ORDER_SERVICE]: orderService, [ORDER_TESTS]: orderTests, [ORDER_FLOW]: orderFlow }).map(
    ([path, text]) => [path, text.split("\n")],
  ),
);

const markedReadme: Record<string, string[]> = { [ORDER_README]: orderReadme.split("\n") };

/** A renamed page with a change, a removed one, a renamed file without a change, and a picture. */
const LATE_PAGE = "docs/late-orders.md";
const LATE_PAGE_BEFORE = "docs/orders-at-night.md";
const OLD_PAGE = "docs/phone-orders.md";
const HOURS = "src/Shops/OpeningHours.cs";
const HOURS_BEFORE = "src/Shops/Hours.cs";
const PICTURE = "docs/pictures/counter.png";

const latePage = ` # Late orders

 What happens to an order that comes in at the end of the evening.

-The kitchen sees it in the morning.
+It is refused, with the reason.`.split("\n");
const oldPage = `-# Orders by phone
-
-Write the order down and enter it at the counter.`.split("\n");
const hours = ` namespace Acme.Shops;

 public readonly record struct OpeningHours(TimeOnly OpensAt, TimeOnly ClosesAt);`.split("\n");

const markedOthers: Record<string, string[]> = {
  [LATE_PAGE]: latePage,
  [LATE_PAGE_BEFORE]: latePage,
  [OLD_PAGE]: oldPage,
  [HOURS]: hours,
  [HOURS_BEFORE]: hours,
};

const without = (mark: string, lines: readonly string[]) => lines.filter((l) => !l.startsWith(mark));

/** The first try let an order at exactly closing time through. */
const asFirst = (text: string) => text.replace("now >= shop.ClosesAt", "now > shop.ClosesAt");

const ORDER_ANSWER = "src/Orders/OrderAnswer.cs";
const orderAnswer = ` namespace Acme.Orders;

 /// <summary>What a guest is told about an order.</summary>
 public sealed record OrderAnswer
 {
     public required bool Taken { get; init; }
     public string? Reason { get; init; }
+    /// <summary>When the shop opens again, if it was closed.</summary>
+    public TimeOnly? OpensAt { get; init; }
 }`.split("\n");

const swapped = (lines: readonly string[], ...swaps: readonly (readonly [was: string, now: readonly string[]])[]) =>
  lines.flatMap((l) => swaps.find(([was]) => was === l)?.[1] ?? [l]);

const REFUSES = `             return Refuse("Shop is closed");`;
const REFUSES_LATE = `+            return Refuse("Shop is closed", shop.OpensAt);`;
const REFUSE = [
  "     private static Result<Order> Refuse(string reason)",
  "         => Result<Order>.Refused(reason);",
] as const;
const REFUSE_UNTIL = [
  "     private static Result<Order> Refuse(string reason, TimeOnly? opensAt = null)",
  "         => Result<Order>.Refused(reason, opensAt);",
] as const;
const REASON = `+        Assert.Equal("Shop is closed", result.Reason);`;
const REASON_IN_FLOW = `+> expect body.reason "Shop is closed"`;
const as = (mark: string, line: string) => `${mark}${line.slice(1)}`;

/** The third try: the refusal says when the shop opens again. */
const markedThird: Record<string, string[]> = {
  [ORDER_SERVICE]: swapped(
    marked[ORDER_SERVICE]!,
    [as("+", REFUSES), [REFUSES_LATE]],
    [REFUSE[0], [as("-", REFUSE[0]), as("+", REFUSE_UNTIL[0])]],
    [REFUSE[1], [as("-", REFUSE[1]), as("+", REFUSE_UNTIL[1])]],
  ),
  [ORDER_TESTS]: marked[ORDER_TESTS]!.flatMap((l, i, all) =>
    l === REASON && all.indexOf(l) === i ? [l, "+        Assert.Equal(new TimeOnly(11, 0), result.OpensAt);"] : [l],
  ),
  [ORDER_FLOW]: swapped(marked[ORDER_FLOW]!, [REASON_IN_FLOW, [REASON_IN_FLOW, `+> expect body.opensAt "11:00"`]]),
  [ORDER_ANSWER]: orderAnswer,
};

/** A file's text at one of the commits; `null` when it is not of this change. */
export function orderFileAt(path: string, commit: string): string | null {
  const name = path.startsWith(`${ROOT}/`) ? path.slice(ROOT.length + 1) : path;
  const known = marked[name] ?? markedReadme[name] ?? markedOthers[name];
  const lines = commit === THIRD ? (markedThird[name] ?? known) : (known ?? markedThird[name]);
  if (!lines || ![BASE, FIRST, HANDED, THIRD].includes(commit)) return null;
  // The second try has the file as it was where the work began.
  if (!known && commit !== THIRD)
    return `${without("+", lines)
      .map((l) => l.slice(1))
      .join("\n")}\n`;
  const text = `${without(commit === BASE ? "+" : "-", lines)
    .map((l) => l.slice(1))
    .join("\n")}\n`;
  return commit === FIRST ? asFirst(text) : text;
}

/** The code of `ORDER_SERVICE` in the second try. */
export const orderFile = orderFileAt(ORDER_SERVICE, HANDED)!;

export const patchOf = (files: Readonly<Record<string, readonly string[]>>) =>
  Object.entries(files)
    .map(([path, lines]) =>
      [
        `diff --git a/${path} b/${path}`,
        `--- a/${path}`,
        `+++ b/${path}`,
        `@@ -1,${without("+", lines).length} +1,${without("-", lines).length} @@`,
        ...lines.map((l) => l || " "),
      ].join("\n"),
    )
    .join("\n");

export const orderPatch = patchOf(marked);

/** The second try with its README first, for the scene that reads it. */
export const orderReadmePatches: Record<string, string> = { "52:B": `${patchOf(markedReadme)}\n${orderPatch}` };

/** The second try as files that were renamed, removed or are pictures, for the scene that shows those. */
export const orderOtherPatches: Record<string, string> = {
  "52:B": [
    `diff --git a/${LATE_PAGE_BEFORE} b/${LATE_PAGE}`,
    `rename from ${LATE_PAGE_BEFORE}`,
    `rename to ${LATE_PAGE}`,
    `--- a/${LATE_PAGE_BEFORE}`,
    `+++ b/${LATE_PAGE}`,
    "@@ -1,5 +1,5 @@",
    ...latePage.map((l) => l || " "),
    `diff --git a/${OLD_PAGE} b/${OLD_PAGE}`,
    "deleted file mode 100644",
    `--- a/${OLD_PAGE}`,
    "+++ /dev/null",
    "@@ -1,3 +0,0 @@",
    ...oldPage,
    `diff --git a/${HOURS_BEFORE} b/${HOURS}`,
    "similarity index 100%",
    `rename from ${HOURS_BEFORE}`,
    `rename to ${HOURS}`,
    `diff --git a/${PICTURE} b/${PICTURE}`,
    `Binary files a/${PICTURE} and b/${PICTURE} differ`,
  ].join("\n"),
};

/** What each try of #52 changed, and what the second did about the first. */
export const orderPatches: Record<string, string> = {
  "52:A": asFirst(orderPatch),
  "52:B": orderPatch,
  "52:B:A": `diff --git a/${ORDER_SERVICE} b/${ORDER_SERVICE}
--- a/${ORDER_SERVICE}
+++ b/${ORDER_SERVICE}
@@ -57,3 +57,3 @@
         var now = clock.Now;
-        if (now > shop.ClosesAt)
+        if (now >= shop.ClosesAt)
             return Refuse("Shop is closed");
`,
  "52:C": patchOf(markedThird),
  "52:C:B": patchOf({
    [ORDER_SERVICE]: swapped(
      without("-", marked[ORDER_SERVICE]!).map((l) => as(" ", l)),
      [REFUSES, [as("-", REFUSES), REFUSES_LATE]],
      [REFUSE[0], [as("-", REFUSE[0]), as("+", REFUSE_UNTIL[0])]],
      [REFUSE[1], [as("-", REFUSE[1]), as("+", REFUSE_UNTIL[1])]],
    ),
    [ORDER_TESTS]: markedThird[ORDER_TESTS]!.filter((l) => !l.startsWith("-")).map((l) =>
      l.includes("result.OpensAt") ? l : as(" ", l),
    ),
    [ORDER_FLOW]: markedThird[ORDER_FLOW]!.filter((l) => !l.startsWith("-")).map((l) =>
      l.includes("body.opensAt") ? l : as(" ", l),
    ),
    [ORDER_ANSWER]: orderAnswer,
  }),
};

/** What the worktree holds at a try, by its path in it. */
export const orderWorktree = (commit = HANDED): Record<string, string> =>
  Object.fromEntries(
    Object.keys(commit === THIRD ? markedThird : marked).map((path) => [path, orderFileAt(path, commit)!]),
  );

/** A run of the tests in the worktree: closing time itself was tried, the minute before was not. */
export function orderCoverage(path: string): FileCoverage | null {
  if (path !== `${LATE_TREE}/${ORDER_SERVICE}`) return null;
  const line = (number: number, hits: number, branchesCovered = 0, branchesTotal = 0) => ({
    line: number - 1,
    hits,
    branchesCovered,
    branchesTotal,
  });
  return {
    path,
    lines: [line(56, 9), line(57, 9), line(58, 9, 1, 2), line(59, 2), line(60, 7), line(63, 6)],
    linesTotal: 6,
    linesCovered: 6,
    branchesTotal: 2,
    branchesCovered: 1,
  };
}

let said = 0;
const by = (who: "Builder" | "Reviewer", time: string, text: string): TaskCommentReply => ({
  id: `note:now:${++said}`,
  author: who === "Builder" ? "Builder-1" : who,
  role: who.toLowerCase() as Role,
  atMs: at(time),
  text,
  own: false,
});

const noteOnNow = (): TaskComment =>
  comment(
    "note:now",
    "teamReview",
    "Reviewer",
    at("14:58"),
    "Short, and nothing here the task does not need. Is the `now` variable needed?",
    {
      role: "reviewer",
      path: ORDER_SERVICE,
      line: 56,
      blocking: false,
      state: "answered",
      replies: [
        by("Builder", "15:00", "Yes. The line that accepts the order uses the same reading of the clock."),
        by(
          "Reviewer",
          "15:00",
          "`OrderService.cs:57` `var now = clock.Now` could be inlined at `:58` unless it is read again.",
        ),
        by(
          "Builder",
          "15:01",
          "`:63` `Accept(order, now)` reads it again. Two calls to `clock.Now` could differ across 22:00:00.",
        ),
        by("Reviewer", "15:01", "Agreed, keep it. No change asked. Covered by `Refuses_an_order_at_closing_time`."),
      ],
    },
  );

const STEPS = [
  "Sign in as a guest",
  "While the shop is open",
  "After closing",
  "At closing time",
  "The guest sees it",
  "Clean up",
];

/** The flow the Tester ran on what was handed over. */
const placingAnOrder: TaskFlow = {
  file: ORDER_FLOW,
  path: null,
  title: "Place an order",
  checks: ["check-1", "check-2"],
  steps: STEPS.map((title, request) => ({
    request,
    line: request * 6 + 3,
    title,
    method: "POST",
    url: "{{host}}/orders",
    state: "passed",
    status: 201,
    ms: 40,
  })),
  run: null,
};

/** On a line of the README that the change leaves alone, between the two that it changes. */
const noteOnStates = (): TaskComment =>
  comment(
    "note:states",
    "teamReview",
    "Reviewer",
    at("14:59"),
    "A refused order has no state, so it is right that this list stays as it is.",
    { role: "reviewer", path: ORDER_README, line: 48, blocking: false, state: "answered" },
  );

/** #52 with its README among the changed files. */
export function task52WithReadme(): TaskDetail {
  const task = task52();
  const last = task.candidates.length - 1;
  return {
    ...task,
    comments: [...(task.comments ?? []), noteOnStates()],
    candidates: task.candidates.map((c, i) => (i === last ? { ...c, files: c.files + 1 } : c)),
  };
}

/** #52 in review: a note of the Reviewer and a comment on its pull request, each on its line. */
export function task52(): TaskDetail {
  const of = lateOrders([noteOnNow(), fromNoor]);
  return { ...of, card: { ...of.card, waitsIn: "review" }, flows: [placingAnOrder] };
}
