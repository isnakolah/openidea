/** The Lead's side window: `/?factory=Lead` and the others, each on another page of the same project. */
import { executeAction } from "@/platform/actions";
import type { FactorySnapshot, Member, Message, ModelTrouble } from "@/platform/ipc";
import {
  AGENTS_WINDOW,
  editorService,
  toolWindowService,
  writeInTalk,
  type SessionNow,
} from "@/workbench/contributions";
import { useToolWindowLayout } from "@/workbench/toolwindows/store";
import { talkId } from "../../place/context";
import { setNow } from "../../shared/format";
import { deposits } from "../activity";
import { orders } from "../board";
import { besideLead } from "../lead";
import { at, pausedTeam } from "../people";
import type { Scene, Scenes } from "../current";
import { handoverTalk, heldTalk, leadAtWork, leadBehind, listTalk, pausedTalk, waitingTalk } from "../talk";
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

/** A message longer than the box may get: its text scrolls, and Send stays in the window. */
const LONG = [
  "Before the evening, please look at these:",
  ...Array.from({ length: 24 }, (_, i) => `${i + 1}. Table ${i + 1}: does the order still go through at 22:00?`),
].join("\n");
const writing = async () => writeInTalk(talkId(), LONG);
/** Left narrower than the window can be read in. */
const narrow = async () => useToolWindowLayout.setState((s) => ({ sizes: { ...s.sizes, right: 160 } }));

const silent = (factory: FactorySnapshot): FactorySnapshot => ({
  ...factory,
  members: factory.members.map((m): Member =>
    m.role === "lead" ? { ...m, state: "notAnswering", activity: null, sinceMs: at("15:05") } : m,
  ),
});

/** The board with the Lead's session known to the window. */
const known = (factory = orders()): FactorySnapshot => ({
  ...factory,
  members: factory.members.map((m): Member => (m.role === "lead" ? { ...m, session: "lead-session" } : m)),
});

const without = (instead: string | null): ModelTrouble => ({
  role: "lead",
  model: "claude-fable-5-2",
  instead,
  sinceMs: at("15:06"),
});
const RESTRICTED = 'The agent stopped: Model "Fable 5.2" is restricted by your organization.';

/** A message to the Lead without its answer: what its place shows, by scene. */
const answers: Record<
  string,
  { talk: () => Message[]; now?: () => SessionNow; paused?: boolean; model?: ModelTrouble }
> = {
  LeadBehind: { talk: waitingTalk, now: leadBehind },
  LeadReading: { talk: waitingTalk, now: leadAtWork },
  LeadStep: {
    talk: waitingTalk,
    now: () => leadAtWork({ step: { kind: "other", tool: "board_read", file: null } }),
  },
  LeadStreaming: {
    talk: waitingTalk,
    now: () => leadAtWork({ said: "The last check of CRT-733 runs now, so I look at how long the Tester needs for" }),
  },
  LeadNoModel: { talk: () => waitingTalk({ state: "notDelivered", reason: RESTRICTED }), model: without(null) },
  LeadStandIn: { talk: waitingTalk, now: leadAtWork, model: without("claude-opus-5-5") },
  LeadFailed: {
    talk: () => waitingTalk({ state: "notDelivered", reason: "The usage limit of Claude is reached" }),
  },
  LeadPaused: { talk: pausedTalk, paused: true },
};
const answerScenes: Scenes = Object.fromEntries(
  Object.entries(answers).flatMap(([name, { now, model, paused = false }]) =>
    ([true, false] as const).map((dark) => [
      dark ? name : `${name}Light`,
      () => {
        const factory = known();
        const members = paused ? pausedTeam(factory.members) : factory.members;
        return scene(board, {
          dark,
          light: !dark,
          factory: { ...factory, members, paused, modelTrouble: model ? [model] : [] },
          ...(now && { leadNow: now() }),
        });
      },
    ]),
  ),
);

const scenes: Scenes = {
  ...answerScenes,
  Lead: () => scene(board),
  LeadLight: () => scene(board, { dark: false }),
  LeadTask: () => scene(task(52)),
  LeadWorktree: () => scene(() => editorService().openFile(`${LATE_TREE}/${ORDER_SERVICE}`, { focus: false })),
  LeadHandover: () => scene(task(50)),
  LeadDown: () => scene(board, { factory: silent(orders()) }),
  LeadList: () => scene(board),
  LeadLong: () => scene(writing),
  LeadLongLight: () => scene(writing, { dark: false, light: true }),
  LeadNarrow: () => scene(narrow),
  LeadNarrowLight: () => scene(narrow, { dark: false, light: true }),
};

export const leadScenes = besideLead(scenes, Object.keys(scenes), {
  LeadTask: () => handoverTalk(HANDED),
  LeadHandover: () => handoverTalk(HANDED),
  LeadDown: heldTalk,
  LeadList: listTalk,
  LeadNarrow: listTalk,
  LeadNarrowLight: listTalk,
  ...Object.fromEntries(
    Object.entries(answers).flatMap(([name, { talk }]) => [
      [name, talk],
      [`${name}Light`, talk],
    ]),
  ),
});
