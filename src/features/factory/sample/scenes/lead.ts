/** The Lead's side window: `/?factory=Lead` and the others, each on another page of the same project. */
import { executeAction } from "@/platform/actions";
import type { FactorySnapshot, Member } from "@/platform/ipc";
import { AGENTS_WINDOW, editorService, toolWindowService } from "@/workbench/contributions";
import { useToolWindowLayout } from "@/workbench/toolwindows/store";
import { setNow } from "../../shared/format";
import { deposits } from "../activity";
import { orders } from "../board";
import { besideLead } from "../lead";
import { at } from "../people";
import type { Scene, Scenes } from "../current";
import { handoverTalk, heldTalk, listTalk } from "../talk";
import { LATE_TREE, putFiles } from "../task-files";
import { lateInReview, taskPageScenes } from "./taskPage";

const ORDER_SERVICE = "src/Orders/OrderService.cs";
const orderService = `namespace Trattoria.Orders;

public sealed class OrderService(IShops shops, IClock clock, IOrders orders)
{

    /// <summary>Places an order, or says why it cannot be placed.</summary>
    public Result<Order> Place(NewOrder order)
    {
        var shop = shops.Get(order.ShopId);
        var now = clock.Now;
        if (now >= shop.ClosesAt)
            return Refuse("Shop is closed");
        if (shop.IsAway)
            return Refuse("Shop is away");

        return Accept(order, now);
    }

    private Result<Order> Accept(NewOrder order, TimeOnly at)
    {
        var saved = orders.Add(order, at);
        return Result<Order>.Accepted(saved);
    }
}
`;
/** The person's words on #50, in `deposits(true)`. */
const HANDED = "b9";

const own = (task: number) => orders().decisions.filter((d) => d.task === task);

/** #50 as its page has it, with the board's own question. */
const handed = () => {
  const { rounds, workspace, card } = taskPageScenes.Permission!().tasks![50]!;
  return { ...deposits(true), rounds, workspace, card, decisions: own(50) };
};

/** #52 as its page has it, with the board's own question. */
const refused = () => {
  const detail = lateInReview().tasks![52]!;
  const decisions = own(52);
  const comments = detail.comments?.map((c) => (c.decision ? { ...c, decision: decisions[0]!.id } : c));
  return { ...detail, comments, decisions: [...detail.decisions.filter((d) => d.state !== "waiting"), ...decisions] };
};

/** `open` shows the page the window stands beside. */
function scene(open: () => Promise<unknown>, over: Partial<Scene> = {}): Scene {
  const factory = over.factory ?? orders();
  const { usage } = factory;
  setNow(at("15:07"));
  return {
    factory: {
      ...factory,
      host: { ...factory.host, asOfMs: at("15:07") },
      usage: { ...usage, spendUsd: { ...usage.spendUsd, used: 21, estimate: false } },
    },
    tasks: { 50: handed(), 52: refused() },
    dark: true,
    ...over,
    open: async () => {
      putFiles({ [ORDER_SERVICE]: orderService }, LATE_TREE);
      useToolWindowLayout.setState((s) => ({ sizes: { ...s.sizes, right: 380 } }));
      await executeAction("factory.board.open");
      await open();
      toolWindowService().show(AGENTS_WINDOW, false);
    },
  };
}

const board = async () => {};
const task = (id: number) => () => executeAction("factory.task.open", { task: id });

const silent = (factory: FactorySnapshot): FactorySnapshot => ({
  ...factory,
  members: factory.members.map((m): Member =>
    m.role === "lead" ? { ...m, state: "notAnswering", activity: null, sinceMs: at("15:05") } : m,
  ),
});

const scenes: Scenes = {
  Lead: () => scene(board),
  LeadLight: () => scene(board, { dark: false }),
  LeadTask: () => scene(task(52)),
  LeadWorktree: () => scene(() => editorService().openFile(`${LATE_TREE}/${ORDER_SERVICE}`, { focus: false })),
  LeadHandover: () => scene(task(50)),
  LeadDown: () => scene(board, { factory: silent(orders()) }),
  LeadList: () => scene(board),
};

export const leadScenes = besideLead(scenes, Object.keys(scenes), {
  LeadTask: () => handoverTalk(HANDED),
  LeadHandover: () => handoverTalk(HANDED),
  LeadDown: heldTalk,
  LeadList: listTalk,
});
