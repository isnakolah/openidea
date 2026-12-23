/** The change of #52, "Refuse orders after closing": its files, its patch and what was said about it. */
import type { FileCoverage, Role, TaskComment, TaskCommentReply, TaskDetail, TaskFlow } from "@/platform/ipc";
import { BASE, fromNoor, lateOrders, SERVICE } from "./activity";
import { comment } from "./comments";
import { at } from "./people";
import { LATE_TREE, ROOT } from "./task-files";

export const ORDER_SERVICE = SERVICE;
export const ORDER_TESTS = "tests/Orders/OrderServiceShould.cs";
export const ORDER_FLOW = "flows/place-an-order.http";

/** The first try, and the second one, which is in review. */
const FIRST = "2b90f3c";
const HANDED = "7c1e04d";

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

const marked: Record<string, string[]> = Object.fromEntries(
  Object.entries({ [ORDER_SERVICE]: orderService, [ORDER_TESTS]: orderTests, [ORDER_FLOW]: orderFlow }).map(
    ([path, text]) => [path, text.split("\n")],
  ),
);

const without = (mark: string, lines: readonly string[]) => lines.filter((l) => !l.startsWith(mark));

/** The first try let an order at exactly closing time through. */
const asFirst = (text: string) => text.replace("now >= shop.ClosesAt", "now > shop.ClosesAt");

/** A file's text at one of the commits; `null` when it is not of this change. */
export function orderFileAt(path: string, commit: string): string | null {
  const lines = marked[path.startsWith(`${ROOT}/`) ? path.slice(ROOT.length + 1) : path];
  if (!lines || ![BASE, FIRST, HANDED].includes(commit)) return null;
  const text = `${without(commit === BASE ? "+" : "-", lines)
    .map((l) => l.slice(1))
    .join("\n")}\n`;
  return commit === FIRST ? asFirst(text) : text;
}

/** The code of `ORDER_SERVICE` in the second try. */
export const orderFile = orderFileAt(ORDER_SERVICE, HANDED)!;

export const orderPatch = Object.entries(marked)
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
};

/** What the worktree holds, by its path in it. */
export const orderWorktree = (): Record<string, string> =>
  Object.fromEntries(Object.keys(marked).map((path) => [path, orderFileAt(path, HANDED)!]));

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

/** #52 in review: a note of the Reviewer and a comment on its pull request, each on its line. */
export function task52(): TaskDetail {
  const of = lateOrders([noteOnNow(), fromNoor]);
  return { ...of, card: { ...of.card, waitsIn: "review" }, flows: [placingAnOrder] };
}
