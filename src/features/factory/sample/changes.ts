/** The change of #52, "Refuse orders after closing": its files, its patch and what was said about it. */
import type { FileCoverage, Member, Message, TaskDetail } from "@/platform/ipc";
import { at, builder1, lead, reviewer } from "./people";
import { card } from "./table";
import { inRoot, ROOT } from "./task-files";
import { candidate, checksOf, delivery, detailOf, event, say } from "./task-parts";

export const ORDER_SERVICE = "src/Orders/OrderService.cs";
export const ORDER_TESTS = "tests/Orders/OrderServiceShould.cs";
export const ORDER_FLOW = "flows/place-an-order.http";

/** Where the work began and what was handed over. */
const BASE = "9e04c1d7";
const HANDED = "4f1c2ab8";
export const ORDER_BRANCH = "fix/CRT-733-refuse-late-orders";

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
     public void Accept_an_order_while_the_shop_is_open()
     {
         var result = service.Place(AnOrder());
         Assert.Equal(OrderState.Accepted, result.Value.State);
     }

     [Fact]
     public void Refuse_an_order_while_the_shop_is_away()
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

/** A file's text at one of the two commits; `null` when it is not of this change. */
export function orderFileAt(path: string, commit: string): string | null {
  const lines = marked[path.startsWith(`${ROOT}/`) ? path.slice(ROOT.length + 1) : path];
  if (!lines || (commit !== BASE && commit !== HANDED)) return null;
  return `${without(commit === BASE ? "+" : "-", lines)
    .map((l) => l.slice(1))
    .join("\n")}\n`;
}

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

/** A run of the tests in the worktree: closing time itself was tried, the minute before was not. */
export function orderCoverage(path: string): FileCoverage | null {
  if (path !== inRoot(ORDER_SERVICE)) return null;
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

const placed = (who: Member): Member => ({ ...who, task: 52, branch: ORDER_BRANCH });

const toAgent = (id: string, from: string, to: string, time: string, text: string, replyTo: string | null): Message =>
  say(id, from, time, text, { candidate: "A", replyTo, deliveries: [delivery(to, to, "answered", time)] });

/** #52 in review: a note of the Reviewer and a comment on its pull request, each on its line. */
export function task52(): TaskDetail {
  const texts = [
    "An order after closing is refused",
    "An order at closing time is refused",
    "The guest reads why it was refused",
  ];
  return detailOf(
    card(52, {
      title: "Refuse orders after closing",
      state: "review",
      candidate: "A",
      checksTotal: 3,
      checksPassed: 3,
      people: ["Builder-1", "Reviewer"],
      sinceMs: at("14:52"),
      ticket: "CRT-733",
      pullRequest: {
        provider: "azureDevOps",
        id: 8768,
        url: "https://dev.azure.com/example/project/_git/orders/pullrequest/8768",
        title: "[CRT-733] Refuse orders after closing",
        source: ORDER_BRANCH,
        target: "main",
        state: "open",
        approvals: 0,
        rejections: 0,
        checks: "build passed",
        threads: 1,
        candidate: "A",
        pushed: HANDED,
        mergeCommit: null,
        openedMs: at("14:54"),
        checkedMs: at("15:06"),
      },
    }),
    {
      goal: "A shop takes no orders from the minute it closes, and the guest is told why.",
      checks: checksOf(texts, ["passed", "passed", "passed"], "A"),
      people: [lead, placed(builder1), placed(reviewer)],
      candidates: [
        candidate("A", 1, HANDED, "Builder-1", "14:50", 3, 27, 2, {
          base: BASE,
          branch: ORDER_BRANCH,
          state: "passed",
        }),
      ],
      rounds: [
        {
          number: 1,
          askedMs: at("14:10"),
          readyMs: at("14:50"),
          asked: ["Refuse orders after closing"],
          changed: [],
          rechecked: [],
          costUsd: null,
          quick: false,
        },
        {
          number: 2,
          askedMs: at("15:04"),
          readyMs: null,
          asked: [`Noor Bakr on ${ORDER_TESTS}:101: Please add the minute before closing too, 21:59 should pass.`],
          changed: [],
          rechecked: [],
          costUsd: null,
          quick: false,
        },
      ],
      messages: [
        event("o1", "14:50", "**Moved to Testing**"),
        toAgent(
          "o2",
          "Reviewer",
          "Builder-1",
          "14:55",
          "OrderService.cs:57 `var now = clock.Now` could be inlined at :58 unless it is read again.",
          null,
        ),
        toAgent(
          "o3",
          "Builder-1",
          "Reviewer",
          "14:56",
          ":63 Accept(order, now) reads it again. Two calls to clock.Now could differ across 22:00:00.",
          "o2",
        ),
        say(
          "o4",
          "Reviewer",
          "14:57",
          "Agreed, keep it. No change asked. Covered by Refuses_an_order_at_closing_time.",
          { candidate: "A", replyTo: "o3" },
        ),
        say(
          "o5",
          "Reviewer",
          "14:58",
          `\`${ORDER_SERVICE}:57\`: Short, and nothing here the task does not need. Is the \`now\` variable needed?`,
          {
            candidate: "A",
            pin: {
              surface: ORDER_SERVICE,
              x: 0,
              y: 0,
              target: null,
              version: null,
              momentMs: null,
              still: null,
              state: "open",
            },
          },
        ),
        say("o6", "Builder-1", "15:00", "Yes. The line that accepts the order uses the same reading of the clock.", {
          candidate: "A",
          replyTo: "o5",
        }),
        event(
          "o7",
          "15:04",
          `Review comments on pull request 8768:\n- Noor Bakr on ${ORDER_TESTS}:101: Please add the minute before closing too, 21:59 should pass.\nFix what they ask. Replies in the pull request are the person's.`,
          { kind: "round" },
        ),
      ],
      workspace: { state: "ready", path: ROOT, branch: ORDER_BRANCH, note: null, running: null },
    },
  );
}
