/** Limits, memory, versions, retrospective, delegation and skills, over the board they belong to. */
import { executeAction } from "@/platform/actions";
import type { FactorySnapshot } from "@/platform/ipc";
import { setNow } from "../../shared/format";
import {
  buildRetro,
  met,
  cleaning,
  delegated,
  diskQuestion,
  editTexts,
  footerHits,
  grants,
  later,
  ownEdits,
  restarted,
  skills,
  task42Later,
  usage,
  withOwnEdit,
} from "../manage";
import { orders } from "../board";
import { noHealth } from "../health";
import { inUse, ordersCleanup } from "../limits";
import { at } from "../people";
import type { Scene, Scenes } from "../current";
import { card, paymentRule, tableForTwo } from "../table";
import { task42 } from "../task42";

const over = (now: number, factory: FactorySnapshot, open: () => unknown, rest: Partial<Scene> = {}): Scene => {
  setNow(now);
  return {
    factory,
    ...rest,
    open: async () => {
      await executeAction("factory.board.open");
      await executeAction("factory.lead.open");
      await open();
    },
  };
};

const LATER = at("09:15", 2);

const base = tableForTwo();
const limited = () =>
  tableForTwo({
    usage: usage(),
    decisions: [paymentRule, diskQuestion],
    cards: base.cards.map((c) =>
      c.id === 52
        ? card(52, {
            state: "needsYou",
            order: 1,
            line: "Needs about 16 GB of disk.",
            hold: { reason: "disk", text: "Waits for disk", sinceMs: at("10:04") },
            people: ["Lead"],
            sinceMs: at("10:04"),
          })
        : c,
    ),
  });

export const manageScenes: Scenes = {
  Resources: () => over(at("10:10"), limited(), () => executeAction("factory.limits.open"), { cleanup: cleaning() }),
  Limits: () =>
    over(at("15:06"), orders(), () => executeAction("factory.limits.open"), { cleanup: ordersCleanup(), dark: true }),
  LimitsFull: () =>
    over(at("15:06"), orders(inUse(tableForTwo(), true)), () => executeAction("factory.limits.open"), {
      cleanup: ordersCleanup(),
    }),
  Usage: () => over(at("10:10"), limited(), () => executeAction("factory.manage.usage"), { cleanup: cleaning() }),
  Delegation: () =>
    over(at("10:30"), tableForTwo({ usage: usage(), ...delegated() }), () =>
      executeAction("factory.manage.delegation"),
    ),
  GrantLedger: () =>
    over(at("10:44"), tableForTwo({ usage: usage(), ...delegated(), grants: grants() }), () =>
      executeAction("factory.manage.ledger"),
    ),
  ManualEdits: () =>
    over(
      at("10:38"),
      tableForTwo({ unassigned: ownEdits }),
      async () => {
        await executeAction("factory.task.open", { task: 42 });
        await executeAction("factory.manage.edits");
      },
      { tasks: { 42: withOwnEdit(task42("10:38")) }, texts: editTexts },
    ),
  Memory: () =>
    over(LATER, later(), () => executeAction("factory.manage.memory", { text: "footer" }), {
      tasks: { 42: task42Later("reclaimed") },
      hits: footerHits(),
    }),
  Restore: () =>
    over(
      LATER,
      later({ resumed: restarted, usage: usage() }),
      () => executeAction("factory.manage.versions", { task: 42 }),
      {
        tasks: { 42: task42Later("ready") },
        restore: {
          version: 7,
          leavesOut: [10, 9, 8],
          files: ["src/checkout/DeclinedMessage.tsx", "src/menu/MenuPhoto.tsx", "src/layout/spacing.ts"],
          cannotUndo: [],
        },
      },
    ),
  Retro: () =>
    over(at("09:22", 2), { ...later(), healthWaiting: 3 }, () => executeAction("factory.manage.retro"), {
      retros: [buildRetro()],
      // Only what the look-back proposes waits: the seven days before it were quiet.
      health: noHealth(Array.from({ length: 8 }, () => 0)),
    }),
  GoalMet: () => {
    const f = later();
    return over(at("16:40", 2), { ...f, plan: { ...f.plan, met: met() } }, () => executeAction("factory.plan.open"));
  },
  SkillsView: () => over(LATER, later(), () => executeAction("file.settings", "factory.skills"), { skills: skills() }),
  SkillUpdate: () =>
    over(
      LATER,
      later(),
      async () => {
        const { useSkills } = await import("../../manage/Skills");
        useSkills.setState({ open: "project:.agents/skills/mobile-layout-check" });
        await executeAction("file.settings", "factory.skills");
      },
      { skills: skills() },
    ),
};
