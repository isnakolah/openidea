/** The Lead's side window: `/?factory=Lead` and the others, each on another page of the same project. */
import { executeAction } from "@/platform/actions";
import type { FactorySnapshot, Member, Message, TaskDetail } from "@/platform/ipc";
import { AGENTS_WINDOW, editorService, toolWindowService } from "@/workbench/contributions";
import { useToolWindowLayout } from "@/workbench/toolwindows/store";
import { setNow } from "../../shared/format";
import { buildRetro } from "../manage";
import { at, builder1, builder2, lead, member, tester1 } from "../people";
import type { Scene, Scenes } from "../scene";
import { card, decision, tableForTwo } from "../table";
import { inRoot, putFiles } from "../task-files";
import { delivery, detailOf, event, say } from "../task-parts";

const WORKTREE = ".worktrees/CRT-733";
const ORDER_SERVICE = `${WORKTREE}/src/orders/OrderService.cs`;

const orderService = `public class OrderService(IShops shops, IClock clock)
{
    public OrderResult Place(Order order)
    {
        var shop = shops.Get(order.ShopId);
        var now = clock.Now;
        if (now >= shop.ClosesAt)
            return Refuse("Shop is closed");
        if (shop.IsAway)
            return Refuse("Shop is away");
        return Accept(order);
    }
}
`;

const TITLES = {
  43: "Tables on the floor plan",
  44: "Quieter kitchen tickets",
  45: "Receipts with the right tax",
  49: "Menu photos load fast",
  50: "Deposits for large bookings",
  52: "Refuse orders after closing",
  53: "Staff view of the day",
};
const task = (id: keyof typeof TITLES, over: Parameters<typeof card>[1] = {}) =>
  card(id, { title: TITLES[id], checksTotal: 3, ...over });

const opensAt = decision("w52", "Add `opensAt` to the refusal?", at("15:03"), {
  task: 52,
  why: "The person who reported it asks for the next opening time. It adds a field to `POST /orders`, and changes to the API are yours to decide.",
  options: [
    { id: "add", label: "Add It", detail: null, recommended: true },
    { id: "no", label: "Keep As Is", detail: null, recommended: false },
  ],
  blocks: [52],
});

const deposit = decision("w50", "Change the payment rule for deposits?", at("15:04"), {
  kind: "protected",
  task: 50,
  why: "The deposit has to be held at booking. Payment rules are yours to decide.",
  options: [
    { id: "allow", label: "Allow for #50 Only", detail: null, recommended: true },
    { id: "changes", label: "Ask for Changes", detail: null, recommended: false },
    { id: "decline", label: "Decline", detail: null, recommended: false },
  ],
  blocks: [50],
});

/** The work goes on without it. */
const photos = decision("w49", "Keep the old photo sizes for a week after the new ones?", at("14:40"), {
  task: 49,
  options: [
    { id: "keep", label: "Keep Them", detail: null, recommended: true },
    { id: "no", label: "Remove Them", detail: null, recommended: false },
  ],
});

const said = (id: string, author: string, time: string, text: string, over: Partial<Message> = {}) =>
  say(id, author, time, text, { task: null, ...over });

const talk = (): Message[] => [
  said(
    "l1",
    "Lead",
    "15:04",
    "What waits for you stays on top of the message box until you answer it. Everything else keeps moving.",
    { kind: "told" },
  ),
  said("l2", "You", "15:05", "what is holding up the staff view?", {
    deliveries: [delivery("Lead", "Lead", "answered", "15:05", { answer: "l3" })],
  }),
  said("l3", "Lead", "15:05", "#53 waits for a free worker. #49 is closest to done, about 20 minutes.", {
    replyTo: "l2",
  }),
];

function shop(over: Partial<FactorySnapshot> = {}): FactorySnapshot {
  const base = tableForTwo();
  return {
    ...base,
    projectId: "orders",
    title: "Orders",
    host: { ...base.host, asOfMs: at("15:07") },
    plan: { ...base.plan, outcome: "Usable checkout and menu" },
    cards: [
      task(53, { line: "Starts as soon as there is room.", next: true }),
      task(45, { order: 1, priority: "high" }),
      task(44, { order: 2 }),
      task(49, {
        state: "building",
        line: "Resizing the photos of the menu.",
        people: ["Builder-2"],
        sinceMs: at("12:38"),
      }),
      task(50, {
        state: "building",
        order: 1,
        line: "Waits for your answer.",
        people: ["Builder-1"],
        sinceMs: at("11:20"),
      }),
      task(43, { state: "testing", people: ["Tester-1"], sinceMs: at("14:20") }),
      task(52, { state: "review", checksPassed: 3, people: ["Lead"], sinceMs: at("14:52"), ticket: "CRT-733" }),
    ],
    setAside: [],
    members: [
      { ...lead, state: "idle", activity: null },
      { ...builder1, task: 52, state: "idle", activity: null, worktree: inRoot(WORKTREE), branch: "fix/CRT-733" },
      { ...builder2, task: 49, activity: "Resizing the photos of the menu" },
      { ...tester1, task: 43, activity: "Moving a table with the arrow keys" },
      member("reviewer", null),
    ],
    decisions: [opensAt, deposit, photos],
    leadTalk: talk(),
    ...over,
  };
}

const detail52 = (): TaskDetail =>
  detailOf(
    shop().cards.find((c) => c.id === 52)!,
    {
      ticket: { key: "CRT-733", title: "Late orders are accepted after closing", kind: "Bug", url: null },
      goal: "Orders placed after a shop closes are refused.",
      decisions: [opensAt],
      messages: [
        say("h1", "You", "14:02", "Orders placed after a shop closes should be refused."),
        event("h2", "14:52", "**In review**"),
      ],
    },
  );

/** What the person wrote on #52 for the team of #50, as it stands there. */
const detail50 = (handed = false): TaskDetail =>
  detailOf(
    shop().cards.find((c) => c.id === 50)!,
    {
      goal: "A booking for eight or more holds a deposit.",
      decisions: [deposit],
      messages: [
        event("k1", "11:20", "**Building**"),
        say("k2", "Lead", "12:44", "I asked about the payment rule. The rest goes on meanwhile.", { kind: "told" }),
        ...(handed
          ? [
              say("k3", "Lead", "15:07", "@Builder-1 cash stays as it is.", {
                through: { message: "l4", task: 52 },
                deliveries: [delivery("Builder-1", "Builder-1", "pickedUp", "15:07")],
              }),
            ]
          : []),
      ],
    },
  );

/** `open` shows the page the window stands beside. */
function scene(factory: FactorySnapshot, open: () => Promise<unknown>, over: Partial<Scene> = {}): Scene {
  return {
    factory,
    tasks: { 50: detail50(), 52: detail52() },
    retros: [buildRetro()],
    ...over,
    open: async () => {
      setNow(at("15:07"));
      putFiles({ [ORDER_SERVICE]: orderService });
      useToolWindowLayout.setState((s) => ({ sizes: { ...s.sizes, right: 380 } }));
      await executeAction("factory.board.open");
      await open();
      toolWindowService().show(AGENTS_WINDOW, false);
    },
  };
}

const board = async () => {};
const task52 = () => executeAction("factory.task.open", { task: 52 });

const handover = () =>
  scene(
    shop({
      leadTalk: [
        ...talk(),
        said("l4", "You", "15:07", "how is the deposits task going? tell its Builder that cash stays as it is", {
          about: { label: "#52 Refuse orders after closing", task: 52, ticket: null, file: null, quote: null },
          passed: [{ task: 50, to: "builder", message: "k3" }],
          deliveries: [delivery("Lead", "Lead", "answered", "15:07", { answer: "l5" })],
        }),
        said(
          "l5",
          "Lead",
          "15:07",
          "#50 is in Building, as of 15:04. The card rule is written and its 4 tests pass. It waits for you: a payment rule would change.",
          { replyTo: "l4" },
        ),
      ],
    }),
    () => executeAction("factory.task.open", { task: 50 }),
    { tasks: { 50: detail50(true), 52: detail52() } },
  );

const down = () => {
  const factory = shop();
  return scene(
    {
      ...factory,
      members: factory.members.map((m): Member =>
        m.role === "lead" ? { ...m, state: "notAnswering", activity: null, sinceMs: at("15:05") } : m,
      ),
      leadTalk: [
        talk()[0]!,
        said("l2", "You", "15:06", "what is holding up the staff view?", {
          deliveries: [delivery("Lead", "Lead", "queued", "15:06")],
        }),
      ],
    },
    board,
    { retros: [] },
  );
};

export const leadScenes: Scenes = {
  Lead: () => scene(shop(), board),
  LeadDark: () => scene(shop(), board, { dark: true }),
  LeadTask: () => scene(shop(), task52),
  LeadWorktree: () => scene(shop(), () => editorService().openFile(inRoot(ORDER_SERVICE), { focus: false })),
  LeadHandover: handover,
  LeadDown: down,
};
